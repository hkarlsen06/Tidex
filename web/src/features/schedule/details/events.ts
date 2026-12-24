// Event rules shared by the details sheet: EventDetailsSheet.swift and EventReminderPlanner.
import { DEFAULT_REMINDER_ANCHOR } from "@/features/shifts/reminders";

export type EventShape = {
  start_date: string;
  end_date: string;
  is_all_day: boolean;
  start_time?: string | null;
  end_time?: string | null;
};

/** EventReminderPlanner.hasEventPassed, on the browser's clock and zone like the iOS device's. */
export function hasEventPassed(event: EventShape, now: Date): boolean {
  const [y, m, d] = event.end_date.split("-").map(Number) as [number, number, number];
  if (event.is_all_day) return new Date(y, m - 1, d + 1).getTime() <= now.getTime();
  if (!event.end_time) return false;
  const [h, min] = event.end_time.split(":").map(Number) as [number, number];
  return new Date(y, m - 1, d, h, min).getTime() <= now.getTime();
}

/** What the editor holds. */
export type EventDraft = {
  note: string;
  allDay: boolean;
  date: string;
  startDate: string;
  endDate: string;
  start: string | null;
  end: string | null;
  reminders: number[];
  anchorTime: string | null;
};

/** EventDetailsSheet.handleAllDayChanged: the draft with All day switched. */
export function withAllDay(draft: EventDraft, allDay: boolean): EventDraft {
  const anchorTime = allDay && draft.reminders.length > 0 ? (draft.anchorTime ?? DEFAULT_REMINDER_ANCHOR) : draft.anchorTime;
  if (allDay) return { ...draft, allDay, anchorTime };
  // A timed event is on one day: the first one picked while it was all day.
  return { ...draft, allDay, date: draft.startDate, endDate: draft.startDate, anchorTime: null };
}

const stored = (end: string | null, start: string | null) => (end === "00:00" && start && start !== "00:00" ? "24:00" : end);

/** The row the draft would save, or null when the editor's save rules refuse it. */
export function eventRowFromDraft(draft: EventDraft) {
  const note = draft.note.trim();
  if (!note) return null;
  const reminders = draft.reminders.length > 0 ? draft.reminders : null;
  if (draft.allDay) {
    if (draft.endDate < draft.startDate) return null;
    if (reminders && !draft.anchorTime) return null;
    return {
      note,
      is_all_day: true,
      start_date: draft.startDate,
      end_date: draft.endDate,
      start_time: null,
      end_time: null,
      notification_minutes_array: reminders,
      notification_anchor_time: reminders ? draft.anchorTime : null,
    };
  }
  const end = stored(draft.end, draft.start);
  if (!draft.start || !end || !(end > draft.start)) return null;
  return {
    note,
    is_all_day: false,
    start_date: draft.date,
    end_date: draft.date,
    start_time: draft.start,
    end_time: end,
    notification_minutes_array: reminders,
    notification_anchor_time: null,
  };
}

export type EventRowValues = NonNullable<ReturnType<typeof eventRowFromDraft>>;
export type EventColumn = keyof EventRowValues;

/** The columns a reminder change outside the edit form saves. */
export const REMINDER_COLUMNS = ["notification_minutes_array", "notification_anchor_time"] as const satisfies readonly EventColumn[];

/** The update for `next` against the saved row: changed columns set, emptied optional ones cleared. Only `columns` are compared. */
export function eventChanges(saved: Record<string, unknown>, next: EventRowValues, columns: readonly EventColumn[] = Object.keys(next) as EventColumn[]) {
  const set: Partial<Record<EventColumn, unknown>> = {};
  const clear: EventColumn[] = [];
  for (const column of columns) {
    const value = next[column];
    const before = saved[column] ?? null;
    if (JSON.stringify(value) === JSON.stringify(before)) continue;
    if (value === null) clear.push(column);
    else set[column] = value;
  }
  return { set, clear };
}

