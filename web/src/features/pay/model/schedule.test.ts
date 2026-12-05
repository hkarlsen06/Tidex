// Ports the payday timeline and draft cases of ios/TidexAppTests/PayPeriodTests.swift, and runs
// ios/TidexAppTests/Fixtures/PaydayChangeVectors.json through the pieces the pay screens use.
import { describe, expect, test } from "bun:test";
import { CALENDAR_MONTH_PERIOD, firstUnpaidWindow, payWindowForDate, type StoredPayPeriod } from "@payroll";
import vectors from "../../../../../ios/TidexAppTests/Fixtures/PaydayChangeVectors.json";
import {
  createPaydayDraft,
  createPayoutDraft,
  fixedStretch,
  paydayEdit,
  paydayHasChanges,
  paydayPayoutGaps,
  paydayResult,
  payoutPeriodResult,
  payPeriodEdit,
  replacedChanges,
} from "./payout";
import {
  changingPayday,
  changingPayPeriod,
  correctingPayday,
  firstWindowPaidOnOrAfter,
  paydayChangeLastDay,
  paydayChanges,
  previousWindow,
  removingPaydayChange,
  taxChangeStart,
  timeline,
  type PaydayChange,
  type PayoutSchedule,
} from "./schedule";

const sixteenth: StoredPayPeriod = { type: "monthly", startDay: 16, payoutMonthOffset: 0 };
const always = (period: StoredPayPeriod) => ({ period, periodHistory: [] });
const schedule = (period: StoredPayPeriod, payrollDay: number, paydayHistory: PaydayChange[] = []): PayoutSchedule => ({
  ...always(period),
  payrollDay,
  paydayHistory,
});
const calendarTimeline = timeline(20, [
  { until: "2026-03-31", payroll_day: 5 },
  { until: "2026-08-31", payroll_day: 10 },
]);
const onCalendar = (t: { payrollDay: number; paydayHistory: PaydayChange[] }) => schedule(CALENDAR_MONTH_PERIOD, t.payrollDay, t.paydayHistory);

