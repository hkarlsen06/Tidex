import { type DemoShiftPay, demoShiftPay } from "@payroll";
import { defaultHourlyWage } from "@/ui/currency";
import { storedEndTime } from "@/features/shifts/time";
import type { CarriedShift } from "./storage";

// PreAuthAddShiftSimulatorViewModel: the shift the pre-auth demo builds. What it pays at the
// currency's example wage comes from the shared engine. Nothing is saved.

export const DEMO_PAYROLL_DAY = 15;

/** The usual start and end pairs offered above the time inputs, most used first. */
export const DEMO_PRESETS = [
  { start: "08:00", end: "16:00", count: 3 },
  { start: "10:00", end: "18:00", count: 2 },
  { start: "14:00", end: "22:00", count: 1 },
] as const;

/** 1 for Monday through 7 for Sunday. */
const weekdayOf = (date: string) => ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;

/** The shift the demo carries: an end of 00:00 after a later start is stored as 24:00. */
export function demoShift(dates: ReadonlySet<string>, start: string | null, end: string | null): CarriedShift | null {
  if (!start || !end || dates.size === 0) return null;
  return { dates: [...dates].sort(), startTime: start, endTime: storedEndTime(end, start) };
}

/** The first Saturday after today in this month, else tomorrow, else today. The calendar shows only this month. */
export function suggestedDate(today: string): string {
  const month = today.slice(0, 7);
  const following = [1, 2, 3, 4, 5, 6, 7]
    .map((offset) => new Date(Date.parse(`${today}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10))
    .filter((date) => date.startsWith(month));
  return following.find((date) => weekdayOf(date) === 6) ?? following[0] ?? today;
}

export const demoPay = (shift: CarriedShift, currency: string): DemoShiftPay => demoShiftPay(shift, defaultHourlyWage(currency));
