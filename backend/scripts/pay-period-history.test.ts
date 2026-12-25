import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { jobView } from "../convex/lib/mcp/pay";
import { payChangedOn } from "../convex/lib/mcp/payPeriod";
import {
  canonicalPayPeriodHistoryFix,
  changingPayPeriod,
  isPayPeriodHistory,
  PAY_PERIOD_HISTORY_LIMIT,
  type PaydayChange,
  payoutDateForDate,
  type PayoutSchedule,
  payoutScheduleFor,
  type PayPeriodChange,
  payPeriodChangedOn,
  payWindowForDate,
  payWindowsPaidInMonth,
  type StoredPayPeriod,
} from "../convex/lib/shared/payroll/payPeriod";
import { ToolError } from "../convex/lib/mcp/shiftTimes";

type Vectors = {
  pay_period_changes: {
    name: string;
    period: StoredPayPeriod;
    pay_period_history: PayPeriodChange[];
    new_period: StoredPayPeriod;
    after_window_ending: string | null;
    expected_period: StoredPayPeriod;
    expected_pay_period_history: PayPeriodChange[];
  }[];
  pay_windows: {
    name: string;
    period: StoredPayPeriod;
    pay_period_history: PayPeriodChange[];
    payroll_day: number;
    payday_history: PaydayChange[];
    dates: { date: string; window: string }[];
    paid_in: { month: string; windows: string[] }[];
  }[];
};

// PaydayChangeVectorTests.swift checks the app against the same file.
const vectors: Vectors = JSON.parse(
  readFileSync(new URL("../../ios/TidexAppTests/Fixtures/PaydayChangeVectors.json", import.meta.url), "utf8"),
);

const calendarMonth: StoredPayPeriod = { type: "monthly", startDay: 1, payoutMonthOffset: 1 };
const sixteenth: StoredPayPeriod = { type: "monthly", startDay: 16, payoutMonthOffset: 0 };
const twoWeekly: StoredPayPeriod = { type: "biweekly", anchorEnd: "2026-11-08", payoutDelayDays: 4 };

function schedule(
  period: StoredPayPeriod,
  periodHistory: PayPeriodChange[],
  payrollDay = 20,
  paydayHistory: PaydayChange[] = [],
): PayoutSchedule {
  return { period, periodHistory, payrollDay, paydayHistory };
}

const described = (w: { start: string; end: string; payoutDate: string }) => `${w.start}..${w.end} -> ${w.payoutDate}`;

function expectEveryDayPaidOnce(s: PayoutSchedule, from: string, through: string) {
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

describe("pay windows across pay period changes, like the app", () => {
  test.each(vectors.pay_windows.map((v) => [v.name, v] as const))("%s", (_, v) => {
    const s = schedule(v.period, v.pay_period_history, v.payroll_day, v.payday_history);
    for (const { date, window } of v.dates) expect(described(payWindowForDate(s, date))).toBe(window);
    for (const { month, windows } of v.paid_in) {
      expect(payWindowsPaidInMonth(s, Number(month.slice(0, 4)), Number(month.slice(5, 7))).map(described)).toEqual(windows);
    }
    expectEveryDayPaidOnce(s, "2026-06-01", "2027-05-31");
  });

  test.each(vectors.pay_period_changes.map((v) => [v.name, v] as const))("%s", (_, v) => {
    expect(
      changingPayPeriod({ period: v.period, periodHistory: v.pay_period_history }, v.new_period, v.after_window_ending),
    ).toEqual({ period: v.expected_period, periodHistory: v.expected_pay_period_history });
  });
});

describe("a job row's pay period history", () => {
  const moved = [{ until: "2026-10-31", pay_period: calendarMonth }];

  test("earlier windows keep their period", () => {
    const s = payoutScheduleFor({ payroll_day: 20, pay_period: sixteenth, pay_period_history: moved });
    expect(payoutDateForDate(s, "2026-10-10")).toBe("2026-11-20");
    expect(payoutDateForDate(s, "2026-11-05")).toBe("2026-11-20");
  });

  test("an unreadable history counts as none", () => {
    const job = { payroll_day: 20, pay_period: sixteenth, pay_period_history: [{ until: "2026-10-31", pay_period: { type: "weekly" } }] };
    expect(payoutScheduleFor(job).periodHistory).toEqual([]);
  });

  test("an old build writing the period of the last entry leaves no history", () => {
    expect(canonicalPayPeriodHistoryFix({ pay_period: undefined, pay_period_history: moved })).toEqual({ pay_period_history: undefined });
    expect(canonicalPayPeriodHistoryFix({ pay_period: sixteenth, pay_period_history: moved })).toEqual({});
    expect(
      canonicalPayPeriodHistoryFix({
        pay_period: sixteenth,
        pay_period_history: [{ until: "2026-08-31", pay_period: twoWeekly }, { until: "2026-10-31", pay_period: sixteenth }],
      }),
    ).toEqual({ pay_period_history: [{ until: "2026-08-31", pay_period: twoWeekly }] });
  });

  test("the assistant lists earlier pay periods", () => {
    const view = jobView(
      { id: "j", name: "Store", currency: "kr", is_default: true, payroll_day: 20, pay_period: sixteenth, pay_period_history: moved },
      [],
      { today: "2026-12-02" },
    );
    expect(view.pay_period).toEqual({ type: "monthly", start_day: 16, payout_month_offset: 0 });
    expect(view.earlier_pay_periods).toEqual([{ pay_period: { type: "calendar_month" }, for_periods_ending_by: "2026-10-31" }]);
  });
});

describe("jobs_pay_period_history_valid", () => {
  test("accepts sorted entries with real dates and periods the app reads", () => {
    expect(isPayPeriodHistory([])).toBe(true);
    expect(
      isPayPeriodHistory([
        { until: "2024-02-29", pay_period: twoWeekly },
        { until: "2026-10-31", pay_period: calendarMonth },
      ]),
    ).toBe(true);
  });

  test.each([
    ["not an array", { until: "2026-10-31", pay_period: calendarMonth }],
    ["unsorted", [{ until: "2026-10-31", pay_period: calendarMonth }, { until: "2026-09-30", pay_period: sixteenth }]],
    ["repeated date", [{ until: "2026-10-31", pay_period: calendarMonth }, { until: "2026-10-31", pay_period: sixteenth }]],
    ["impossible date", [{ until: "2026-02-30", pay_period: calendarMonth }]],
    ["no period", [{ until: "2026-10-31", pay_period: null }]],
    ["start day 29", [{ until: "2026-10-31", pay_period: { type: "monthly", startDay: 29, payoutMonthOffset: 0 } }]],
    ["start day as text", [{ until: "2026-10-31", pay_period: { type: "monthly", startDay: "16", payoutMonthOffset: 0 } }]],
    ["delay 28", [{ until: "2026-10-31", pay_period: { ...twoWeekly, payoutDelayDays: 28 } }]],
    ["extra key in the period", [{ until: "2026-10-31", pay_period: { ...calendarMonth, note: "x" } }]],
    ["extra key", [{ until: "2026-10-31", pay_period: calendarMonth, note: "x" }]],
  ])("rejects %s", (_, value) => {
    expect(isPayPeriodHistory(value)).toBe(false);
  });

  test("caps the history length", () => {
    const entries = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ until: `${2000 + i}-01-31`, pay_period: i % 2 ? calendarMonth : sixteenth }));
    expect(isPayPeriodHistory(entries(PAY_PERIOD_HISTORY_LIMIT))).toBe(true);
    expect(isPayPeriodHistory(entries(PAY_PERIOD_HISTORY_LIMIT + 1))).toBe(false);
  });
});

