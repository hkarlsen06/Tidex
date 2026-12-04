// Interface stub: the Add helper replaces this with the iOS EventReminderEditorSection port.

/** Reminders as events store them: minutes before the event, and for all-day events the time of day they fire. */
export type ReminderValue = { minutes: number[]; anchorTime: string | null };

export function EventReminderEditor(_props: {
  allDay: boolean;
  value: ReminderValue;
  onChange: (value: ReminderValue) => void;
  disabled?: boolean;
}) {
  return null;
}
