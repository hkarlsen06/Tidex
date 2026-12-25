import { addDays, shiftEndInstant, zonedInstant, zonedISODate, zonedWallClock } from "@payroll";
import { storedEndTime } from "@/features/shifts/time";

// TemporaryClockSession and ClockSessionRules (ios/TidexApp/Features/Dashboard/TemporaryClockSession.swift).
// A clock-in lives only in this browser until clock-out saves it as a shift.

export type ClockSession = {
  /** Becomes the shift's id at clock-out, so a retried save is idempotent. */
  id: string;
  userId: string;
  jobId: string | null;
  /** Minute-aligned, epoch ms. */
  startedAt: number;
  createdAt: number;
};

/** Shifts store HH:mm start and end only, so a clocked shift must end within 24 hours. */
export const MAX_CLOCK_DURATION_MS = 24 * 60 * 60 * 1000;

export const exceedsMaxDuration = (start: number, end: number) => end - start >= MAX_CLOCK_DURATION_MS;

/**
 * The instant at the start of its minute. Zone offsets are whole minutes, so this is the local
 * minute too, and it stays right in the hour that repeats when clocks go back.
 */
export function minuteAligned(ms: number): number {
  return Math.floor(ms / 60_000) * 60_000;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Local "HH:mm" of an instant. */
export function timeString(ms: number, timeZone: string): string {
  const wall = zonedWallClock(new Date(ms), timeZone);
  return `${pad(wall.hour)}:${pad(wall.minute)}`;
}

export const isoDate = (ms: number, timeZone: string) => zonedISODate(new Date(ms), timeZone);

/** The instant of a local date and "HH:mm". */
export function instantAt(date: string, time: string, timeZone: string): number {
  const [hour, minute] = time.split(":").map(Number);
  return zonedInstant(timeZone, Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10)), hour, minute).getTime();
}

/** The session's shift from its start to `now`: start date, start HH:mm, and now's HH:mm, never before the start. */
export function sessionShiftSoFar(session: ClockSession, now: number, timeZone: string) {
  const start = minuteAligned(session.startedAt);
  const end = Math.max(minuteAligned(now), start);
  return {
    id: session.id,
    job_id: session.jobId,
    shift_date: isoDate(start, timeZone),
    start_time: timeString(start, timeZone),
    end_time: timeString(end, timeZone),
  };
}

const CLOCK_TIME = /^(\d{1,2}):(\d{2})$/;

function isValidClockTime(value: string) {
  const match = CLOCK_TIME.exec(value);
  if (!match) return false;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours >= 0 && hours <= 24 && minutes <= 59 && !(hours === 24 && minutes !== 0);
}

/** Whether `now` falls in the shift's [start, end); an end at or before the start is the next day. */
export function isShiftOngoing(
  shift: { shift_date: string; start_time: string; end_time: string },
  now: number,
  timeZone: string,
): boolean {
  const startTime = shift.start_time.slice(0, 5);
  const endTime = shift.end_time.slice(0, 5);
  if (!isValidClockTime(startTime) || !isValidClockTime(endTime)) return false;
  const end = shiftEndInstant(shift.shift_date, startTime, endTime, timeZone);
  if (end === null) return false;
  const start = instantAt(shift.shift_date, startTime, timeZone);
  return now >= start && now < end.getTime();
}

/** The earliest stored shift from yesterday to tomorrow that is running now. */
export function findOngoingShift<S extends { shift_date: string; start_time: string; end_time: string }>(
  shifts: readonly S[],
  now: number,
  timeZone: string,
): S | null {
  const today = isoDate(now, timeZone);
  const from = addDays(today, -1);
  const to = addDays(today, 1);
  return (
    shifts
      .filter((s) => s.shift_date >= from && s.shift_date <= to)
      .sort((a, b) => (a.shift_date === b.shift_date ? a.start_time.localeCompare(b.start_time) : a.shift_date < b.shift_date ? -1 : 1))
      .find((s) => isShiftOngoing(s, now, timeZone)) ?? null
  );
}

type WallRow = { shift_date: string; start_time: string; end_time: string };

