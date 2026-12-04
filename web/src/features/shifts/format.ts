import { currentLocale } from "@/i18n";
import { clockMinutes } from "./time";

const MINUTES_PER_DAY = 24 * 60;
const clockFormatters = new Map<string, Intl.DateTimeFormat>();

/** "14:30" in the locale's clock, 24:00 shown as 00:00. */
export function formatClock(time: string): string {
  const locale = currentLocale();
  let formatter = clockFormatters.get(locale);
  if (!formatter) {
    // A 24-hour locale shows 09:05 like iOS's short time style; a 12-hour one shows 9:05 AM.
    const twelveHour = new Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions().hour12;
    formatter = new Intl.DateTimeFormat(locale, { hour: twelveHour ? "numeric" : "2-digit", minute: "2-digit", timeZone: "UTC" });
    clockFormatters.set(locale, formatter);
  }
  const minutes = clockMinutes(time) % MINUTES_PER_DAY;
  return formatter.format(new Date(Date.UTC(2000, 0, 1, Math.floor(minutes / 60), minutes % 60)));
}

export const formatTimeRange = (start: string, end: string) => `${formatClock(start)}–${formatClock(end)}`;

/** Hours as the iOS cells show them: "7.5" style, one decimal, trailing zero dropped. */
export function formatHours(hours: number): string {
  return new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: 1, roundingMode: "halfEven" }).format(hours);
}
