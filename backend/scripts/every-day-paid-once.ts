import { expect } from "bun:test";
import { type PayoutSchedule, payWindowForDate, payWindowsPaidInMonth } from "../convex/lib/shared/payroll/payPeriod";

/** Checks that each day from `from` through `through` falls in exactly one pay window. */
export function expectEveryDayPaidOnce(s: PayoutSchedule, from: string, through: string) {
  const windows = Array.from({ length: 14 }, (_, i) => {
    const year = Number(from.slice(0, 4)) + Math.floor((Number(from.slice(5, 7)) - 1 + i) / 12);
    const month = ((Number(from.slice(5, 7)) - 1 + i) % 12) + 1;
    return payWindowsPaidInMonth(s, year, month);
  }).flat();
  for (let d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= through; d.setUTCDate(d.getUTCDate() + 1)) {
    const day = d.toISOString().slice(0, 10);
    const owners = windows.filter((w) => w.start <= day && day <= w.end);
    expect({ day, owners: owners.length }).toEqual({ day, owners: 1 });
    expect(owners[0]).toEqual(payWindowForDate(s, day));
  }
}
