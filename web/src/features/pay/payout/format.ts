// Date and day text for the payday and pay period screens: PaydayText in PaydayCorrectionSheet.swift
// and WageTimelineProcessor.formatDate. Dates are yyyy-MM-dd strings, read as UTC so no day shifts.
import { zonedISODate } from "@payroll";
import { currentLanguage, currentLocale, t } from "@/i18n";
import type { PaydayTimelineChange, PayWindow } from "../model/schedule";

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const yearOf = (iso: string) => Number(iso.slice(0, 4));

/** Today in the browser's zone. */
export const today = () => zonedISODate(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone);

const formatter = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(currentLocale(), { ...options, timeZone: "UTC", calendar: "gregory" });

/** "4 Dec", with the year when it is not this year (WageTimelineProcessor.formatDate). */
export function formatDate(iso: string, now: string = today()): string {
  const withYear = yearOf(iso) !== yearOf(now);
  return formatter({ day: "numeric", month: "short", ...(withYear && { year: "numeric" }) }).format(utc(iso));
}

/** "11 December", with the year when it is not this year (PaydayText.date). */
export function formatLongDate(iso: string, now: string = today()): string {
  const withYear = yearOf(iso) !== yearOf(now);
  return formatter({ day: "numeric", month: "long", ...(withYear && { year: "numeric" }) }).format(utc(iso));
}

/** "11 December", never with a year (PayPeriodEditor example). */
export const formatDayMonth = (iso: string) => formatter({ day: "numeric", month: "long" }).format(utc(iso));

/** "11 December 2026", always with the year (PaydayChangeDetailSheet first payout). */
export const formatFullDate = (iso: string) => formatter({ day: "numeric", month: "long", year: "numeric" }).format(utc(iso));

/** "December 2026" for a yyyy-MM-01 month (PaydayText.month). */
export const formatMonth = (iso: string) => formatter({ month: "long", year: "numeric" }).format(utc(iso));

/** "1–30 November" for a window, with the year when it ends in another year (PaydayText.work). */
export function formatWindow(window: Pick<PayWindow, "start" | "end">, now: string = today()): string {
  const withYear = yearOf(window.end) !== yearOf(now);
  const style = formatter({ day: "numeric", month: "long", ...(withYear && { year: "numeric" }) });
  return style.formatRange(utc(window.start), utc(window.end < window.start ? window.start : window.end));
}

/** "5th", "5." or "5", by language: English suffixes, Norwegian, Danish and German dots (PaydayText.day). */
export function ordinal(day: number): string {
  const language = currentLanguage();
  if (language === "en") {
    const suffix = { one: "st", two: "nd", few: "rd", other: "th" }[new Intl.PluralRules("en", { type: "ordinal" }).select(day) as string];
    return `${day}${suffix ?? "th"}`;
  }
  return ["nb", "nn", "da", "de"].includes(language) ? `${day}.` : String(day);
}

/** A payday as a short ordinal, "last day" for 31 (PaydayText.day). */
export const paydayText = (day: number) => (day >= 31 ? t("settings.pay.payday.lastDayShort") : ordinal(day));

/** "12th" in English, the plain number elsewhere (PaydayText.everyMonth and PayPeriodEditor.ordinal). */
export const plainOrdinal = (day: number) => (currentLanguage() === "en" ? ordinal(day) : String(day));

/** "12th of each month", or the last day (PaydayText.everyMonth). */
export const everyMonth = (day: number) =>
  day >= 31 ? t("settings.pay.payrollDayLastDay") : t("settings.pay.payrollDayFormat", plainOrdinal(day));

/** "15th → 20th" (PaydayText.days). */
export const paydayMove = (change: Pick<PaydayTimelineChange, "oldDay" | "newDay">) =>
  `${paydayText(change.oldDay)} → ${paydayText(change.newDay)}`;

/** The range a change covers: "1 Jan – 31 Mar", "From 1 Jan", "Until 31 Mar" or all periods (PaydayText.range). */
export function formatRange(from: string | null, through: string | null): string {
  if (from !== null && through !== null) return `${formatDate(from)} – ${formatDate(through)}`;
  if (from !== null) return t("settings.pay.period.from", formatDate(from));
  if (through !== null) return t("settings.pay.period.through", formatDate(through));
  return t("settings.pay.payday.allPeriods");
}
