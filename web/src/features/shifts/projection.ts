import type { EndCondition, SelectedDays } from "@convex/lib/shared/recurring/types";
import { generateVirtualShiftsForMonth, resolveEndWindow } from "@convex/lib/shared/recurring/utils";
import { addDays } from "@payroll";
import { clock, clockMinutes } from "./time";

// What a recurring pattern produces and where it collides with shifts already saved:
// RecurringShiftProjector, ShiftConflictDetector and RecurringAnchorSelection from the iOS app.

export type { EndCondition, SelectedDays };

/** Months a pattern with no end is projected for in the preview, as RecurringShiftProjector.generateDates does. */
const INDEFINITE_PREVIEW_YEARS = 2;

export type PatternShape = {
  selectedDays: SelectedDays;
  /** 0 is every week, 1 every second week, up to 8. */
  interval: number;
  endCondition: EndCondition;
};

/** The weekday key ("0" Sunday to "6") an anchor date belongs to. */
export const weekdayKey = (date: string) => String(new Date(`${date}T00:00:00Z`).getUTCDay()) as keyof SelectedDays;

/** RecurringAnchorSelection.toggledSelectedDays: tapping a weekday's anchor again removes it, any other date replaces it. */
export function toggleAnchor(days: SelectedDays, date: string, requireOne: boolean): SelectedDays {
  const key = weekdayKey(date);
  const next = { ...days };
  if (next[key] === date) {
    if (!requireOne || Object.keys(next).length > 1) delete next[key];
  } else {
    next[key] = date;
  }
  return next;
}

/** The end condition as the app writes it: the legacy end date field `value` reads as `date`. */
export function normalizeEndCondition(raw: unknown): EndCondition {
  if (!raw || typeof raw !== "object") return null;
  const condition = raw as { type?: unknown; value?: unknown; date?: unknown };
  if ((condition.type === "months" || condition.type === "years") && typeof condition.value === "number") {
    return { type: condition.type, value: condition.value };
  }
  if (condition.type === "end_date") {
    const date = typeof condition.date === "string" ? condition.date : condition.value;
    if (typeof date === "string") return { type: "end_date", date };
  }
  return null;
}

const monthsBetween = (from: Date, to: Date) =>
  (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + to.getUTCMonth() - from.getUTCMonth();

/** Every date the pattern falls on, earliest first. A pattern with no end is projected two years from its first anchor. */
export function projectDates(pattern: PatternShape, exclusions: readonly string[] = []): string[] {
  if (Object.keys(pattern.selectedDays).length === 0) return [];
  const endCondition: EndCondition = pattern.endCondition ?? { type: "years", value: INDEFINITE_PREVIEW_YEARS };
  const window = resolveEndWindow(pattern.selectedDays, endCondition);
  if (!window) return [];
  const draft = {
    start_time: "00:00",
    end_time: "00:00",
    repeat_interval_weeks: pattern.interval as 0,
    selected_days: pattern.selectedDays,
    end_condition: endCondition,
    exclusions: [...exclusions],
  };
  const dates: string[] = [];
  for (let step = 0; step <= monthsBetween(window.minMonth, window.maxMonth); step++) {
    const month = new Date(Date.UTC(window.minMonth.getUTCFullYear(), window.minMonth.getUTCMonth() + step, 1));
    for (const shift of generateVirtualShiftsForMonth({ year: month.getUTCFullYear(), month: month.getUTCMonth() + 1 }, draft)) {
      dates.push(shift.date);
    }
  }
  return [...new Set(dates)].sort();
}

/** The pattern's dates in one calendar month, for the anchor calendar. A pattern with no end has none to stop at. */
export function projectMonth(pattern: PatternShape, year: number, month: number): string[] {
  if (Object.keys(pattern.selectedDays).length === 0) return [];
  return generateVirtualShiftsForMonth(
    { year, month },
    {
      start_time: "00:00",
      end_time: "00:00",
      repeat_interval_weeks: pattern.interval as 0,
      selected_days: pattern.selectedDays,
      end_condition: pattern.endCondition,
      exclusions: [],
    },
  ).map((shift) => shift.date);
}

/** A shift on a calendar day, as saved: the start day, with an end at or before the start running into the next day. */
export type Slot = { date: string; start: string; end: string };

const DAY = 24 * 60;
const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number) => aStart < bEnd && bStart < aEnd;

