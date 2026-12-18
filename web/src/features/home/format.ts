import { endTimeText } from "@/features/shifts/time";
import { currentLocale, t } from "@/i18n";
import type { RelativeCountdown } from "./model";

// Home's copy for dates and countdowns (ShiftCardFormatter, CountdownFormatter).

const formatters = new Map<string, Intl.DateTimeFormat>();
function dateFormat(options: Intl.DateTimeFormatOptions) {
  const key = `${currentLocale()}|${JSON.stringify(options)}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(currentLocale(), { ...options, timeZone: "UTC", calendar: "gregory" });
    formatters.set(key, formatter);
  }
  return formatter;
}

/** An ISO date as a UTC instant, so formatting never shifts it by the browser's zone. */
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);

const sentenceCase = (text: string) => text.charAt(0).toLocaleUpperCase(currentLocale()) + text.slice(1);

/** "Friday" and "4 Dec" for a card's date line. */
export function dateParts(iso: string) {
  return {
    weekday: sentenceCase(dateFormat({ weekday: "long" }).format(utc(iso))),
    shortWeekday: sentenceCase(dateFormat({ weekday: "short" }).format(utc(iso))),
    dayMonth: dateFormat({ day: "numeric", month: "short" }).format(utc(iso)),
  };
}

/** "Friday 4 December". */
export const longDate = (iso: string) => dateFormat({ weekday: "long", day: "numeric", month: "long" }).format(utc(iso));

/** "15 Sep". */
export const dayMonth = (iso: string) => dateFormat({ day: "numeric", month: "short" }).format(utc(iso));

/** "September 2026". */
export const monthYear = (iso: string) => dateFormat({ month: "long", year: "numeric" }).format(utc(iso));

/** The month's name alone, for "After tax in December". */
export const monthName = (year: number, month: number) =>
  dateFormat({ month: "long" }).format(new Date(Date.UTC(year, month - 1, 1)));

/** "08:00–16:00", 24-hour, en dash, no spaces. */
export const timeRange = (start: string, end: string) => `${start.slice(0, 5)}–${endTimeText(end)}`;

export function relativeText(countdown: RelativeCountdown): string {
  if (countdown.kind === "nextDay") return t(countdown.future ? "common.tomorrow" : "common.yesterday");
  if (countdown.kind === "days") {
    return countdown.future ? t("common.inDaysPlural", countdown.days) : t("common.daysAgoPlural", countdown.days);
  }
  const { hours, minutes, seconds, withSeconds } = countdown;
  const h = `${hours}${t("common.hours.short")}`;
  const m = `${minutes}${t("common.min.short")}`;
  const s = `${seconds}${t("common.seconds.short")}`;
  const parts =
    hours === 0 && minutes === 0
      ? [s]
      : hours === 0
        ? withSeconds ? [m, s] : [m]
        : withSeconds
          ? minutes === 0 ? [h, s] : [h, m, s]
          : minutes === 0 ? [h] : [h, m];
  const text = parts.join(" ");
  return countdown.future ? t("common.inTime", text) : t("common.timeAgo", text);
}

/** "+17%", "-8%", "0%" in the app's locale. */
export const percentText = (whole: number) =>
  new Intl.NumberFormat(currentLocale(), { style: "percent", maximumFractionDigits: 0, signDisplay: "exceptZero" }).format(whole / 100);

/** Hours with two decimals and the short unit: "7.50 h". */
export const hoursText = (hours: number) =>
  `${new Intl.NumberFormat(currentLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(hours)} ${t("common.hours.short")}`;
