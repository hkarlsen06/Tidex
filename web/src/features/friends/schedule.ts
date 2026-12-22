import type { api } from "@convex/_generated/api";
import { generateVirtualShiftsForMonth } from "@convex/lib/shared/recurring/utils";
import type { EndCondition, SelectedDays } from "@convex/lib/shared/recurring/types";
import type { PricedShift } from "@payroll";
import type { FunctionReturnType } from "convex/server";

// A friend's shared schedule, as SharingComputeCore, SharedShiftInterval and
// SharedScheduleProjection build it on iOS. Dates are "yyyy-MM-dd" and clocks "HH:mm",
// both wall-clock values in the owner's time zone unless a function says otherwise.

export type MonthPayload = NonNullable<FunctionReturnType<typeof api.sharing.sharedMonth>>;
/** The schedule part both sharedMonth and the bootstrap previews carry. */
export type SchedulePayload = Pick<MonthPayload, "owner_time_zone" | "show_earnings" | "settings" | "shifts" | "recurring_shifts" | "snapshots" | "jobs">;

/** One shift of the friend's, recorded or generated from a recurring shift. */
export type FriendShift = {
  id: string;
  shiftDate: string;
  startTime: string;
  endTime: string;
  jobId: string | null;
  recurringId: string | null;
  /** Pay figures, only when the owner shares earnings and the pay engine priced the shift. */
  pay: { gross: number; net: number; taxEnabled: boolean; tax: number } | null;
  /** A better paid shift that overlaps another one the friend shares, so its pay stays out of every total. Set only with `pay`. */
  excluded?: boolean;
  /** The engine's pricing, for the paid hours and the details sheet's breakdown. Its amounts are blank unless `pay` is set. */
  priced?: PricedShift;
};

const DAY_MS = 86_400_000;

/** "HH:mm" from "HH:mm", "HH:mm:ss" or a time with a zone suffix. */
export function cleanClock(time: string): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(time.trim());
  return match ? `${match[1].padStart(2, "0")}:${match[2]}` : time;
}

export const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** Today's date in the device's zone. */
export function localToday(now = Date.now()): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export const addDays = (date: string, days: number) => isoDate(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS);
/** Monday is 0. */
const isoWeekday = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

/** The month grid's days: the Monday on or before the 1st to the Sunday on or after the last day. */
export function visibleRange(year: number, month: number): { start: string; end: string } {
  const first = isoDate(Date.UTC(year, month - 1, 1));
  const last = isoDate(Date.UTC(year, month, 0));
  return { start: addDays(first, -isoWeekday(first)), end: addDays(last, 6 - isoWeekday(last)) };
}

/** Days a shift can move between two zones (SharedScheduleProjection.boundaryDays). */
export const BOUNDARY_DAYS = 2;

