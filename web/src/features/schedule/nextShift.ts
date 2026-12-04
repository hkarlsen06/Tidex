import { clockIn, dateIn, endClock, endsNextDay, type Interval, intervalOf, statusAt, viewerZone } from "@/features/friends/schedule";
import type { PricedShift } from "@/features/shifts/pricing";

export type TimedShift = { shift: PricedShift; interval: Interval };

/** Shifts with their instants in the browser's zone, in start order. */
export function timedShifts(shifts: readonly PricedShift[]): TimedShift[] {
  const zone = viewerZone();
  return shifts
    .flatMap((shift) => {
      const { shift_date: shiftDate, start_time: startTime, end_time: endTime } = shift.shift;
      const interval = intervalOf({ shiftDate, startTime, endTime }, zone);
      return interval ? [{ shift, interval }] : [];
    })
    .sort((a, b) => a.interval.start - b.interval.start);
}

/** The shift in progress, else the next one: the first that has not ended (NextShiftDayCard, findNextUpcomingShift). */
export const nextOf = (timed: readonly TimedShift[], now: number) => timed.find((entry) => entry.interval.end > now) ?? null;

export type DayBar = { from: number; to: number; now: number | null };

const minutesOf = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));

/**
 * The shift on a 24-hour bar. It shows today when the shift touches today, so an overnight
 * shift that started yesterday shows its morning part; otherwise the day it starts (ShiftDayBar).
 */
export function dayBar(interval: Interval, now: number, zone = viewerZone()): DayBar {
  const today = dateIn(now, zone);
  const touchesToday = dateIn(interval.start, zone) <= today && dateIn(interval.end - 1, zone) >= today;
  const day = touchesToday ? today : dateIn(interval.start, zone);
  const fraction = (ms: number) => minutesOf(clockIn(ms, zone)) / 1440;
  const from = dateIn(interval.start, zone) < day ? 0 : fraction(interval.start);
  const to = dateIn(interval.end, zone) > day ? 1 : fraction(interval.end);
  return { from, to: Math.max(from, to), now: touchesToday ? fraction(now) : null };
}

export { endClock, endsNextDay, statusAt, viewerZone };
