import { combinationOf } from "./supplements";
import { addDays, getNorwegianHolidays, isNorwegianPublicHolidayDate } from "@payroll";
import { currentLanguage } from "@/i18n";
import { holidayWindow } from "./holiday";
import type { EditorRule } from "./supplements";

export type HolidaySuggestion = { holidayName: string; from: string; to: string };

const NORWEGIAN = new Set(["nb", "nn", "no"]);
const inNorwegian = () => NORWEGIAN.has(currentLanguage().split("-")[0]!.toLowerCase());

function browserRegion(): string | undefined {
  try {
    return new Intl.Locale(navigator.language).maximize().region;
  } catch {
    return undefined;
  }
}

/** Locale.isNorwegianUser: a Norwegian region, or the app in Norwegian. */
export const isNorwegianUser = () => browserRegion() === "NO" || inNorwegian();

/** The suggestion for a shift, or null outside Norway or when the shift misses every public holiday. */
export function holidaySuggestion(shift: { date: string; start: string; end: string }): HolidaySuggestion | null {
  if (!isNorwegianUser()) return null;
  const window = holidayWindow(shift);
  if (!window) return null;
  const date = isNorwegianPublicHolidayDate(shift.date) ? shift.date : addDays(shift.date, 1);
  const holiday = getNorwegianHolidays(Number(date.slice(0, 4))).find((h) => h.date === date);
  if (!holiday) return null;
  return { holidayName: inNorwegian() ? holiday.nameNO : holiday.nameEN, ...window };
}

/** Whether the rules already hold this supplement, so the card has nothing left to offer. */
export const isHolidayAccepted = (suggestion: HolidaySuggestion, rules: readonly EditorRule[]) =>
  rules.some((rule) => combinationOf(rule) === "addsOnTop" && rule.from === suggestion.from && rule.to === suggestion.to);
