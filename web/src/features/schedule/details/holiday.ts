import { addDays, isNorwegianPublicHolidayDate } from "@payroll";
import { shiftMinutes } from "./supplements";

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

