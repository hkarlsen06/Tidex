import type { NewRow, Row, RowChanges, RowVersion, WriteResult } from "@/data/writes";
import { type ClockOutError, type ClockSession, clockOutShift, clockSessionStore, handOver } from "./session";

export type ClockOutcome =
  | { status: "ok" }
  | { status: "error"; error: ClockOutError }
  | { status: "failed"; message: string }
  | { status: "conflict"; result: WriteResult<"user_shifts"> };

export type ShiftWrites = {
  insert: (row: NewRow<"user_shifts">) => Promise<WriteResult<"user_shifts">>;
  update: (current: RowVersion, set: RowChanges<"user_shifts">) => Promise<WriteResult<"user_shifts">>;
};

type OngoingShift = { id: string; revision: number; job_id: string; shift_date: string; start_time: string; end_time: string };

const localTails = new Map<string, Promise<unknown>>();

/**
 * Runs `task` once every earlier clock-out and hand-over for the user has finished, in this tab
 * and in the user's other tabs, which share the session through localStorage.
 */
function oneAtATime<R>(userId: string, task: () => Promise<R>): Promise<R> {
  const name = `tidex.clock-session.${userId}`;
  if (typeof navigator !== "undefined" && navigator.locks) return navigator.locks.request(name, task);
  const run = (localTails.get(name) ?? Promise.resolve()).then(task, task);
  localTails.set(name, run.catch(() => {}));
  return run;
}

const sameShift = (row: Row<"user_shifts">, planned: { job_id: string; shift_date: string; start_time: string; end_time: string }) =>
  row.deleted_at == null &&
  row.job_id === planned.job_id &&
  row.shift_date === planned.shift_date &&
  row.start_time.slice(0, 5) === planned.start_time &&
  row.end_time.slice(0, 5) === planned.end_time;

/** What Clock Out Review asks to save, for the session it opened on. */
export type ClockOutReview = { sessionId: string; start: number; end: number; jobId: string | null };

/**
 * Saves the reviewed session as a shift with the session's id, so a retry finds it. It saves
 * nothing when the session ended first, by a hand-over or in another tab, or another session took
 * its place. A shift already saved under the id with other times ends the session without
 * reporting the review as saved.
 */
export function saveClockOut(writes: ShiftWrites, userId: string, review: ClockOutReview, timeZone: string): Promise<ClockOutcome> {
  return oneAtATime(userId, async () => {
    const current = clockSessionStore.get(userId);
    if (current?.id !== review.sessionId) return { status: "error", error: "sessionEnded" };
    const { start, end, jobId } = review;
    const planned = clockOutShift(current, start, end, jobId ?? current.jobId, timeZone);
    if ("error" in planned) return { status: "error", error: planned.error };
    const { job_id } = planned.shift;
    if (job_id === null) return { status: "error", error: "noActiveSession" };
    const result = await writes.insert({ ...planned.shift, job_id });
    if (result.status === "error") return { status: "failed", message: result.message };
    clockSessionStore.clear(userId);
    if (result.status === "exists" && !sameShift(result.row, { ...planned.shift, job_id })) return { status: "error", error: "alreadySaved" };
    return { status: "ok" };
  });
}

/**
 * Hands the session over to the stored shift running now (handOver), unless a clock-out ended
 * it first. False when the server refused it.
 */
export async function handOverSession(writes: ShiftWrites, session: ClockSession, ongoing: OngoingShift, timeZone: string): Promise<boolean> {
  const next = handOver(session, ongoing, timeZone);
  if (next.kind === "keep") return true;
  return oneAtATime(session.userId, async () => {
    if (clockSessionStore.get(session.userId)?.id !== session.id) return true;
    if (next.kind === "backfill") {
      const result = await writes.update({ id: ongoing.id, revision: ongoing.revision }, { start_time: next.start });
      if (result.status !== "ok") return false;
    }
    if (next.kind === "split") {
      for (const shift of next.shifts) {
        const result = await writes.insert(shift);
        if (result.status !== "ok" && result.status !== "exists") return false;
      }
    }
    clockSessionStore.clear(session.userId);
    return true;
  });
}
