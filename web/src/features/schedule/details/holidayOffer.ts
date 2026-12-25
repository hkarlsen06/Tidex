import { combinationOf } from "./supplements";
import { addDays, getNorwegianHolidays, isNorwegianPublicHolidayDate } from "@payroll";
import { inNorwegian, isNorwegianUser } from "@/i18n/region";
import { holidayWindow } from "./holiday";
import type { EditorRule } from "./supplements";

export type HolidaySuggestion = { holidayName: string; from: string; to: string };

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