/**
 * The stored shift running now that a session hands over to: one on the session's job first, so a
 * shift on another job that began earlier can't hide it, else the earliest one.
 */
export function handOverTarget<S extends WallRow & { job_id: string }>(
  shifts: readonly S[],
  session: ClockSession,
  now: number,
  timeZone: string,
): S | null {
  const own = session.jobId === null ? null : findOngoingShift(shifts.filter((s) => s.job_id === session.jobId), now, timeZone);
  return own ?? findOngoingShift(shifts, now, timeZone);
}

type ScheduledShift = WallRow & { id: string };

/**
 * The scheduled shift "end now" acts on: the one with `id` while it still runs, else the earliest
 * running stored shift, then a running recurring occurrence (refreshClockActiveState).
 */
export function runningShift<S extends ScheduledShift, O extends { shift: ScheduledShift & { recurring_id?: string | null } }>(
  shifts: readonly S[],
  occurrences: readonly O[],
  now: number,
  timeZone: string,
  id?: string,
): { kind: "persisted"; shift: S } | { kind: "computed"; shift: O } | null {
  if (id !== undefined) {
    const stored = shifts.find((s) => s.id === id);
    if (stored) return isShiftOngoing(stored, now, timeZone) ? { kind: "persisted", shift: stored } : null;
    const occurrence = occurrences.find((o) => o.shift.id === id && o.shift.recurring_id != null);
    return occurrence && isShiftOngoing(occurrence.shift, now, timeZone) ? { kind: "computed", shift: occurrence } : null;
  }
  const persisted = findOngoingShift(shifts, now, timeZone);
  if (persisted) return { kind: "persisted", shift: persisted };
  const computed = occurrences.find((o) => o.shift.recurring_id != null && isShiftOngoing(o.shift, now, timeZone));
  return computed ? { kind: "computed", shift: computed } : null;
}

const HOUR_MS = 60 * 60_000;

/** The first instant after `after` that the clock shows `time`: later that day, in the repeated hour's second pass, or the next day. */
function firstAfter(after: number, time: string, timeZone: string): number {
  const date = isoDate(after, timeZone);
  const first = instantAt(date, time, timeZone);
  if (first > after) return first;
  const repeated = first + HOUR_MS;
  return repeated > after && timeString(repeated, timeZone) === time ? repeated : instantAt(addDays(date, 1), time, timeZone);
}

/** The last instant before `before` that the clock shows `time`: earlier that day, in the repeated hour's second pass, or the day before. */
function lastBefore(before: number, time: string, timeZone: string): number {
  const date = isoDate(before, timeZone);
  const day = instantAt(date, time, timeZone) < before ? date : addDays(date, -1);
  const first = instantAt(day, time, timeZone);
  const repeated = first + HOUR_MS;
  return repeated < before && timeString(repeated, timeZone) === time ? repeated : first;
}

/**
 * The review sheet's range (ClockSessionRules.reviewRange). A time still showing its original
 * instant keeps it, as iOS keeps its Dates. An edited start is the last time before the untouched
 * end that the clock shows it. An edited end is the first time after the start that the clock shows
 * it. When both were edited, the start may have moved across midnight either way, so the range
 * nearest the clocked one counts.
 */
export function resolveReviewRange(
  startTime: string,
  endTime: string,
  original: { start: number; end: number },
  timeZone: string,
): { start: number; end: number; crossesMidnight: boolean } {
  const endKept = timeString(original.end, timeZone) === endTime;
  const day = isoDate(original.start, timeZone);
  const starts =
    timeString(original.start, timeZone) === startTime
      ? [original.start]
      : endKept
        ? [lastBefore(original.end, startTime, timeZone)]
        : [0, -1, 1].map((offset) => instantAt(addDays(day, offset), startTime, timeZone));
  const distance = (range: { start: number; end: number }) => Math.abs(range.start - original.start) + Math.abs(range.end - original.end);
  // The session's own day comes first, so it wins a tie.
  const { start, end } = starts
    .map((from) => ({ start: from, end: endKept ? original.end : firstAfter(from, endTime, timeZone) }))
    .reduce((nearest, range) => (distance(range) < distance(nearest) ? range : nearest));
  // An end on a midnight closes the start's day (24:00), so only a later end crosses midnight.
  return { start, end, crossesMidnight: isoDate(end - 1, timeZone) !== isoDate(start, timeZone) };
}

