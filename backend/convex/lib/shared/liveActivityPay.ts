import { conflictAnalysis } from "./payroll/conflicts";
import { addDays, isoWeekMonday } from "./payroll/dates";
import {
  type LiveActivityRecurringShift,
  type LiveActivityRegularShift,
  normalizeStoredTime,
  projectedRecurringShifts,
} from "./liveActivityScheduling";
import { applyWeeklyOvertime, computeShift } from "./payroll/calc";
import type { ShiftComputed, UserSettings, WageSnapshot } from "./payroll/types";

// Weekly overtime for a Live Activity shift, computed the way the app's
// SharingComputeCore computes it: every shift from the Sunday before the shift's
// ISO week counts, overlapping shifts on a date keep one, then overtime applies in
// start order per job.

/** The Sunday before the ISO week that holds `dateISO`. Its night shift can carry hours into that week. */
export function overtimeWeekStart(dateISO: string): string {
  return addDays(isoWeekMonday(dateISO), -1);
}

type Ordered = { id: string; shift_date: string; start_time: string };

export const inOutputOrder = (a: Ordered, b: Ordered) =>
  a.shift_date.localeCompare(b.shift_date) ||
  normalizeStoredTime(a.start_time).localeCompare(normalizeStoredTime(b.start_time)) ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Shifts the app leaves out of totals: every shift in an overlapping group except its lowest-paid one. */
export function excludedConflictIds(shifts: (Ordered & { end_time: string; computed: ShiftComputed })[]): Set<string> {
  return conflictAnalysis(
    shifts.map((s) => ({
      id: s.id,
      date: s.shift_date,
      startTime: normalizeStoredTime(s.start_time),
      endTime: normalizeStoredTime(s.end_time),
      gross: s.computed.gross,
    })),
  ).excludedIds;
}

/**
 * Pay for `target` with weekly overtime from the user's other shifts in its overtime week.
 * `regular` and `recurring` may hold shifts outside that week; they are filtered here.
 * Only shifts up to the target's date are needed, because later shifts cannot change
 * the overtime of an earlier one.
 */
export function computeLiveActivityShift(
  target: LiveActivityRegularShift,
  regular: LiveActivityRegularShift[],
  recurring: LiveActivityRecurringShift[],
  snapshotFor: (shift: LiveActivityRegularShift) => WageSnapshot | null,
  settings: UserSettings,
): ShiftComputed {
  const from = overtimeWeekStart(target.shift_date);
  const dates: string[] = [];
  for (let date = from; date <= target.shift_date; date = addDays(date, 1)) dates.push(date);

  const byId = new Map<string, LiveActivityRegularShift>();
  for (const shift of [...regular, ...projectedRecurringShifts(recurring, dates)]) {
    if (shift.shift_date >= from && shift.shift_date <= target.shift_date && !byId.has(shift.id)) {
      byId.set(shift.id, shift);
    }
  }
  byId.set(target.id, target);

  const computed = [...byId.values()].map((shift) => ({
    ...shift,
    computed: computeShift(shift, settings, [], snapshotFor(shift), null),
  }));
  const own = computed.find((shift) => shift.id === target.id)!.computed;
  const excluded = excludedConflictIds(computed);
  // A shift the app leaves out of totals has no overtime position; show its own pay.
  if (excluded.has(target.id)) return own;

  const adjusted = applyWeeklyOvertime(
    computed.filter((shift) => !excluded.has(shift.id)).sort(inOutputOrder),
    {
      snapshotForShift: (shift) => snapshotFor(shift as LiveActivityRegularShift),
      effectiveJobIdForShift: (shift) => shift.job_id ?? null,
    },
  );
  return adjusted.find((shift) => shift.id === target.id)?.computed ?? own;
}