/** Minutes each day is taken, splitting a shift that runs past midnight across both days. */
function occupiedByDay(slots: readonly Slot[]): Map<string, [number, number][]> {
  const map = new Map<string, [number, number][]>();
  const add = (date: string, from: number, to: number) => map.set(date, [...(map.get(date) ?? []), [from, to]]);
  for (const slot of slots) {
    const start = clockMinutes(slot.start);
    const end = clockMinutes(slot.end);
    if (end > start) add(slot.date, start, end);
    else {
      add(slot.date, start, DAY);
      add(addDays(slot.date, 1), 0, end);
    }
  }
  return map;
}

/**
 * ShiftConflictDetector.detectConflicts: the dates where a shift from `start` to `end` overlaps
 * a saved one, whichever job it belongs to. Shifts that only touch do not overlap.
 */
export function conflictingDates(dates: readonly string[], start: string, end: string, existing: readonly Slot[]): Set<string> {
  const conflicts = new Set<string>();
  if (dates.length === 0 || !/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) return conflicts;
  const occupied = occupiedByDay(existing);
  const startMinutes = clockMinutes(start);
  const endMinutes = clockMinutes(end);
  const crossesMidnight = endMinutes <= startMinutes;
  for (const date of dates) {
    const today = occupied.get(date) ?? [];
    const clashes = crossesMidnight
      ? today.some(([from, to]) => overlaps(startMinutes, DAY, from, to)) ||
        (occupied.get(addDays(date, 1)) ?? []).some(([from, to]) => overlaps(0, endMinutes, from, to))
      : today.some(([from, to]) => overlaps(startMinutes, endMinutes, from, to));
    if (clashes) conflicts.add(date);
  }
  return conflicts;
}

type StoredShift = { shift_date: string; start_time: string; end_time: string; deleted_at?: string | null };
type StoredPattern = {
  start_time: string;
  end_time: string;
  repeat_interval_weeks: number;
  selected_days: unknown;
  end_condition?: unknown;
  exclusions?: unknown;
  deleted_at?: string | null;
};

/** The saved shifts and recurring occurrences from `from` to `to` (a night shift carries into the day after). */
export function existingSlots(shifts: readonly StoredShift[], patterns: readonly StoredPattern[], from: string, to: string): Slot[] {
  const slots: Slot[] = [];
  for (const shift of shifts) {
    if (shift.deleted_at == null && shift.shift_date >= addDays(from, -1) && shift.shift_date <= to) {
      slots.push({ date: shift.shift_date, start: clock(shift.start_time), end: clock(shift.end_time) });
    }
  }
  for (const pattern of patterns) {
    if (pattern.deleted_at != null) continue;
    const draft = {
      start_time: pattern.start_time,
      end_time: pattern.end_time,
      repeat_interval_weeks: pattern.repeat_interval_weeks as 0,
      selected_days: (pattern.selected_days ?? {}) as SelectedDays,
      end_condition: normalizeEndCondition(pattern.end_condition),
      exclusions: Array.isArray(pattern.exclusions) ? (pattern.exclusions as string[]) : [],
    };
    const first = new Date(`${addDays(from, -1)}T00:00:00Z`);
    const last = new Date(`${to}T00:00:00Z`);
    for (let step = 0; step <= monthsBetween(first, last); step++) {
      const month = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + step, 1));
      for (const shift of generateVirtualShiftsForMonth({ year: month.getUTCFullYear(), month: month.getUTCMonth() + 1 }, draft)) {
        slots.push({ date: shift.date, start: clock(pattern.start_time), end: clock(pattern.end_time) });
      }
    }
  }
  return slots;
}

export type RecurringPreview = {
  /** Every date the pattern falls on. */
  projected: string[];
  /** The projected dates that overlap a saved shift. They are saved as the pattern's exclusions. */
  conflicts: string[];
};

/** The preview sheet's lists: what the pattern produces, and which of those days are already taken. */
export function previewRecurring(
  pattern: PatternShape,
  start: string,
  end: string,
  shifts: readonly StoredShift[],
  patterns: readonly StoredPattern[],
): RecurringPreview {
  const projected = projectDates(pattern);
  if (projected.length === 0) return { projected, conflicts: [] };
  // A night shift on the last date runs into the day after, so that day's shifts can clash too.
  const existing = existingSlots(shifts, patterns, projected[0]!, addDays(projected[projected.length - 1]!, 1));
  return { projected, conflicts: [...conflictingDates(projected, start, end, existing)].sort() };
}
