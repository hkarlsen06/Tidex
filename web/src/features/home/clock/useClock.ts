import type { PricedShift } from "@payroll";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { JobRow, RecurringShiftRow, ShiftRow } from "@/data/reads";
import { newId } from "@/data/ids";
import { useViewer } from "@/data/viewer";
import { useReplaceOccurrence, useWrites, type WriteResult } from "@/data/writes";
import { useFunnel } from "@/features/onboarding/useFunnel";
import {
  type ClockSession,
  clockOutShift,
  clockSessionStore,
  endNowTime,
  exceedsMaxDuration,
  findOngoingShift,
  handOver,
  minuteAligned,
  runningShift,
  type ClockOutError,
} from "./session";

export type ActiveClock =
  | { kind: "none" }
  | { kind: "temporary"; session: ClockSession }
  /** A stored shift running now. */
  | { kind: "persisted"; shift: ShiftRow }
  /** A recurring occurrence running now. */
  | { kind: "computed"; shift: PricedShift };

/** Active jobs, default first, then sort order and name (sortClockJobs). */
export function clockJobs(jobs: readonly JobRow[]): JobRow[] {
  const collator = new Intl.Collator(undefined, { sensitivity: "base" });
  return jobs
    .filter((j) => j.archived_at == null && j.deleted_at == null)
    .sort((a, b) => Number(b.is_default) - Number(a.is_default) || a.sort_order - b.sort_order || collator.compare(a.name, b.name));
}

/** The default active job, else the first active one. */
export const defaultClockJobId = (jobs: readonly JobRow[]) => clockJobs(jobs)[0]?.id ?? null;

function useSession(userId: string) {
  return useSyncExternalStore(
    clockSessionStore.subscribe,
    () => {
      const raw = localStorage.getItem(`dashboard.clock.temporary-session.${userId}`);
      return raw;
    },
  );
}

export type ClockOutcome =
  | { status: "ok" }
  | { status: "error"; error: ClockOutError }
  | { status: "failed"; message: string }
  | { status: "conflict"; result: WriteResult<"user_shifts"> };

/**
 * Clock state and actions for Home (DashboardViewModel+Clock). The session lives in this browser;
 * a stored or recurring shift running now can be ended early instead.
 */
