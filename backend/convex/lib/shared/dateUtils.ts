/**
 * Date and Timezone Utilities
 *
 * This module provides consistent date handling across the application.
 * All shift dates are stored as YYYY-MM-DD strings representing dates in the
 * user's local timezone (typically Europe/Oslo for Norwegian users).
 *
 * Key principles:
 * 1. Shift dates (shift_date) are date-only strings (YYYY-MM-DD)
 * 2. When comparing dates, always parse them in UTC to avoid timezone issues
 * 3. When getting "today" or "current month", use UTC to ensure consistency
 */

/**
 * Parses a YYYY-MM-DD date string as a UTC date at midnight
 * This ensures consistent date comparisons regardless of server timezone
 *
 * @param dateString - Date in YYYY-MM-DD format
 * @returns Date object representing midnight UTC on that date
 *
 * @example
 * parseDateAsUTC("2024-03-15") // Returns Date representing 2024-03-15T00:00:00.000Z
 */
export function parseDateAsUTC(dateString: string): Date {
  return new Date(dateString + "T00:00:00Z");
}

/**
 * Calculate ISO week number for a given date
 * Used for calendar week display
 *
 * @param date - Date object
 * @returns ISO week number (1-53)
 *
 * @example
 * getISOWeek(new Date('2024-01-01')) // 1
 */
export function getISOWeek(date: Date): number {
  const d = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNumber = Math.ceil(
    ((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7
  );
  return weekNumber;
}

/**
 * Clean time string to HH:mm format
 * Handles various input formats from database/API
 *
 * @param time - Time string in various formats
 * @returns Time string in HH:mm format
 *
 * @example
 * cleanTime("12:30:00+01:00") // "12:30"
 * cleanTime("12:30:00") // "12:30"
 * cleanTime("12:30") // "12:30"
 */
export function cleanTime(time: string): string {
  if (!time) return time;

  let cleaned = time;
  const plusIndex = cleaned.indexOf('+');
  const minusIndex = cleaned.lastIndexOf('-');

  if (plusIndex > 0) {
    cleaned = cleaned.substring(0, plusIndex);
  } else if (minusIndex > 2) {
    cleaned = cleaned.substring(0, minusIndex);
  }

  return cleaned.substring(0, 5);
}
