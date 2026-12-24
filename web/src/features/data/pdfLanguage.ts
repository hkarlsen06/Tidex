import type { MessageKey } from "@/i18n";
import en from "@/i18n/generated/en.json";
import { formatDay, formatNumber } from "./format";

/** Every catalog text the PDF prints. */
export const PDF_LABELS = [
  "data.export.pdf.documentTitle",
  "data.export.pdf.nameLabel",
  "data.export.pdf.periodLabel",
  "data.export.pdf.exportedLabel",
  "data.export.pdf.totalPay",
  "data.export.pdf.basePay",
  "data.export.pdf.supplements",
  "data.export.pdf.weekdays",
  "data.export.pdf.saturdays",
  "data.export.pdf.sundaysHolidays",
  "data.export.pdf.sumLabel",
  "data.export.table.date",
  "data.export.table.start",
  "data.export.table.end",
  "data.export.table.job",
  "data.export.table.hours",
  "data.export.table.base",
  "data.export.table.supplement",
  "data.export.table.total",
  "stats.hours",
  "stats.shifts",
] as const satisfies readonly MessageKey[];
export type PdfLabel = (typeof PDF_LABELS)[number];

export const englishLabel = (key: PdfLabel): string => en[key];

/** The catalog text that names another currency's total after the shift types: "+ 90 $". */
export const OTHER_CURRENCY = "stats.hero.otherCurrency" satisfies MessageKey;
export const englishOtherCurrency = (amount: string): string => en[OTHER_CURRENCY].replace("%@", amount);

/** English with the locale's region, so dates keep the region's order where the browser knows it. */
export function englishLocale(locale: string): string {
  try {
    const region = new Intl.Locale(locale).region;
    return region ? `en-${region}` : "en";
  } catch {
    return "en";
  }
}

const pad = (n: number) => String(n).padStart(2, "0");

/** What the PDF formats in `locale`: each month and weekday name, the export time and a number. */
function formatted(locale: string): string[] {
  const months = Array.from({ length: 12 }, (_, month) => `2026-${pad(month + 1)}-01`);
  const weekdays = Array.from({ length: 7 }, (_, day) => `2026-06-${pad(day + 1)}`);
  const stamp = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", calendar: "gregory" });
  return [
    ...months.map((iso) => formatDay(iso, locale, { year: "numeric", month: "long" })),
    ...months.map((iso) => formatDay(iso, locale, { dateStyle: "medium" })),
    ...weekdays.map((iso) => formatDay(iso, locale, { weekday: "short" })),
    ...[9, 21].map((hour) => stamp.format(new Date(2026, 0, 1, hour))),
    formatNumber(-1234567.89, 2, locale),
  ];
}

/**
 * Whether the fonts hold every character of the labels, in the case they are printed in, and of the
 * dates and numbers `locale` writes. jsPDF leaves out a character its font lacks, so a report in a
 * script the fonts lack (Arabic, Chinese, Hindi) would print with empty labels.
 */
export function printsIn(hasGlyph: (code: number) => boolean, labels: readonly string[], locale: string): boolean {
  return [...labels, ...formatted(locale)].every((text) =>
    [...text, ...text.toLocaleUpperCase(locale)].every((character) => hasGlyph(character.codePointAt(0)!)),
  );
}
