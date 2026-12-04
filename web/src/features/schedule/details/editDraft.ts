import type { CustomSupplementsData } from "@payroll";
import { clock, storedEndTime } from "@/features/shifts/time";

export type SupplementsEdit = { kind: "unchanged" } | { kind: "changed"; value: CustomSupplementsData | null };

/** A day and its times as stored: a midnight end is 24:00. */
export type Schedule = { date: string; start: string; end: string };

/** What the edit form holds. Times are as picked; the end is stored as 24:00 when it is midnight. */
export type EditDraft = {
  date: string;
  start: string | null;
  end: string | null;
  note: string;
  noteEdited: boolean;
  supplements: SupplementsEdit;
  /** The shift's schedule when editing began. A save sends only what differs from it, so it keeps what another device changed meanwhile. */
  base: Schedule;
};

const scheduleOf = (shift: { shift_date: string; start_time: string; end_time: string }): Schedule => ({
  date: shift.shift_date,
  start: clock(shift.start_time),
  end: storedEndTime(clock(shift.end_time), clock(shift.start_time)),
});

export function draftFrom(shift: { shift_date: string; start_time: string; end_time: string }, note: string | null): EditDraft {
  const end = clock(shift.end_time);
  return {
    date: shift.shift_date,
    start: clock(shift.start_time),
    end: end === "24:00" ? "00:00" : end,
    note: note ?? "",
    noteEdited: false,
    supplements: { kind: "unchanged" },
    base: scheduleOf(shift),
  };
}

/** The draft's schedule as it would be stored, or null while a time is missing. */
export function draftSchedule(draft: EditDraft): Schedule | null {
  if (!draft.start || !draft.end) return null;
  return { date: draft.date, start: draft.start, end: storedEndTime(draft.end, draft.start) };
}

/** ShiftDetailsSheet.hasChanges. */
export function draftChanged(draft: EditDraft): boolean {
  const next = draftSchedule(draft);
  if (!next) return false;
  const { base } = draft;
  return next.date !== base.date || next.start !== base.start || next.end !== base.end || draft.supplements.kind === "changed" || draft.noteEdited;
}

/** The stored shift's columns the person changed since editing began. */
export function draftChanges(draft: EditDraft) {
  const next = draftSchedule(draft);
  const set: { shift_date?: string; start_time?: string; end_time?: string; note?: string; custom_supplements?: CustomSupplementsData } = {};
  const clear: ("note" | "custom_supplements")[] = [];
  if (next && next.date !== draft.base.date) set.shift_date = next.date;
  if (next && next.start !== draft.base.start) set.start_time = next.start;
  if (next && next.end !== draft.base.end) set.end_time = next.end;
  if (draft.noteEdited) {
    const note = draft.note.trim();
    if (note) set.note = note;
    else clear.push("note");
  }
  if (draft.supplements.kind === "changed") {
    if (draft.supplements.value) set.custom_supplements = draft.supplements.value;
    else clear.push("custom_supplements");
  }
  return { set, clear };
}