/** The months a date range touches, as [year, month] pairs. */
export function monthsBetween(start: string, end: string): [number, number][] {
  const months: [number, number][] = [];
  let y = Number(start.slice(0, 4));
  let m = Number(start.slice(5, 7));
  const endKey = end.slice(0, 7);
  while (`${y}-${String(m).padStart(2, "0")}` <= endKey) {
    months.push([y, m]);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months;
}

/**
 * The friend's shifts dated within [start, end]: recorded ones plus recurring occurrences
 * (ids "virtual-<recurring id>-<date>"), sorted by date, start and id like
 * computeShiftsInRange. Times only: pay is wired in by the shared pay engine.
 */
export function shiftsInRange(payload: SchedulePayload, start: string, end: string): FriendShift[] {
  const shifts: FriendShift[] = payload.shifts
    .filter((s) => s.shift_date >= start && s.shift_date <= end)
    .map((s) => ({
      id: s.id,
      shiftDate: s.shift_date,
      startTime: cleanClock(s.start_time),
      endTime: cleanClock(s.end_time),
      jobId: s.job_id ?? null,
      recurringId: null,
      pay: null,
    }));
  const seen = new Set(shifts.map((s) => s.id));
  for (const recurring of payload.recurring_shifts) {
    for (const [year, month] of monthsBetween(start, end)) {
      const occurrences = generateVirtualShiftsForMonth(
        { year, month },
        {
          selected_days: recurring.selected_days as SelectedDays,
          repeat_interval_weeks: recurring.repeat_interval_weeks,
          end_condition: (recurring.end_condition ?? null) as EndCondition,
          exclusions: (recurring.exclusions ?? []) as string[],
        } as Parameters<typeof generateVirtualShiftsForMonth>[1],
      );
      for (const { date } of occurrences) {
        const id = `virtual-${recurring.id}-${date}`;
        if (date < start || date > end || seen.has(id)) continue;
        seen.add(id);
        shifts.push({
          id,
          shiftDate: date,
          startTime: cleanClock(recurring.start_time),
          endTime: cleanClock(recurring.end_time),
          jobId: recurring.job_id ?? null,
          recurringId: recurring.id,
          pay: null,
        });
      }
    }
  }
  return shifts.sort(byDateStartId);
}

export const byDateStartId = (a: FriendShift, b: FriendShift) =>
  a.shiftDate.localeCompare(b.shiftDate) || a.startTime.localeCompare(b.startTime) || a.id.localeCompare(b.id);

// ---- Time zones ----

/** The owner's zone when it is a real IANA zone ("UTC" or Area/City), else null (scheduleZone). */
export function scheduleZone(id: string | null | undefined): string | null {
  if (!id || (id !== "UTC" && !id.includes("/"))) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: id });
    return id;
  } catch {
    return null;
  }
}

export const viewerZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const partsFormatters = new Map<string, Intl.DateTimeFormat>();
function wallParts(ms: number, zone: string) {
  let format = partsFormatters.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    partsFormatters.set(zone, format);
  }
  const parts = Object.fromEntries(format.formatToParts(ms).map((p) => [p.type, p.value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    clock: `${parts.hour}:${parts.minute}`,
    utc: Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second)),
  };
}

/** The zone's UTC offset in ms at an instant. */
export const offsetAt = (ms: number, zone: string) => wallParts(ms, zone).utc - Math.floor(ms / 1000) * 1000;

/** The instant a wall-clock time on `date` has in `zone`. */
function zonedInstant(date: string, hour: number, minute: number, zone: string): number {
  const wall = Date.parse(`${date}T00:00:00Z`) + (hour * 60 + minute) * 60_000;
  let instant = wall - offsetAt(wall, zone);
  const corrected = wall - offsetAt(instant, zone);
  if (corrected !== instant) instant = corrected;
  return instant;
}

export const dateIn = (ms: number, zone: string) => wallParts(ms, zone).date;
export const clockIn = (ms: number, zone: string) => wallParts(ms, zone).clock;

function parseClock(clock: string): { hour: number; minute: number } | null {
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(clock);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (minute > 59 || hour > 24 || (hour === 24 && (minute !== 0 || Number(match[3] ?? 0) !== 0))) return null;
  return { hour, minute };
}

/** A shift's start and end instants in the owner's zone; an end at or before the start is the next day. */
export type Interval = { start: number; end: number; zone: string; date: string };

export function intervalOf(shift: Pick<FriendShift, "shiftDate" | "startTime" | "endTime">, ownerZone: string | null): Interval | null {
  const zone = scheduleZone(ownerZone);
  const start = parseClock(shift.startTime);
  const end = parseClock(shift.endTime);
  if (!zone || !start || !end || !/^\d{4}-\d{2}-\d{2}$/.test(shift.shiftDate)) return null;
  const startMinutes = start.hour * 60 + start.minute;
  const endMinutes = end.hour * 60 + end.minute;
  const startMs = zonedInstant(shift.shiftDate, start.hour, start.minute, zone);
  const endDate = endMinutes <= startMinutes ? addDays(shift.shiftDate, 1) : shift.shiftDate;
  const endMs = zonedInstant(endDate, end.hour, end.minute, zone);
  return endMs > startMs ? { start: startMs, end: endMs, zone, date: shift.shiftDate } : null;
}

