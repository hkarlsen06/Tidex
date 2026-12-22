import type { CustomSupplementsData } from "@payroll";
import type { PatternColumn } from "@/data/writes";
import { storedEndTime } from "./time";

// Recurring patterns are never materialized: an occurrence is a (pattern, date) pair the engine
// projects. Editing one occurrence changes the pattern row, as ShiftsViewModel+Editing.swift does.

export type Occurrence = { recurringId: string; date: string };

/** The pattern fields these plans read. */
export type PatternRow = {
  id: string;
  job_id?: string | null;
  exclusions?: unknown;
  date_specific_notes?: unknown;
};

/** The occurrence a priced shift stands for, or null for a stored shift. */
export function occurrenceOf(shift: { recurring_id?: string | null; shift_date: string }): Occurrence | null {
  return shift.recurring_id ? { recurringId: shift.recurring_id, date: shift.shift_date } : null;
}

const exclusionsOf = (row: PatternRow): string[] =>
  Array.isArray(row.exclusions) ? row.exclusions.filter((d): d is string => typeof d === "string") : [];

export const notesOf = (row: PatternRow): Record<string, string> =>
  row.date_specific_notes && typeof row.date_specific_notes === "object" ? { ...(row.date_specific_notes as Record<string, string>) } : {};

/** The pattern's exclusions with `dates` added, deduplicated and sorted. */
export function withExclusions(row: PatternRow, dates: readonly string[]): string[] {
  return [...new Set([...exclusionsOf(row), ...dates])].sort();
}

/** Shifts to delete, split into stored rows to remove and pattern dates to exclude, one write per pattern. */
export function planDeletion(shifts: readonly { id: string; recurring_id?: string | null; shift_date: string }[]) {
  const remove: string[] = [];
  const exclude = new Map<string, string[]>();
  for (const shift of shifts) {
    const occurrence = occurrenceOf(shift);
    if (!occurrence) remove.push(shift.id);
    else exclude.set(occurrence.recurringId, [...(exclude.get(occurrence.recurringId) ?? []), occurrence.date]);
  }
  return { remove, exclude };
}

/** "Stop after this date": the pattern ends on the occurrence, inclusive. */
export const stopAfterCondition = (date: string) => ({ type: "end_date" as const, date });

/** What the person changed in the shift details editor. */
export type ShiftEdit = {
  date: string;
  start: string;
  end: string;
  /** Trimmed; null or empty means no note. */
  note: string | null;
  noteEdited: boolean;
  /** undefined leaves supplements as they are, null goes back to the job's own. */
  supplements?: CustomSupplementsData | null;
  /** Set when the person picked another job. */
  jobId?: string;
};

export type NewShiftRow = {
  job_id?: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  note?: string;
  custom_supplements?: CustomSupplementsData;
};

export type OccurrenceEditPlan =
  /** Only the note changed: it is kept on the pattern for that date. */
  | { kind: "note"; note: string | null }
  /**
   * Anything else turns the occurrence into a stored shift and excludes the date from the
   * pattern. With `noteFromPattern` the server gives the shift the date's note as it is then,
   * and the columns in `fromPattern` the pattern's values as they are then.
   */
  | { kind: "convert"; insert: NewShiftRow; noteFromPattern: boolean; fromPattern: PatternColumn[] };

/** The pattern's date notes with `date` set to `note`, or without it when `note` is null. */
export function withNote(row: PatternRow, date: string, note: string | null): Record<string, string> {
  const notes = notesOf(row);
  if (note) notes[date] = note;
  else delete notes[date];
  return notes;
}

/**
 * ShiftsViewModel.convertVirtualShift. `original` is the occurrence as shown when editing
 * began. A conversion carries the edited note to the new shift, or when the note was left
 * alone, the pattern's note for that date as the server has it when the shift saves. The
 * server drops it from the pattern. The job and any time left alone also come from the
 * pattern as the server has it, so an edit made on another device meanwhile is kept. So do a
 * break and supplements set for that date alone. Supplements don't follow the shift to another
 * job, because they replaced the old job's rules.
 */
export function planOccurrenceEdit(
  row: PatternRow,
  original: { date: string; start: string; end: string },
  edit: ShiftEdit,
): OccurrenceEditPlan {
  const note = edit.noteEdited ? edit.note?.trim() || null : null;
  const startChanged = edit.start !== original.start;
  // A legacy pattern stores a midnight end as 00:00 and the editor as 24:00; both are the same shift.
  const endChanged = storedEndTime(edit.end, edit.start) !== storedEndTime(original.end, original.start);
  const jobChanged = edit.jobId !== undefined && edit.jobId !== row.job_id;
  const scheduleOrJobChanged = edit.date !== original.date || startChanged || endChanged || jobChanged;

  if (!scheduleOrJobChanged && edit.supplements === undefined && edit.noteEdited) return { kind: "note", note };

  const jobId = jobChanged ? edit.jobId : row.job_id;
  return {
    kind: "convert",
    insert: {
      ...(jobId ? { job_id: jobId } : {}),
      shift_date: edit.date,
      start_time: edit.start,
      end_time: storedEndTime(edit.end, edit.start),
      ...(note ? { note } : {}),
      ...(edit.supplements ? { custom_supplements: edit.supplements } : {}),
    },
    noteFromPattern: !edit.noteEdited,
    fromPattern: [
      ...(jobChanged ? [] : ["job_id" as const]),
      ...(startChanged ? [] : ["start_time" as const]),
      ...(endChanged ? [] : ["end_time" as const]),
      "custom_pause_windows",
      ...(jobChanged || edit.supplements !== undefined ? [] : ["custom_supplements" as const]),
    ],
  };
}

/** A copy keeps the job, times and supplements; note and pause windows stay behind, as on iOS. */
export function copyRows(
  source: { job_id?: string | null; shift_date: string; start_time: string; end_time: string; custom_supplements?: CustomSupplementsData | null },
  dates: readonly string[],
): NewShiftRow[] {
  return [...new Set(dates)]
    .filter((date) => date !== source.shift_date)
    .sort()
    .map((date) => ({
      ...(source.job_id ? { job_id: source.job_id } : {}),
      shift_date: date,
      start_time: source.start_time.slice(0, 5),
      end_time: storedEndTime(source.end_time.slice(0, 5), source.start_time.slice(0, 5)),
      ...(source.custom_supplements ? { custom_supplements: source.custom_supplements } : {}),
    }));
}
