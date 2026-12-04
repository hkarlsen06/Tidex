import { t } from "@/i18n";

/** ReminderOffsetFormatter.localizedString: "5 hours before", "1 day before", "2 h 30 min before". */
export function reminderLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return t("notification.reminder.minutesBefore", rest);
  if (rest === 0) {
    if (hours === 24) return t("notification.reminder.oneDayBefore");
    if (hours === 48) return t("notification.reminder.twoDaysBefore");
    return t("notification.reminder.hoursBefore", hours);
  }
  return `${hours} ${t("common.hours.short")} ${rest} ${t("common.minutes.short")} ${t("common.before")}`;
}

/** ReminderOffsetFormatter.localizedShiftPickerPreview: the line under the picker. */
export function reminderPreview(hours: number, minutes: number): string {
  if (hours * 60 + minutes < 1) return t("notifications.timePicker.selectTime");
  if (hours === 0) return t("notification.reminder.minutesBeforeShift", minutes);
  if (minutes === 0) {
    if (hours === 24) return t("notification.reminder.oneDayBeforeShift");
    if (hours === 48) return t("notification.reminder.twoDaysBeforeShift");
    return t("notification.reminder.hoursBeforeShift", hours);
  }
  return `${hours} ${t("common.hours.short")} ${minutes} ${t("common.min.short")} ${t("common.beforeShift")}`;
}
