// Port of OvertimeRateText in OvertimeRateRows.swift.
import { currentLocale, t } from "@/i18n";
import { DAY_MINUTES, ALL_DAYS, type OvertimeRate } from "../model/overtime";
import { formatMinutes } from "@/features/shifts/time";
import { weekdayName } from "../model/weekdays";

const shortNames = () => [t("days.short.sun"), t("days.short.mon"), t("days.short.tue"), t("days.short.wed"), t("days.short.thu"), t("days.short.fri"), t("days.short.sat")];
const shortName = (day: number) => shortNames()[day % 7];
const sameList = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((n, i) => n === b[i]);

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase(currentLocale()) + text.slice(1);

export function overtimeDays(days: readonly number[]): string {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  if (sameList(sorted, ALL_DAYS)) return t("settings.pay.editor.overtime.everyDay");
  if (sameList(sorted, [1, 2, 3, 4, 5])) return t("days.weekdays");
  if (sameList(sorted, [6, 7])) return t("days.weekend");
  if (sorted.length === 0) return "";
  if (sorted.length === 1) return capitalize(weekdayName(sorted[0]));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  // Three or more days in a row read as a range, such as Mon–Sat.
  if (sorted.length >= 3 && last - first === sorted.length - 1) return `${shortName(first)}–${shortName(last)}`;
  return sorted.map(shortName).join(", ");
}

export function overtimeTimes(start: number, end: number): string {
  if (start === 0 && end === DAY_MINUTES) return t("settings.pay.editor.overtime.allDay");
  return `${formatMinutes(start)}–${formatMinutes(end)}`;
}

export function overtimeRateTitle(rate: OvertimeRate): string {
  return rate.days.kind === "publicHolidays" ? t("settings.pay.editor.overtime.publicHolidays") : overtimeDays(rate.days.days);
}

export function overtimeRateSubtitle(rate: OvertimeRate): string {
  const time = overtimeTimes(rate.start, rate.end);
  if (rate.days.kind === "week" && rate.days.alsoOnHolidays && rate.days.days.length !== 7) {
    return t("settings.pay.editor.overtime.alsoHolidays", time);
  }
  return time;
}

/** "+50 %" the way the locale writes it. */
export const overtimePercent = (value: number) =>
  "+" + new Intl.NumberFormat(currentLocale(), { style: "percent", maximumFractionDigits: 2 }).format(value / 100);