export type ClockOutError =
  | "alreadySaved"
  | "clockChanged"
  | "clockChangedEndNow"
  | "invalidRange"
  | "maxDurationExceeded"
  | "noActiveSession"
  | "sessionEnded";

/**
 * Whether pay reads the row's end on the date `end` falls on. A row holds its start's date and two
 * wall times, and pay reads an end not after the start, or 24:00, as the next day. Across a clock
 * change the wall times can name another day than the real one: from the first 02:45 to the
 * second 02:15 is 30 minutes, but a row 02:45-02:15 pays 23.5 hours.
 */
export function paysEndOnItsDate(row: WallRow, end: number, timeZone: string): boolean {
  const paid = shiftEndInstant(row.shift_date, row.start_time.slice(0, 5), row.end_time.slice(0, 5), timeZone);
  return paid !== null && isoDate(paid.getTime(), timeZone) === isoDate(end, timeZone);
}

/** The end time "end now" writes on a running shift (endShiftNow), or why it can't. */
export function endNowTime(shift: WallRow, now: number, timeZone: string): { endTime: string } | { error: ClockOutError } {
  const endTime = storedEndTime(timeString(now, timeZone), shift.start_time.slice(0, 5));
  // An end equal to the start reads as a 24-hour shift, so a shift can't end in its first minute.
  if (endTime === shift.start_time.slice(0, 5)) return { error: "invalidRange" };
  if (!paysEndOnItsDate({ ...shift, end_time: endTime }, now, timeZone)) return { error: "clockChangedEndNow" };
  return { endTime };
}

type ClockedShift = { id: string; job_id: string | null; shift_date: string; start_time: string; end_time: string };

export type HandOver =
  /** Nothing to save: the shift began first, on the session's job, and already holds the session's time. */
  | { kind: "clear" }
  /** The session runs on: it began inside a shift for another job, which can't hold its time. */
  | { kind: "keep" }
  /** The shift's start moves back to the session's. */
  | { kind: "backfill"; start: string }
  /** The session's time before the shift saves as its own shifts, the last ending where the shift starts. */
  | { kind: "split"; shifts: (ClockedShift & { job_id: string })[] };

/**
 * What a session does once a stored shift runs (ClockSessionReconciler), and the session then
 * ends unless it is kept. A shift on the session's job that began later the same day takes the
 * session's start. When it can't, as for a session on another job, one from the day before, or
 * one that would put an overnight shift's end on the start's day, the time before the shift is
 * saved apart on the session's job, so no clocked time is lost, moved to another job, or paid twice.
 */
export function handOver(session: ClockSession, ongoing: WallRow & { job_id: string }, timeZone: string): HandOver {
  const ongoingStart = ongoing.start_time.slice(0, 5);
  const shiftStart = instantAt(ongoing.shift_date, ongoingStart, timeZone);
  const sameJob = session.jobId === null || session.jobId === ongoing.job_id;
  if (session.startedAt >= shiftStart) return sameJob ? { kind: "clear" } : { kind: "keep" };
  const start = timeString(session.startedAt, timeZone);
  if (sameJob && isoDate(session.startedAt, timeZone) === ongoing.shift_date) {
    const end = shiftEndInstant(ongoing.shift_date, ongoingStart, ongoing.end_time.slice(0, 5), timeZone);
    if (end !== null && paysEndOnItsDate({ ...ongoing, start_time: start }, end.getTime(), timeZone)) return { kind: "backfill", start };
  }
  const shifts = clockedDays(session, shiftStart, session.jobId ?? ongoing.job_id, timeZone);
  // Only a session of 24 hours or more can't be saved, and the reconciler drops those first.
  return shifts ? { kind: "split", shifts } : { kind: "keep" };
}

