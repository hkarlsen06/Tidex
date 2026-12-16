import { ADD_ON_STACKING_GROUP_PREFIX, addDays, isNorwegianPublicHolidayDate } from "@payroll";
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
 * One group for every rule the holiday card adds. Only the highest rule in a group counts, so two
 * holiday supplements never pay the same hours twice.
 */
const HOLIDAY_STACKING_GROUP = `${ADD_ON_STACKING_GROUP_PREFIX}holiday`;

/** The rule the editor opens with: +100% over the holiday hours, paid on top. */
export function holidayDraftRule(window: { from: string; to: string }, key: string): EditorRule {
  const { from, to } = window;
  return { key, from, to, percent: HOLIDAY_PERCENT, isCustom: true, source: { from, to, percent: HOLIDAY_PERCENT, stackingGroup: HOLIDAY_STACKING_GROUP } };
}

/**
 * The supplement the holiday card added before the shift's times changed, moved to the new holiday
 * hours. The card's own group marks it. The card used to give each rule a group of its own, so a
 * +100% rule on top over exactly the holiday hours of the saved times counts too. The card never
 * takes a rule that differs from one it would have added.
 */
export function earlierHolidayRule(
  window: { from: string; to: string },
  saved: { from: string; to: string } | null,
  rules: readonly EditorRule[],
): EditorRule | null {
  const added = (r: EditorRule) =>
    saved !== null &&
    r.isCustom &&
    !r.local &&
    r.percent === HOLIDAY_PERCENT &&
    r.source?.stackingGroup?.startsWith(ADD_ON_STACKING_GROUP_PREFIX) === true &&
    r.from === saved.from &&
    r.to === saved.to;
  const rule = rules.find((r) => r.source?.stackingGroup === HOLIDAY_STACKING_GROUP) ?? rules.find(added);
  if (!rule) return null;
  return { ...rule, from: window.from, to: window.to, source: rule.source && { ...rule.source, stackingGroup: HOLIDAY_STACKING_GROUP } };
}
