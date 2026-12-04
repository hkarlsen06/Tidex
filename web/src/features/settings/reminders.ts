// NotificationSettingsViewModel's reminder rules: minutes before a shift, at most four.

export const MAX_REMINDERS = 4;
/** Hours 0 to 48 and minutes 0 to 59 in the picker. */
export const MAX_REMINDER_HOURS = 48;
export const DEFAULT_REMINDERS = [300];

export const reminderMinutes = (hours: number, minutes: number) => hours * 60 + minutes;
export const splitReminder = (total: number) => ({ hours: Math.floor(total / 60), minutes: total % 60 });
/** A reminder needs at least a minute. */
export const isValidReminder = (total: number) => Number.isInteger(total) && total >= 1;

/** Sorted longest first; a duplicate is dropped. `replacing` swaps one entry for the edited value. */
export function withReminder(list: readonly number[], minutes: number, replacing?: number): number[] {
  const rest = replacing === undefined ? [...list] : list.filter((m) => m !== replacing);
  if (rest.includes(minutes)) return [...list];
  return [...rest, minutes].sort((a, b) => b - a);
}

export const withoutReminder = (list: readonly number[], minutes: number) => list.filter((m) => m !== minutes);