describe("payday timeline", () => {
  test("changing payday before, between and after recorded changes", () => {
    const s = onCalendar(calendarTimeline);
    expect(changingPayday(s, 25, "2027-01-01")).toEqual(
      timeline(25, [...calendarTimeline.paydayHistory, { until: "2026-12-31", payroll_day: 20 }]),
    );
    expect(changingPayday(s, 25, "2026-06-01")).toEqual(
      timeline(25, [
        { until: "2026-03-31", payroll_day: 5 },
        { until: "2026-05-31", payroll_day: 10 },
      ]),
    );
    expect(changingPayday(s, 25, "2026-01-01")).toEqual(timeline(25, [{ until: "2025-12-31", payroll_day: 5 }]));
  });

  test("removing a change gives its windows the earlier payday", () => {
    expect(removingPaydayChange(calendarTimeline, "2026-08-31")).toEqual(timeline(10, [{ until: "2026-03-31", payroll_day: 5 }]));
    expect(removingPaydayChange(calendarTimeline, "2026-03-31")).toEqual(timeline(20, [{ until: "2026-08-31", payroll_day: 5 }]));
    expect(removingPaydayChange(calendarTimeline, "2026-05-31")).toEqual(calendarTimeline);
    expect(removingPaydayChange(changingPayday(onCalendar(calendarTimeline), 25, "2027-01-01"), "2026-12-31")).toEqual(calendarTimeline);
  });

  test("fixing a payday rewrites only that stretch", () => {
    expect(correctingPayday(calendarTimeline, 12, "2026-05-31")).toEqual(
      timeline(20, [
        { until: "2026-03-31", payroll_day: 5 },
        { until: "2026-08-31", payroll_day: 12 },
      ]),
    );
    expect(correctingPayday(calendarTimeline, 1, "2025-01-31")).toEqual(
      timeline(20, [
        { until: "2026-03-31", payroll_day: 1 },
        { until: "2026-08-31", payroll_day: 10 },
      ]),
    );
    expect(correctingPayday(calendarTimeline, 25, "2027-02-28")).toEqual(timeline(25, calendarTimeline.paydayHistory));
  });

  test("fixing a payday to its neighbours joins the stretches", () => {
    expect(correctingPayday(calendarTimeline, 20, "2026-06-30")).toEqual(timeline(20, [{ until: "2026-03-31", payroll_day: 5 }]));
    const joined = correctingPayday(calendarTimeline, 5, "2026-04-30");
    expect(joined).toEqual(timeline(20, [{ until: "2026-08-31", payroll_day: 5 }]));
    const s = onCalendar(joined);
    expect(payWindowForDate(s, "2026-02-10").payoutDate).toBe("2026-03-05");
    expect(payWindowForDate(s, "2026-08-10").payoutDate).toBe("2026-09-05");
    expect(payWindowForDate(s, "2026-09-10").payoutDate).toBe("2026-10-20");
    expect(correctingPayday(calendarTimeline, 10, "2026-07-31")).toEqual(calendarTimeline);
  });

  test("changes list each payday move", () => {
    expect(paydayChanges(onCalendar(calendarTimeline))).toEqual([
      { lastWindowEnd: "2026-03-31", firstWindowStart: "2026-04-01", oldDay: 5, newDay: 10 },
      { lastWindowEnd: "2026-08-31", firstWindowStart: "2026-09-01", oldDay: 10, newDay: 20 },
    ]);
    expect(paydayChanges(schedule(CALENDAR_MONTH_PERIOD, 20))).toEqual([]);
  });

  test("a payday written equal to the last entry is not a change", () => {
    const t = timeline(15, [
      { until: "2026-08-31", payroll_day: 10 },
      { until: "2026-10-31", payroll_day: 15 },
    ]);
    const changes = paydayChanges(onCalendar(t));
    expect(changes).toEqual([{ lastWindowEnd: "2026-08-31", firstWindowStart: "2026-09-01", oldDay: 10, newDay: 15 }]);
    expect(removingPaydayChange(t, changes[0]!.lastWindowEnd)).toEqual(timeline(10, []));
  });

  test("changes recorded in calendar months start with the current period's windows", () => {
    const s = schedule(sixteenth, calendarTimeline.payrollDay, calendarTimeline.paydayHistory);
    const changes = paydayChanges(s);
    expect(changes.map((c) => c.firstWindowStart)).toEqual(["2026-03-16", "2026-08-16"]);
    expect(changes.map((c) => c.lastWindowEnd)).toEqual(["2026-03-31", "2026-08-31"]);
    expect(paydayChangeLastDay(s, changes[0]!)).toBe("2026-08-15");
    expect(removingPaydayChange(calendarTimeline, changes[0]!.lastWindowEnd)).toEqual(timeline(20, [{ until: "2026-08-31", payroll_day: 5 }]));
  });

  test("previous window is the one before", () => {
    const biweekly = schedule({ type: "biweekly", anchorEnd: "2026-09-13", payoutDelayDays: 5 }, 1);
    expect(previousWindow(biweekly, payWindowForDate(biweekly, "2026-09-20")).payoutDate).toBe("2026-09-18");
    const monthly = schedule(sixteenth, 25);
    expect(previousWindow(monthly, payWindowForDate(monthly, "2027-01-10")).payoutDate).toBe("2026-12-25");
  });
});

describe("tax change start", () => {
  test("starts today after a plain payout", () => {
    const s = schedule(CALENDAR_MONTH_PERIOD, 20);
    const start = taxChangeStart(s, "2026-11-25");
    expect(start).toBe("2026-11-25");
    expect(firstWindowPaidOnOrAfter(s, start).payoutDate).toBe("2026-12-20");
  });

  test("skips a payout paid early before a weekend payday", () => {
    const s = schedule(CALENDAR_MONTH_PERIOD, 15);
    const start = taxChangeStart(s, "2026-11-14");
    expect(start).toBe("2026-11-16");
    expect(firstWindowPaidOnOrAfter(s, start).payoutDate).toBe("2026-12-15");
  });

  test("skips the current period when it is paid early", () => {
    const s = schedule(CALENDAR_MONTH_PERIOD, 1);
    const start = taxChangeStart(s, "2026-10-31");
    expect(start).toBe("2026-11-02");
    expect(firstWindowPaidOnOrAfter(s, start).payoutDate).toBe("2026-12-01");
  });
});