describe("save_job pay_period", () => {
  test("pay periods already paid keep their period", () => {
    const changed = payPeriodChangedOn(schedule(calendarMonth, []), sixteenth, "2026-11-21");
    expect(changed).toEqual({ period: sixteenth, periodHistory: [{ until: "2026-10-31", pay_period: calendarMonth }] });
    const after = schedule(changed.period, changed.periodHistory);
    expect(payoutDateForDate(after, "2026-10-31")).toBe("2026-11-20");
    expect(payoutDateForDate(after, "2026-11-01")).toBe("2026-11-20");
    expect(payoutDateForDate(after, "2026-11-16")).toBe("2026-12-20");
  });

  test("the period still waiting for its payout moves with the change", () => {
    const changed = payPeriodChangedOn(schedule(calendarMonth, []), sixteenth, "2026-11-18");
    expect(changed.periodHistory).toEqual([{ until: "2026-09-30", pay_period: calendarMonth }]);
  });

  test("restating the current period keeps a planned change", () => {
    const planned = schedule(sixteenth, [{ until: "2026-12-31", pay_period: calendarMonth }]);
    expect(payPeriodChangedOn(planned, sixteenth, "2026-11-21")).toEqual({ period: sixteenth, periodHistory: planned.periodHistory });
  });

  test("restating the period of the next payout keeps a planned change", () => {
    const planned = schedule(sixteenth, [{ until: "2026-12-31", pay_period: calendarMonth }]);
    expect(payPeriodChangedOn(planned, calendarMonth, "2026-11-21")).toEqual({ period: sixteenth, periodHistory: planned.periodHistory });
  });

  test("a two-weekly job keeps the two weeks already paid", () => {
    const changed = payPeriodChangedOn(schedule(twoWeekly, []), calendarMonth, "2026-11-14");
    expect(changed).toEqual({ period: calendarMonth, periodHistory: [{ until: "2026-11-08", pay_period: twoWeekly }] });
    expect(payoutDateForDate(schedule(changed.period, changed.periodHistory), "2026-11-09")).toBe("2026-12-20");
  });

  test("a new payday with a new period applies to the windows of the new period", () => {
    const changed = payChangedOn(schedule(calendarMonth, []), { period: sixteenth, payrollDay: 25 }, "2026-11-21");
    expect(changed.periodHistory).toEqual([{ until: "2026-10-31", pay_period: calendarMonth }]);
    expect(changed.paydayHistory).toEqual([{ until: "2026-11-15", payroll_day: 20 }]);
    expect(payoutDateForDate(changed, "2026-11-05")).toBe("2026-11-20");
    expect(payoutDateForDate(changed, "2026-11-16")).toBe("2026-12-25");
  });

  test("more than the stored limit of changes is refused", () => {
    const history = Array.from({ length: PAY_PERIOD_HISTORY_LIMIT }, (_, i) => ({
      until: `${1970 + i}-01-31`,
      pay_period: i % 2 ? calendarMonth : sixteenth,
    }));
    const planned = schedule(sixteenth, history);
    expect(() => payChangedOn(planned, { period: twoWeekly, payrollDay: planned.payrollDay }, "2026-11-21")).toThrow(ToolError);
  });
});
