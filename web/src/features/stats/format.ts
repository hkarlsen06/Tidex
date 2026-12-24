import { currentLocale } from "@/i18n";
import { formatMoney } from "@/ui";
import type { FocusMonth } from "./types";

// Number and date formats of the Stats screen. Port of StatsFormat.swift.

export const money = formatMoney;

const cache = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();
function formatter<T extends Intl.NumberFormat | Intl.DateTimeFormat>(key: string, make: (locale: string) => T): T {
  const locale = currentLocale();
  const id = `${locale}|${key}`;
  let found = cache.get(id);
  if (!found) {
    found = make(locale);
    cache.set(id, found);
  }
  return found as T;
}

const date = (month: FocusMonth, day: number) => new Date(Date.UTC(month.year, month.month - 1, day));
const dateFormat = (key: string, options: Intl.DateTimeFormatOptions) =>
  formatter(key, (locale) => new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC", calendar: "gregory" }));

export const sentenceCase = (text: string) => text.charAt(0).toLocaleUpperCase(currentLocale()) + text.slice(1);

/** 0 or 1 fraction digits, half-even like Swift. */
export const hours = (value: number) =>
  formatter("one", (locale) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1, roundingMode: "halfEven" })).format(value);

export const count = (value: number) => formatter("int", (locale) => new Intl.NumberFormat(locale)).format(value);

/** "54,1%", written the way the employment chart has always shown it. */
export const percent = (value: number) => `${hours(value)}%`;

/** Axis labels: 1,5 k, 20 k. */
export const compact = (value: number) =>
  formatter("compact", (locale) => new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 })).format(value);

/** Whole percent with an explicit sign, "+17%" or "-8%", with no "-0%". */
export function percentText(change: number): string {
  // Swift rounds half away from zero.
  const whole = Math.sign(change) * Math.round(Math.abs(change));
  return formatter("signed", (locale) => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0, signDisplay: "exceptZero" })).format(
    (whole === 0 ? 0 : whole) / 100,
  );
}

export const roundHalfAway = (value: number) => Math.sign(value) * Math.round(Math.abs(value));

export function monthName(month: FocusMonth, withYear = false): string {
  return dateFormat(withYear ? "monthYear" : "month", withYear ? { month: "long", year: "numeric" } : { month: "long" }).format(date(month, 1));
}

export const shortMonthName = (month: FocusMonth) => dateFormat("monthShort", { month: "short" }).format(date(month, 1));

export const dayAndMonth = (month: FocusMonth, day: number) => dateFormat("dayMonth", { day: "numeric", month: "short" }).format(date(month, day));

export const weekdayAndDate = (month: FocusMonth, day: number) =>
  dateFormat("weekdayDate", { weekday: "short", day: "numeric", month: "short" }).format(date(month, day));

/** One letter per month, January first. */
export const monthLetters = (): string[] =>
  Array.from({ length: 12 }, (_, i) => dateFormat("monthNarrow", { month: "narrow" }).format(new Date(Date.UTC(2024, i, 1))));

/** One letter per weekday, Monday first. */
export const weekdayLetters = (): string[] =>
  Array.from({ length: 7 }, (_, i) => dateFormat("weekdayNarrow", { weekday: "narrow" }).format(new Date(Date.UTC(2024, 0, 1 + i))));

export const weekNumber = (week: number) => formatter("week", (locale) => new Intl.NumberFormat(locale, { useGrouping: false })).format(week);
