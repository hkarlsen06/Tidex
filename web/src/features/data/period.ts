import { isValidISODate } from "@payroll";
import { monthBounds } from "@/features/month/store";
import { formatDay } from "./format";

/** A closed range of calendar days, YYYY-MM-DD both ends. */
export type DateRange = { from: string; to: string };

/** ExportPeriodPreset, in the order the picker lists them. */
export type PeriodPreset = "lastMonth" | "currentMonth" | "lastYear" | "currentYear" | "custom";
export const PERIOD_PRESETS: PeriodPreset[] = ["lastMonth", "currentMonth", "lastYear", "currentYear", "custom"];

export type Today = { year: number; month: number };

/** The month the browser's clock is in. */
export const todayOf = (now: Date): Today => ({ year: now.getFullYear(), month: now.getMonth() + 1 });

const pad = (n: number) => String(n).padStart(2, "0");

export const yearRange = (year: number): DateRange => ({ from: `${year}-01-01`, to: `${year}-12-31` });

export function monthRange(year: number, month: number): DateRange {
  const { start, end } = monthBounds(year, month);
  return { from: start, to: end };
}

/** The range a preset stands for; null for Custom. */
export function presetRange(preset: PeriodPreset, { year, month }: Today): DateRange | null {
  switch (preset) {
    case "currentMonth":
      return monthRange(year, month);
    case "lastMonth":
      return month === 1 ? monthRange(year - 1, 12) : monthRange(year, month - 1);
    case "currentYear":
      return yearRange(year);
    case "lastYear":
      return yearRange(year - 1);
    case "custom":
      return null;
  }
}

/** The preset whose range is exactly `range`, else Custom. */
export function presetFor(range: DateRange, today: Today): PeriodPreset {
  return PERIOD_PRESETS.find((preset) => {
    const candidate = presetRange(preset, today);
    return candidate !== null && candidate.from === range.from && candidate.to === range.to;
  }) ?? "custom";
}

/** Both ends are real dates and the range does not run backwards. */
export const isValidRange = (range: DateRange) =>
  isValidISODate(range.from) && isValidISODate(range.to) && range.from <= range.to;

/** The two dates of the custom period; an end is null while its field is partly typed. */
export type OpenRange = { from: string | null; to: string | null };

/**
 * `range` with one end set to `value`. A start after the end, or an end before the start, stops at
 * the other end, so the range can't run backwards: the iOS pickers bound each other the same way.
 */
export function withEnd(range: OpenRange, end: keyof OpenRange, value: string | null): OpenRange {
  const other = end === "from" ? range.to : range.from;
  const crosses = value !== null && other !== null && (end === "from" ? value > other : value < other);
  return { ...range, [end]: crosses ? other : value };
}

const parts = (iso: string) => {
  const [year, month, day] = iso.split("-").map(Number);
  return { year, month, day };
};

/** The year when the range is 1 January to 31 December of one year. */
export function wholeYear({ from, to }: DateRange): number | null {
  const a = parts(from);
  const b = parts(to);
  return a.year === b.year && a.month === 1 && a.day === 1 && b.month === 12 && b.day === 31 ? a.year : null;
}

const isLastDayOfMonth = (iso: string) => {
  const { year, month, day } = parts(iso);
  return day === Number(monthBounds(year, month).end.slice(8));
};

/** The whole calendar month the range covers, if it covers exactly one. */
export function wholeMonth({ from, to }: DateRange): { year: number; month: number } | null {
  const a = parts(from);
  const b = parts(to);
  return a.day === 1 && a.year === b.year && a.month === b.month && isLastDayOfMonth(to) ? { year: a.year, month: a.month } : null;
}

/** "2026", "September 2026", or "d MMM y – d MMM y": the period line of the PDF. */
export function periodText(range: DateRange, locale: string): string {
  if (!isValidRange(range)) return `${range.from} – ${range.to}`;
  const year = wholeYear(range);
  if (year !== null) return String(year);
  const month = wholeMonth(range);
  if (month !== null) return formatDay(range.from, locale, { year: "numeric", month: "long" });
  const abbreviated: Intl.DateTimeFormatOptions = { dateStyle: "medium" };
  return `${formatDay(range.from, locale, abbreviated)} – ${formatDay(range.to, locale, abbreviated)}`;
}

/** Lowercased name tokens joined by "-", so a name cannot add path separators. Else "tidex". */
export function fileNamePrefix(userName: string): string {
  const words = userName
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  return words.length === 0 ? "tidex" : words.join("-");
}

/** buildFilename: ola-nordmann_jan-2026.pdf, _01-15jan-2026, _01jan-15feb-2026, _dec2025-jan2026. */
export function exportFilename(range: DateRange, extension: "pdf" | "csv", locale: string, userName: string): string {
  const prefix = fileNamePrefix(userName);
  if (!isValidRange(range)) return `${prefix}_export.${extension}`;

  const year = wholeYear(range);
  if (year !== null) return `${prefix}_${year}.${extension}`;

  const from = parts(range.from);
  const to = parts(range.to);
  const monthName = (iso: string) => formatDay(iso, locale, { month: "short" }).toLocaleLowerCase(locale);
  const fromMonth = monthName(range.from);
  const toMonth = monthName(range.to);
  const sameMonth = from.year === to.year && from.month === to.month;

  if (sameMonth && wholeMonth(range)) return `${prefix}_${fromMonth}-${from.year}.${extension}`;
  if (sameMonth) return `${prefix}_${pad(from.day)}-${pad(to.day)}${fromMonth}-${from.year}.${extension}`;
  if (from.year === to.year) {
    return `${prefix}_${pad(from.day)}${fromMonth}-${pad(to.day)}${toMonth}-${from.year}.${extension}`;
  }
  return `${prefix}_${fromMonth}${from.year}-${toMonth}${to.year}.${extension}`;
}

/** The label of a preset in the picker: month names sentence-cased in the user's language. */
export function presetLabel(preset: PeriodPreset, today: Today, locale: string, customLabel: string): string {
  const range = presetRange(preset, today);
  if (range === null) return customLabel;
  if (preset === "lastYear" || preset === "currentYear") return String(parts(range.from).year);
  const month = formatDay(range.from, locale, { month: "long" });
  return month.charAt(0).toLocaleUpperCase(locale) + month.slice(1);
}
