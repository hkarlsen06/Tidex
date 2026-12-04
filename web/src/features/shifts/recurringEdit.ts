import type { RecurringShiftRow } from "@/data/reads";
import { clock, storedEndTime } from "./time";
import { type Hhmm, parseTime } from "./timeInput";
import { type EndCondition, normalizeEndCondition, type SelectedDays } from "./projection";

/** What the pattern editor changes: RecurringShiftEditorSheet's edit state. */
export type PatternForm = {
  start: Hhmm | null;
  end: Hhmm | null;
  interval: number;
  days: SelectedDays;
  endCondition: EndCondition;
  exclusions: string[];
};

type PatternRow = Pick<RecurringShiftRow, "start_time" | "end_time" | "repeat_interval_weeks" | "selected_days" | "end_condition" | "exclusions">;

const sortedUnique = (dates: readonly string[]) => [...new Set(dates)].sort();

export const exclusionsOf = (row: Pick<RecurringShiftRow, "exclusions">): string[] =>
  sortedUnique(Array.isArray(row.exclusions) ? row.exclusions.filter((d): d is string => typeof d === "string") : []);

export function formFromPattern(row: PatternRow): PatternForm {
  return {
    start: parseTime(clock(row.start_time)),
    end: parseTime(clock(row.end_time)),
    interval: row.repeat_interval_weeks,
    days: { ...((row.selected_days ?? {}) as SelectedDays) },
    endCondition: normalizeEndCondition(row.end_condition),
    exclusions: exclusionsOf(row),
  };
}

const sameDays = (a: SelectedDays, b: SelectedDays) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

export type PatternChanges = {
  set: Partial<{
    start_time: string;
    end_time: string;
    repeat_interval_weeks: number;
    selected_days: SelectedDays;
    end_condition: NonNullable<EndCondition>;
    exclusions: string[];
  }>;
  /** Switching back to no end clears the column; iOS never could. */
  clear: "end_condition"[];
};

/** The fields that differ from the saved pattern, or null when nothing changed or the form is incomplete. */
export function patternChanges(row: PatternRow, form: PatternForm): PatternChanges | null {
  if (form.start === null || form.end === null || Object.keys(form.days).length === 0) return null;
  const saved = formFromPattern(row);
  const set: PatternChanges["set"] = {};
  const clear: PatternChanges["clear"] = [];
  const end = storedEndTime(form.end, form.start);
  if (form.start !== saved.start) set.start_time = form.start;
  if (end !== storedEndTime(saved.end ?? "", saved.start ?? "")) set.end_time = end;
  if (form.interval !== saved.interval) set.repeat_interval_weeks = form.interval;
  if (!sameDays(form.days, saved.days)) set.selected_days = form.days;
  if (JSON.stringify(form.endCondition) !== JSON.stringify(saved.endCondition)) {
    if (form.endCondition === null) clear.push("end_condition");
    else set.end_condition = form.endCondition;
  }
  if (JSON.stringify(sortedUnique(form.exclusions)) !== JSON.stringify(saved.exclusions)) set.exclusions = sortedUnique(form.exclusions);
  // A start change alone must keep the end as saved, so both times go together.
  if (set.start_time !== undefined || set.end_time !== undefined) {
    set.start_time = form.start;
    set.end_time = end;
  }
  return Object.keys(set).length === 0 && clear.length === 0 ? null : { set, clear };
}

/**
 * The editor's change for `saved`, the pattern as the server has it now. The edited fields are
 * whole values; the exclusions keep dates another device added and lose only the ones the
 * person restored since `opened`.
 */
export function rebasePatternChanges(changes: PatternChanges, opened: PatternRow, saved: PatternRow): PatternChanges {
  const kept = changes.set.exclusions;
  if (kept === undefined) return changes;
  const restored = new Set(exclusionsOf(opened).filter((date) => !kept.includes(date)));
  return { ...changes, set: { ...changes.set, exclusions: exclusionsOf(saved).filter((date) => !restored.has(date)) } };
}
