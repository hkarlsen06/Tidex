import { describe, expect, test } from "bun:test";
import {
  isPaydayHistory,
  PAYDAY_HISTORY_LIMIT,
  type PaydayChange,
  type PayoutSchedule,
  payoutDateForDate,
  payoutScheduleFor,
  payWindowForDate,
  payWindowsPaidInMonth,
} from "../convex/lib/mcp/payPeriod";

// The same vectors as the payday history cases in ios/TidexAppTests/PayPeriodTests.swift.

const calendarMonth = { type: "monthly" as const, startDay: 1, payoutMonthOffset: 1 as const };
const sixteenth = { type: "monthly" as const, startDay: 16, payoutMonthOffset: 0 as const };

function schedule(period: PayoutSchedule["period"], payrollDay: number, paydayHistory: PaydayChange[]): PayoutSchedule {
  return { period, payrollDay, paydayHistory };
}

const paid = (s: PayoutSchedule, year: number, month: number) =>
  payWindowsPaidInMonth(s, year, month).map((w) => `${w.start}..${w.end} -> ${w.payoutDate}`);

function eachDay(from: string, to: string): string[] {
  const days: string[] = [];
  for (let d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
    days.push(d.toISOString().slice(0, 10));
  }
  return days;
}

/** Every worked day from July to December 2026 is in exactly one window paid in some month. */
function expectEveryDayPaidOnce(s: PayoutSchedule) {
  const months = Array.from({ length: 10 }, (_, i) => ({ year: 2026 + Math.floor((5 + i) / 12), month: ((5 + i) % 12) + 1 }));
  const windows = months.flatMap(({ year, month }) => payWindowsPaidInMonth(s, year, month));
  for (const day of eachDay("2026-07-01", "2026-12-31")) {
    const owners = windows.filter((w) => w.start <= day && day <= w.end);
    expect({ day, owners: owners.length }).toEqual({ day, owners: 1 });
    expect(owners[0]).toEqual(payWindowForDate(s, day));
  }
}

