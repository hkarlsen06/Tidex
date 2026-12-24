
const numbers = new Map<string, Intl.NumberFormat>();

/** A number with the locale's separators and `decimals` fraction digits, half-even like Swift. */
export function formatNumber(value: number, decimals: number, locale: string): string {
  const key = `${locale}|${decimals}`;
  let format = numbers.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals, roundingMode: "halfEven" });
    numbers.set(key, format);
  }
  return format.format(value);
}

const fixed2 = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false, roundingMode: "halfEven" });

/** C's `%.2f`: a "." decimal and no grouping, whatever the locale. */
export const fixed = (value: number) => fixed2.format(value);

/** A calendar day as a Date at UTC midnight, so no time zone shifts it. */
export const dayDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** A calendar day (YYYY-MM-DD) in the locale, Gregorian like iOS, read at UTC so the browser's zone cannot shift it. */
export const formatDay = (iso: string, locale: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC", calendar: "gregory" }).format(dayDate(iso));
