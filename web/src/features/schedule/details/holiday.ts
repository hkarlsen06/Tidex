import { addDays, isNorwegianPublicHolidayDate } from "@payroll";
import { type EditorRule, shiftMinutes } from "./supplements";

// HolidaySupplementSuggestion.swift: a +100% supplement the shift supplements editor offers
// when a shift touches a Norwegian public holiday.

export const HOLIDAY_PERCENT = 100;

/**
 * The part of the shift that falls on a public holiday, as a clock window. A shift-specific rule
 * applies on every weekday and the engine places its window on the shift's day and the next, so a
 * shift across midnight gets a window up to 24:00 for a holiday start, and from 00:00 for a holiday
 * that begins at midnight.
 */
export function holidayWindow(
  shift: { date: string; start: string; end: string },
  isHoliday: (date: string) => boolean = isNorwegianPublicHolidayDate,
): { from: string; to: string } | null {
  const minutes = shiftMinutes(shift.start, shift.end);
  if (!minutes) return null;
  const end = minutes[1];
  const startsOnHoliday = isHoliday(shift.date);
  if (end <= 1440) return startsOnHoliday ? { from: shift.start, to: end === 1440 ? "24:00" : shift.end } : null;
  const endsOnHoliday = isHoliday(addDays(shift.date, 1));
  if (startsOnHoliday && endsOnHoliday) return { from: "00:00", to: "24:00" };
  if (startsOnHoliday) return { from: shift.start, to: "24:00" };
  if (endsOnHoliday) return { from: "00:00", to: shift.end };
  return null;
}

/**
 * The holiday supplement the user added before the shift's times changed, moved to the new holiday
 * hours. A second one would pay the hours they share twice. A rule that pays none of these hours,
 * such as one for the evening before a holiday, is a different supplement. A job's own rule is
 * never taken for it.
 */
export function earlierHolidayRule(
  window: { from: string; to: string },
  rules: readonly EditorRule[],
  addsOnTop: (rule: EditorRule) => boolean,
): EditorRule | null {
  const rule = rules.find(
    (r) => r.isCustom && !r.local && addsOnTop(r) && r.percent === HOLIDAY_PERCENT && sharesHours(r, window),
  );
  return rule ? { ...rule, from: window.from, to: window.to } : null;
}

function sharesHours(rule: { from: string; to: string }, window: { from: string; to: string }): boolean {
  const ruleMinutes = rule.from === rule.to ? null : shiftMinutes(rule.from, rule.to);
  const holiday = shiftMinutes(window.from, window.to);
  if (!ruleMinutes || !holiday) return false;
  const [start, end] = ruleMinutes;
  // A rule that runs past midnight also covers the early hours of the holiday.
  return [0, 1440].some((day) => start - day < holiday[1] && holiday[0] < end - day);
}