export function useClock({
  shifts,
  recurring,
  displayedMonthShifts,
  timeZone,
  now,
}: {
  shifts: readonly ShiftRow[] | undefined;
  recurring: readonly RecurringShiftRow[] | undefined;
  displayedMonthShifts: readonly PricedShift[] | undefined;
  timeZone: string;
  now: number;
}) {
  const viewer = useViewer();
  const raw = useSession(viewer.id);
  const session = useMemo(() => (raw ? clockSessionStore.get(viewer.id) : null), [raw, viewer.id]);
  const shiftWrites = useWrites("user_shifts");
  const replaceOccurrence = useReplaceOccurrence();
  const funnel = useFunnel();
  const [busy, setBusy] = useState(false);
  // One replacement id per recurring occurrence until it saves, so retrying "end now" finds the shift it made.
  const replacementIds = useRef(new Map<string, string>());
  const replacementId = (ruleId: string, date: string) => {
    const key = `${ruleId}:${date}`;
    const known = replacementIds.current.get(key);
    if (known) return known;
    const id = newId();
    replacementIds.current.set(key, id);
    return id;
  };
  // A minute is fine-grained enough for which shift is running; the card ticks on its own.
  const minute = Math.floor(now / 60_000);

  const active = useMemo<ActiveClock>(() => {
    const at = minute * 60_000 + (now % 60_000);
    if (session && !exceedsMaxDuration(session.startedAt, at)) return { kind: "temporary", session };
    return runningShift(shifts ?? [], displayedMonthShifts ?? [], at, timeZone) ?? { kind: "none" };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, shifts, displayedMonthShifts, timeZone, minute]);

  // ClockSessionReconciler: a session past 24 hours is dropped, and one overtaken by a stored
  // shift running now hands over to it and ends (handOver).
  const reconciling = useRef(false);
  // A hand-over the server refused is not resent every tick; a new session or revision retries.
  const refused = useRef<string | null>(null);
  useEffect(() => {
    if (!session || reconciling.current || busy || !shifts) return;
    if (exceedsMaxDuration(session.startedAt, now)) {
      clockSessionStore.clear(viewer.id);
      return;
    }
    const ongoing = findOngoingShift(shifts, now, timeZone);
    // The shift a clock-out just saved carries the session's id; it is not a shift to hand over to.
    if (!ongoing || ongoing.id === session.id) return;
    const attempt = `${session.id}:${ongoing.id}:${String(ongoing.revision)}`;
    if (refused.current === attempt) return;
    reconciling.current = true;
    void (async () => {
      try {
        const next = handOver(session, ongoing, timeZone);
        const result =
          next.kind === "backfill"
            ? await shiftWrites.update({ id: ongoing.id, revision: ongoing.revision as number }, { start_time: next.start })
            : next.kind === "split"
              ? await shiftWrites.insert(next.shift)
              : null;
        if (result && result.status !== "ok" && result.status !== "exists") {
          refused.current = attempt;
          return;
        }
        clockSessionStore.clear(viewer.id);
      } finally {
        reconciling.current = false;
      }
    })();
  }, [session, shifts, now, timeZone, viewer.id, shiftWrites, busy]);

  const clockIn = useCallback(
    (jobId: string | null) => {
      if (active.kind !== "none") return false;
      const at = Date.now();
      clockSessionStore.save({ id: newId(), userId: viewer.id, jobId, startedAt: minuteAligned(at), createdAt: at });
      return true;
    },
    [active.kind, viewer.id, timeZone],
  );

  const discard = useCallback(() => clockSessionStore.clear(viewer.id), [viewer.id]);

  /** Saves the reviewed session as a shift with the session's id, so a retry finds it. */
  const commit = useCallback(
    async (start: number, end: number, jobId: string | null): Promise<ClockOutcome> => {
      const current = clockSessionStore.get(viewer.id);
      const planned = clockOutShift(current, start, end, jobId ?? current?.jobId ?? null, timeZone);
      if ("error" in planned) return { status: "error", error: planned.error };
      if (planned.shift.job_id === null) return { status: "error", error: "noActiveSession" };
      setBusy(true);
      try {
        const result = await shiftWrites.insert({ ...planned.shift, job_id: planned.shift.job_id });
        if (result.status === "error") return { status: "failed", message: result.message };
        clockSessionStore.clear(viewer.id);
        void funnel.recordShiftCreated("clock", viewer.id);
        return { status: "ok" };
      } finally {
        setBusy(false);
      }
    },
    [viewer.id, timeZone, shiftWrites, funnel],
  );

  /**
   * Ends a running stored shift now, or swaps a running recurring occurrence for a shift ending
   * now: the shift with `shiftId`, else the one Clock out ends. A shift no longer running is left alone.
   */
  const endShiftNow = useCallback(async (shiftId?: string): Promise<ClockOutcome> => {
    const at = Date.now();
    const target = runningShift(shifts ?? [], displayedMonthShifts ?? [], at, timeZone, shiftId);
    if (!target) return { status: "error", error: "noActiveSession" };
    const planned = endNowTime(target.kind === "persisted" ? target.shift : target.shift.shift, at, timeZone);
    if ("error" in planned) return { status: "error", error: planned.error };
    const end = planned.endTime;
    setBusy(true);
    try {
      if (target.kind === "persisted") {
        const result = await shiftWrites.update({ id: target.shift.id, revision: target.shift.revision as number }, { end_time: end });
        if (result.status === "error") return { status: "failed", message: result.message };
        if (result.status === "conflict") return { status: "conflict", result };
        return { status: "ok" };
      }
      const occurrence = target.shift.shift;
      const rule = recurring?.find((r) => r.id === occurrence.recurring_id);
      if (!rule) return { status: "error", error: "noActiveSession" };
      // The server saves the shift and excludes the date together, so neither can land alone.
      // It takes the note, start and job from the pattern as it has them, and refuses when
      // another device moved the occurrence so it no longer runs now.
      const replaced = await replaceOccurrence(
        rule.id,
        occurrence.shift_date,
        {
          id: replacementId(rule.id, occurrence.shift_date),
          job_id: occurrence.job_id ?? rule.job_id,
          shift_date: occurrence.shift_date,
          start_time: occurrence.start_time.slice(0, 5),
          end_time: end,
        },
        { noteFromPattern: true, fromPattern: ["start_time", "job_id"], endNow: true },
      );
      if (replaced.status === "error") return { status: "failed", message: replaced.message };
      replacementIds.current.delete(`${rule.id}:${occurrence.shift_date}`);
      // iOS counts an ended occurrence as a manual create, not a clock-out.
      void funnel.recordShiftCreated("manual", viewer.id);
      return { status: "ok" };
    } finally {
      setBusy(false);
    }
  }, [shifts, displayedMonthShifts, recurring, timeZone, shiftWrites, replaceOccurrence, funnel, viewer.id]);

  return {
    active,
    session,
    busy,
    canClockIn: !busy && active.kind === "none",
    canClockOut: !busy && active.kind !== "none",
    clockIn,
    commit,
    discard,
    endShiftNow,
  };
}