describe("payday history", () => {
  test("no history pays every window on the current payday", () => {
    const s = schedule(sixteenth, 25, []);
    expect(payoutDateForDate(s, "2026-09-10")).toBe("2026-09-25");
    expect(paid(s, 2026, 10)).toEqual(["2026-09-16..2026-10-15 -> 2026-10-25"]);
    expectEveryDayPaidOnce(s);
  });

  test("calendar month pays earlier months on the old payday", () => {
    const s = schedule(calendarMonth, 20, [{ until: "2026-09-30", payroll_day: 10 }]);
    expect(payoutDateForDate(s, "2026-09-30")).toBe("2026-10-10");
    expect(payoutDateForDate(s, "2026-10-01")).toBe("2026-11-20");
    expect(paid(s, 2026, 10)).toEqual(["2026-09-01..2026-09-30 -> 2026-10-10"]);
    expect(paid(s, 2026, 11)).toEqual(["2026-10-01..2026-10-31 -> 2026-11-20"]);
    expectEveryDayPaidOnce(s);
  });

  test("a later payday that can no longer be paid in the end month leaves a month with no payout", () => {
    const s = schedule(sixteenth, 10, [{ until: "2026-09-15", payroll_day: 25 }]);
    expect(paid(s, 2026, 9)).toEqual(["2026-08-16..2026-09-15 -> 2026-09-25"]);
    expect(paid(s, 2026, 10)).toEqual([]);
    expect(paid(s, 2026, 11)).toEqual(["2026-09-16..2026-10-15 -> 2026-11-10"]);
    expect(paid(s, 2026, 12)).toEqual(["2026-10-16..2026-11-15 -> 2026-12-10"]);
    expectEveryDayPaidOnce(s);
  });

  test("a payday that moves into the end month pays two windows in one month", () => {
    const s = schedule(sixteenth, 25, [{ until: "2026-09-15", payroll_day: 10 }]);
    expect(paid(s, 2026, 9)).toEqual(["2026-07-16..2026-08-15 -> 2026-09-10"]);
    expect(paid(s, 2026, 10)).toEqual([
      "2026-08-16..2026-09-15 -> 2026-10-10",
      "2026-09-16..2026-10-15 -> 2026-10-25",
    ]);
    expect(paid(s, 2026, 11)).toEqual(["2026-10-16..2026-11-15 -> 2026-11-25"]);
    expectEveryDayPaidOnce(s);
  });

  test("a change dated in the future keeps the old payday until then", () => {
    const s = schedule(calendarMonth, 5, [{ until: "2027-01-31", payroll_day: 20 }]);
    expect(payoutDateForDate(s, "2026-12-15")).toBe("2027-01-20");
    expect(payoutDateForDate(s, "2027-01-31")).toBe("2027-02-20");
    expect(payoutDateForDate(s, "2027-02-01")).toBe("2027-03-05");
  });

  test("several changes each pay their own windows", () => {
    const s = schedule(calendarMonth, 25, [
      { until: "2026-08-31", payroll_day: 5 },
      { until: "2026-10-31", payroll_day: 15 },
    ]);
    expect(["2026-08-10", "2026-09-10", "2026-10-10", "2026-11-10"].map((d) => payoutDateForDate(s, d))).toEqual([
      "2026-09-05",
      "2026-10-15",
      "2026-11-15",
      "2026-12-25",
    ]);
  });

  test("biweekly pay ignores the payday history", () => {
    const period = { type: "biweekly" as const, anchorEnd: "2026-11-08", payoutDelayDays: 5 };
    expect(paid(schedule(period, 15, [{ until: "2026-12-31", payroll_day: 1 }]), 2026, 11)).toEqual(
      paid(schedule(period, 15, []), 2026, 11),
    );
  });

  test("a job row's unreadable history counts as none", () => {
    const job = { payroll_day: 20, payday_history: [{ until: "2026-09-30", payroll_day: 40 }] };
    expect(payoutScheduleFor(job).paydayHistory).toEqual([]);
    expect(payoutScheduleFor({ payday_history: [{ until: "2026-09-30", payroll_day: 10 }] }, 12)).toEqual({
      period: calendarMonth,
      payrollDay: 12,
      paydayHistory: [{ until: "2026-09-30", payroll_day: 10 }],
    });
  });
});

describe("jobs_payday_history_valid", () => {
  test("accepts sorted entries with real dates and paydays 1 to 31", () => {
    expect(isPaydayHistory([])).toBe(true);
    expect(
      isPaydayHistory([
        { until: "2024-02-29", payroll_day: 1 },
        { until: "2026-09-30", payroll_day: 31 },
      ]),
    ).toBe(true);
  });

  test.each([
    ["not an array", { until: "2026-09-30", payroll_day: 10 }],
    ["unsorted", [{ until: "2026-10-31", payroll_day: 10 }, { until: "2026-09-30", payroll_day: 12 }]],
    ["repeated date", [{ until: "2026-09-30", payroll_day: 10 }, { until: "2026-09-30", payroll_day: 12 }]],
    ["impossible date", [{ until: "2026-02-30", payroll_day: 10 }]],
    ["date with time", [{ until: "2026-09-30T00:00:00Z", payroll_day: 10 }]],
    ["payday 0", [{ until: "2026-09-30", payroll_day: 0 }]],
    ["payday 32", [{ until: "2026-09-30", payroll_day: 32 }]],
    ["fractional payday", [{ until: "2026-09-30", payroll_day: 1.5 }]],
    ["payday as text", [{ until: "2026-09-30", payroll_day: "10" }]],
    ["extra key", [{ until: "2026-09-30", payroll_day: 10, note: "x" }]],
    ["missing key", [{ until: "2026-09-30" }]],
  ])("rejects %s", (_, value) => {
    expect(isPaydayHistory(value)).toBe(false);
  });

  test("caps the history length", () => {
    const entries = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ until: `${2000 + i}-01-31`, payroll_day: 10 }));
    expect(isPaydayHistory(entries(PAYDAY_HISTORY_LIMIT))).toBe(true);
    expect(isPaydayHistory(entries(PAYDAY_HISTORY_LIMIT + 1))).toBe(false);
  });
});