export type ShiftStatus = "active" | "upcoming" | "past";
export const statusAt = (interval: Interval, now: number): ShiftStatus =>
  now < interval.start ? "upcoming" : now < interval.end ? "active" : "past";

/** Whether the owner's clock differs from the viewer's at the shift's start or end. */
export const differs = (interval: Interval, zone: string) =>
  offsetAt(interval.start, interval.zone) !== offsetAt(interval.start, zone) ||
  offsetAt(interval.end, interval.zone) !== offsetAt(interval.end, zone);

/** The end clock in `zone`, "24:00" for an end at midnight after the start day (SharedShiftInterval.endClock). */
export function endClock(interval: Interval, zone: string): string {
  const clock = clockIn(interval.end, zone);
  return clock === "00:00" && dateIn(interval.end, zone) > dateIn(interval.start, zone) ? "24:00" : clock;
}

/** The shift ends on a later day than it starts, other than at midnight. */
export const endsNextDay = (interval: Interval, zone: string) =>
  dateIn(interval.end, zone) > dateIn(interval.start, zone) && endClock(interval, zone) !== "24:00";

/** The active shift, else the next one, else the latest past one (SharingComputeCore.selectPreview). */
export function selectPreview(shifts: FriendShift[], ownerZone: string | null, now: number) {
  const timed = shifts
    .map((shift) => ({ shift, interval: intervalOf(shift, ownerZone) }))
    .filter((x): x is { shift: FriendShift; interval: Interval } => x.interval !== null)
    .sort((a, b) => a.interval.start - b.interval.start);
  return (
    timed.find((x) => statusAt(x.interval, now) === "active") ??
    timed.find((x) => statusAt(x.interval, now) === "upcoming") ??
    timed.at(-1) ??
    null
  );
}

/** Whether to offer "Your time" and "Friend's time", or say the zone is unknown (SharedScheduleProjection.control). */
export type TimeControl = "none" | "choice" | "unknownZone";

export function timeControl(shifts: FriendShift[], ownerZone: string | null, zone: string, now: number): TimeControl {
  const owner = scheduleZone(ownerZone);
  if (!owner) return "unknownZone";
  if (offsetAt(now, owner) !== offsetAt(now, zone)) return "choice";
  return shifts.some((s) => {
    const interval = intervalOf(s, owner);
    return interval !== null && differs(interval, zone);
  })
    ? "choice"
    : "none";
}

/**
 * The shifts re-dated and re-timed to the viewer's clock, kept when the new date is inside
 * [start, end] (SharedScheduleProjection.viewerDated). Pay stays with the shift.
 */
export function viewerDated(shifts: FriendShift[], ownerZone: string | null, zone: string, start: string, end: string): FriendShift[] {
  return shifts
    .flatMap((shift) => {
      const interval = intervalOf(shift, ownerZone);
      if (!interval) return shift.shiftDate >= start && shift.shiftDate <= end ? [shift] : [];
      const date = dateIn(interval.start, zone);
      if (date < start || date > end) return [];
      return [{ ...shift, shiftDate: date, startTime: clockIn(interval.start, zone), endTime: endClock(interval, zone) }];
    })
    .sort((a, b) => a.shiftDate.localeCompare(b.shiftDate) || a.startTime.localeCompare(b.startTime));
}

/** ISO 8601 week-year and week number. */
export function isoWeek(date: string): { year: number; week: number } {
  const thursday = addDays(date, 3 - isoWeekday(date));
  const year = Number(thursday.slice(0, 4));
  const week = Math.floor((Date.parse(`${thursday}T00:00:00Z`) - Date.UTC(year, 0, 1)) / (7 * DAY_MS)) + 1;
  return { year, week };
}
