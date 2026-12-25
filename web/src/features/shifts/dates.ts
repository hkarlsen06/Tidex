import { addDays, daysInMonth, formatYMD, isoWeekMonday, zonedISODate } from "@payroll";
import { currentLocale } from "@/i18n";

// Calendar days are ISO "YYYY-MM-DD" strings throughout, the format shift rows store.

export { addDays };

export type GridDay = { date: string; inMonth: boolean };

/** The Monday-first weeks that cover a month, with the neighbouring months' days filling the edges. */
export function monthGridDays(year: number, month: number): GridDay[] {
  const first = formatYMD(year, month, 1);
  const last = formatYMD(year, month, daysInMonth(year, month));
  const start = isoWeekMonday(first);
  const end = addDays(isoWeekMonday(last), 6);
  const days: GridDay[] = [];
  for (let date = start; date <= end; date = addDays(date, 1)) {
    days.push({ date, inMonth: date >= first && date <= last });
  }
  return days;
}

export const gridRange = (days: GridDay[]) => ({ start: days[0]!.date, end: days[days.length - 1]!.date });

/** ISO 8601 week number of a date. */
export function isoWeekNumber(date: string): number {
  const thursday = addDays(isoWeekMonday(date), 3);
  const year = Number(thursday.slice(0, 4));
  const jan4 = formatYMD(year, 1, 4);
  const week1 = isoWeekMonday(jan4);
  return Math.round((Date.parse(thursday) - Date.parse(week1)) / (7 * 86_400_000)) + 1;
}

/** `selected_days` keys, Monday first as the chips and the calendar are. */
export const WEEKDAY_ORDER = ["1", "2", "3", "4", "5", "6", "0"] as const;

/** 0 = Sunday ... 6 = Saturday, the keys recurring `selected_days` uses. */
export const weekdayIndex = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** Local calendar date in the device's zone, today unless `at` is given. */
export function localDate(at: number = Date.now()): string {
  const date = new Date(at);
  return formatYMD(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

export const todayIn = (timeZone: string, now: Date) => zonedISODate(now, timeZone);

const dayFormatters = new Map<string, Intl.DateTimeFormat>();

/** A calendar day in the current locale, read in UTC so the zone never shifts it. */
export function formatDate(date: string, options: Intl.DateTimeFormatOptions): string {
  const locale = currentLocale();
  const key = `${locale}|${JSON.stringify(options)}`;
  let formatter = dayFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" });
    dayFormatters.set(key, formatter);
  }
  return formatter.format(new Date(`${date}T00:00:00Z`));
}

/** "Wednesday, 4 December" style. */
export const formatLongDate = (date: string) => formatDate(date, { weekday: "long", day: "numeric", month: "long" });