/** The id of the session's `n`th saved day: the session's own, then ones made from it, so a retry finds them. */
function dayId(sessionId: string, n: number): string {
  if (n === 0) return sessionId;
  const last = (parseInt(sessionId.slice(-2), 16) ^ n) & 0xff;
  return sessionId.slice(0, -2) + last.toString(16).padStart(2, "0");
}

/**
 * The session's time up to `end` as one shift, or one shift per local day when the clock change
 * makes one row pay the wrong length: from 02:30 to 03:00 the next day across the spring change
 * is 23.5 hours, but a row 02:30-03:00 pays 30 minutes.
 */
function clockedDays(session: ClockSession, end: number, jobId: string, timeZone: string): (ClockedShift & { job_id: string })[] | null {
  const whole = clockOutShift(session, session.startedAt, end, jobId, timeZone);
  if ("shift" in whole) return [{ ...whole.shift, job_id: jobId }];
  if (whole.error !== "clockChanged") return null;
  const days: (ClockedShift & { job_id: string })[] = [];
  for (let from = session.startedAt; from < end; ) {
    const to = Math.min(end, instantAt(addDays(isoDate(from, timeZone), 1), "00:00", timeZone));
    const startTime = timeString(from, timeZone);
    const day = {
      id: dayId(session.id, days.length),
      job_id: jobId,
      shift_date: isoDate(from, timeZone),
      start_time: startTime,
      end_time: storedEndTime(timeString(to, timeZone), startTime),
    };
    if (!paysEndOnItsDate(day, to, timeZone)) return null;
    days.push(day);
    from = to;
  }
  return days;
}

/** commitTemporaryClockOut's checks, then the shift to insert. */
export function clockOutShift(
  session: ClockSession | null,
  start: number,
  end: number,
  jobId: string | null,
  timeZone: string,
): { error: ClockOutError } | { shift: ClockedShift } {
  if (session === null) return { error: "noActiveSession" };
  if (end <= start) return { error: "invalidRange" };
  if (exceedsMaxDuration(session.startedAt, end) || exceedsMaxDuration(start, end)) return { error: "maxDurationExceeded" };
  const startTime = timeString(start, timeZone);
  const shift = {
    id: session.id,
    job_id: jobId,
    shift_date: isoDate(start, timeZone),
    start_time: startTime,
    // A shift ending at midnight is stored as 24:00, as the add screen saves it.
    end_time: storedEndTime(timeString(end, timeZone), startTime),
  };
  if (!paysEndOnItsDate(shift, end, timeZone)) return { error: "clockChanged" };
  return { shift };
}

/** Whole minutes as "Xh Ym" for the review header, "--" when the range is not positive. */
export function durationParts(start: number, end: number): { hours: number; minutes: number } | null {
  const minutes = Math.floor((end - start) / 60_000);
  if (!(minutes > 0)) return null;
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}

const KEY_PREFIX = "dashboard.clock.temporary-session";
const storageKey = (userId: string) => `${KEY_PREFIX}.${userId}`;

function isSession(value: unknown): value is ClockSession {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    typeof v.userId === "string" &&
    (v.jobId === null || typeof v.jobId === "string") &&
    typeof v.startedAt === "number" &&
    typeof v.createdAt === "number"
  );
}

/** TemporaryClockSessionStore over localStorage, keyed per user like iOS. */
export const clockSessionStore = {
  /** The stored text, which changes exactly when the session does. */
  raw(userId: string): string | null {
    try {
      return localStorage.getItem(storageKey(userId));
    } catch {
      return null;
    }
  },
  get(userId: string): ClockSession | null {
    try {
      const raw = clockSessionStore.raw(userId);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      return isSession(parsed) && parsed.userId === userId ? parsed : null;
    } catch {
      return null;
    }
  },
  save(session: ClockSession) {
    try {
      localStorage.setItem(storageKey(session.userId), JSON.stringify(session));
    } catch {}
    notify();
  },
  clear(userId: string) {
    try {
      localStorage.removeItem(storageKey(userId));
    } catch {}
    notify();
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith(KEY_PREFIX)) listener();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  },
};

const listeners = new Set<() => void>();
function notify() {
  for (const listener of listeners) listener();
}