describe("payday change draft", () => {
  const calendar = always(CALENDAR_MONTH_PERIOD);

  test("starts with the first period not yet paid", () => {
    const onPayday = createPaydayDraft(timeline(15, []), calendar, "2026-12-15");
    expect(onPayday.windowStart).toBe("2026-11-01");
    expect(onPayday.newDay).toBe(15);
    expect(paydayHasChanges(onPayday)).toBe(false);
    expect(createPaydayDraft(timeline(15, []), calendar, "2026-12-16").windowStart).toBe("2026-12-01");
  });

  test("skips a period paid early before a weekend payday", () => {
    expect(createPaydayDraft(timeline(15, []), calendar, "2026-11-14").windowStart).toBe("2026-11-01");
  });

  test("a change to the same day keeps later changes; a fix rewrites the stretch", () => {
    let draft = { ...createPaydayDraft(calendarTimeline, calendar, "2026-05-10"), windowStart: "2026-05-01" };
    expect(draft.newDay).toBe(10);
    expect(paydayHasChanges(draft)).toBe(false);
    draft = { ...draft, newDay: 12 };
    expect(replacedChanges(draft).map((c) => c.lastWindowEnd)).toEqual(["2026-08-31"]);
    expect(paydayResult(draft)).toEqual(
      timeline(12, [
        { until: "2026-03-31", payroll_day: 5 },
        { until: "2026-04-30", payroll_day: 10 },
      ]),
    );
    draft = { ...draft, mode: "fix" };
    expect(replacedChanges(draft)).toEqual([]);
    expect(fixedStretch(draft)).toEqual({ from: "2026-04-01", through: "2026-08-31" });
    expect(paydayResult(draft)).toEqual(
      timeline(20, [
        { until: "2026-03-31", payroll_day: 5 },
        { until: "2026-08-31", payroll_day: 12 },
      ]),
    );
  });

  test("previews a month with two payouts or none", () => {
    const earlier = { ...createPaydayDraft(timeline(25, []), always(sixteenth), "2026-09-20"), windowStart: "2026-10-16", newDay: 10 };
    const gaps = paydayPayoutGaps(earlier);
    expect(gaps.map((g) => g.kind)).toEqual(["noPayout"]);
    expect(gaps.map((g) => g.month)).toEqual(["2026-11-01"]);
    expect(gaps[0]!.lastBefore.payoutDate).toBe("2026-10-25");
    expect(gaps[0]!.firstAfter.payoutDate).toBe("2026-12-10");

    const later = { ...createPaydayDraft(timeline(10, []), always(sixteenth), "2026-09-20"), windowStart: "2026-10-16", newDay: 25 };
    expect(paydayPayoutGaps(later).map((g) => g.kind)).toEqual(["twoPayouts"]);
    expect(paydayPayoutGaps(later).map((g) => g.month)).toEqual(["2026-11-01"]);

    const calendarDraft = { ...createPaydayDraft(timeline(25, []), calendar, "2026-09-20"), newDay: 10 };
    expect(paydayPayoutGaps(calendarDraft)).toEqual([]);
  });

  test("editing a saved change opens it as a fix", () => {
    const change = paydayChanges(onCalendar(calendarTimeline))[0]!;
    const draft = createPaydayDraft(calendarTimeline, calendar, "2026-12-01", change);
    expect(draft.mode).toBe("fix");
    expect(draft.windowStart).toBe("2026-04-01");
    expect(paydayResult({ ...draft, newDay: 12 })).toEqual(
      timeline(20, [
        { until: "2026-03-31", payroll_day: 5 },
        { until: "2026-08-31", payroll_day: 12 },
      ]),
    );
  });
});

describe("a payday sheet left open", () => {
  // Another device corrects the payday of January to March from the 5th to the 7th.
  const corrected = onCalendar(
    timeline(20, [
      { until: "2026-03-31", payroll_day: 7 },
      { until: "2026-08-31", payroll_day: 10 },
    ]),
  );

  test("a new payday saved afterwards keeps the correction", () => {
    const draft = { ...createPaydayDraft(calendarTimeline, always(CALENDAR_MONTH_PERIOD), "2026-11-10"), newDay: 25 };
    expect(draft.windowStart).toBe("2026-10-01");
    expect(paydayEdit(draft)(corrected)).toEqual(
      timeline(25, [
        { until: "2026-03-31", payroll_day: 7 },
        { until: "2026-08-31", payroll_day: 10 },
        { until: "2026-09-30", payroll_day: 20 },
      ]),
    );
  });

  test("a new payday the other device already set leaves its later paydays", () => {
    const draft = { ...createPaydayDraft(calendarTimeline, always(CALENDAR_MONTH_PERIOD), "2026-11-10"), newDay: 25 };
    // The other device pays October on the 25th and every month after it on the 10th.
    const rebased = timeline(10, [
      ...calendarTimeline.paydayHistory,
      { until: "2026-09-30", payroll_day: 20 },
      { until: "2026-10-31", payroll_day: 25 },
    ]);
    expect(paydayEdit(draft)(onCalendar(rebased))).toEqual(rebased);
  });

  test("a new payday still replaces the later payday it listed when the other device set the same day", () => {
    const opened = timeline(10, [
      { until: "2026-03-31", payroll_day: 5 },
      { until: "2026-08-31", payroll_day: 10 },
      { until: "2026-11-30", payroll_day: 20 },
    ]);
    const draft = { ...createPaydayDraft(opened, always(CALENDAR_MONTH_PERIOD), "2026-11-10"), newDay: 25 };
    expect(draft.windowStart).toBe("2026-10-01");
    expect(replacedChanges(draft).map((c) => c.newDay)).toEqual([10]);
    // The other device corrects September to November from the 20th to the 25th and keeps December on the 10th.
    const rebased = timeline(10, [
      { until: "2026-03-31", payroll_day: 5 },
      { until: "2026-08-31", payroll_day: 10 },
      { until: "2026-11-30", payroll_day: 25 },
    ]);
    expect(paydayEdit(draft)(onCalendar(rebased))).toEqual(
      timeline(25, [
        { until: "2026-03-31", payroll_day: 5 },
        { until: "2026-08-31", payroll_day: 10 },
      ]),
    );
  });

  test("a correction of the April to August payday saved afterwards keeps it", () => {
    const change = paydayChanges(onCalendar(calendarTimeline))[0]!;
    const draft = { ...createPaydayDraft(calendarTimeline, always(CALENDAR_MONTH_PERIOD), "2026-12-01", change), newDay: 12 };
    expect(paydayEdit(draft)(corrected)).toEqual(
      timeline(20, [
        { until: "2026-03-31", payroll_day: 7 },
        { until: "2026-08-31", payroll_day: 12 },
      ]),
    );
  });
});

