import { currentLocale, t } from "@/i18n";

const localDayNumber = (ms: number) => {
  const d = new Date(ms);
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
};

/**
 * CountdownFormatter.formatRelativeCountdown in its compact form: "In 2h", "15min ago",
 * "Tomorrow", "In 3d". Days count calendar midnights in the device's zone from
 * `dayBoundary` (the shift's start), so a shift tomorrow morning reads "Tomorrow".
 */
export function compactCountdown(reference: number, dayBoundary: number, now: number): string {
  const future = reference - now > 0;
  const totalSeconds = Math.floor(Math.abs(reference - now) / 1000);
  const days = Math.abs(localDayNumber(dayBoundary) - localDayNumber(now));
  const wrap = (value: string) => (future ? t("common.inTime", value) : t("common.timeAgo", value));

  if (days === 0) {
    const totalMinutes = Math.floor(totalSeconds / 60);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    const value =
      hours > 0
        ? `${hours}${t("common.hours.short")}`
        : minutes > 0
          ? `${minutes}${t("common.min.short")}`
          : `${totalSeconds % 60}${t("common.seconds.short")}`;
    return wrap(value);
  }
  if (days === 1) return future ? t("common.tomorrow") : t("common.yesterday");
  const value = new Intl.NumberFormat(currentLocale(), { style: "unit", unit: "day", unitDisplay: "narrow" })
    .format(days)
    .replace(/\s/g, "");
  return wrap(value);
}
