// Event reminders: LocalEvent.normalizedReminderMinutes and the limits of EventReminderEditorSection.

export const MAX_REMINDERS = 4;
export const MINUTES_PER_DAY = 1440;
/** The time of day an all-day event's reminders fire until the person picks one. */
export const DEFAULT_REMINDER_ANCHOR = "09:00";

/** Minutes before the event with duplicates and negatives dropped, the longest lead first. */
export function normalizeReminderMinutes(minutes: readonly number[] | null | undefined): number[] {
  return [...new Set((minutes ?? []).filter((m) => Number.isFinite(m) && m >= 0))].sort((a, b) => b - a);
}

/** The reminders after adding `minutes` (or replacing the one at `replacing`). Null when nothing would change. */
export function withReminder(current: readonly number[], minutes: number, replacing: number | null): number[] | null {
  const rest = current.filter((m) => m !== replacing);
  if (rest.includes(minutes)) return null;
  if (replacing === null && rest.length >= MAX_REMINDERS) return null;
  return normalizeReminderMinutes([...rest, minutes]);
}