describe("a pay period editor left open", () => {
  const twentieth: StoredPayPeriod = { type: "monthly", startDay: 20, payoutMonthOffset: 1 };
  const draft = { ...createPayoutDraft(onCalendar(calendarTimeline), "2026-11-10", { payday: false, payPeriod: true }), period: twentieth };
  const change = payoutPeriodResult(draft)!;

  test("a new pay period is saved from the chosen pay period on", () => {
    expect(change.afterWindowEnding).toBe("2026-09-30");
    expect(payPeriodEdit(change, always(CALENDAR_MONTH_PERIOD))).toEqual({
      period: twentieth,
      periodHistory: [{ until: "2026-09-30", pay_period: CALENDAR_MONTH_PERIOD }],
    });
  });

  test("a new pay period the other device already set leaves its later pay periods", () => {
    // The other device starts pay periods on the 20th from October, and goes back to calendar months from 20 January.
    const rebased = {
      period: CALENDAR_MONTH_PERIOD,
      periodHistory: [
        { until: "2026-09-30", pay_period: CALENDAR_MONTH_PERIOD },
        { until: "2027-01-19", pay_period: twentieth },
      ],
    };
    expect(payPeriodEdit(change, rebased)).toBeNull();
  });
});

describe("PaydayChangeVectors.json", () => {
  type Vectors = {
    changes: { name: string; period: StoredPayPeriod; payroll_day: number; payday_history: PaydayChange[]; new_payroll_day: number; first_window_date: string; expected_payroll_day: number; expected_payday_history: PaydayChange[] }[];
    first_unpaid: { name: string; period: StoredPayPeriod; pay_period_history?: { until: string; pay_period: StoredPayPeriod }[]; payroll_day: number; payday_history: PaydayChange[]; today: string; expected_window_start: string }[];
    pay_period_changes: { name: string; period: StoredPayPeriod; pay_period_history: { until: string; pay_period: StoredPayPeriod }[]; new_period: StoredPayPeriod; after_window_ending: string | null; expected_period: StoredPayPeriod; expected_pay_period_history: { until: string; pay_period: StoredPayPeriod }[] }[];
  };
  const v = vectors as unknown as Vectors;

  for (const c of v.changes) {
    test(`payday change: ${c.name}`, () => {
      const s = schedule(c.period, c.payroll_day, c.payday_history);
      expect(changingPayday(s, c.new_payroll_day, c.first_window_date)).toEqual({ payrollDay: c.expected_payroll_day, paydayHistory: c.expected_payday_history });
    });
  }
  for (const c of v.first_unpaid) {
    test(`first unpaid window: ${c.name}`, () => {
      const s = { ...schedule(c.period, c.payroll_day, c.payday_history), periodHistory: c.pay_period_history ?? [] };
      expect(firstUnpaidWindow(s, c.today).start).toBe(c.expected_window_start);
      expect(createPaydayDraft({ payrollDay: c.payroll_day, paydayHistory: c.payday_history }, s, c.today).windowStart).toBe(c.expected_window_start);
    });
  }
  for (const c of v.pay_period_changes) {
    test(`pay period change: ${c.name}`, () => {
      const result = changingPayPeriod({ period: c.period, periodHistory: c.pay_period_history }, c.new_period, c.after_window_ending);
      expect(result).toEqual({ period: c.expected_period, periodHistory: c.expected_pay_period_history });
    });
  }
});
