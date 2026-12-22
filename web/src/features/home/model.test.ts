import { describe, expect, test } from "bun:test";
import { computeShiftsForMonth, type PayAdjustmentRow, type PayJobRow, payoutCardVariantsByCurrency, type PayrollInput } from "@payroll";
import { homePay, laterMonths, payoutContext } from "./model";

const OSLO = "Europe/Oslo";

describe("a payout with pay in one currency and a correction in another", () => {
  // The shop paid 1000 kr for October on 20 November, with a -$1000 correction.
  const jobs: PayJobRow[] = [{ id: "shop", name: "Shop", currency: "kr", is_default: true, sort_order: 0, payroll_day: 20 }];
  const input: PayrollInput = {
    settings: { payroll_day: 20, currency: "kr" },
    jobs,
    snapshots: [{ id: "pay", job_id: "shop", hourly_wage: 125, supplements: { rules: [] }, tax_enabled: false, tax_percentage: 0, break_enabled: false }],
    shifts: [{ id: "a", job_id: "shop", shift_date: "2026-10-12", start_time: "08:00", end_time: "16:00" }],
    recurring: [],
  };
  const correction: PayAdjustmentRow = {
    id: "fix",
    job_id: "shop",
    amount: -1000,
    currency: "$",
    category: "correction",
    tax_treatment: "net_manual",
    payout_date: "2026-11-20",
  };
  const now = new Date("2026-11-20T10:00:00Z");
  const [payout] = payoutCardVariantsByCurrency({
    shifts: [9, 10, 11, 12].flatMap((month) => computeShiftsForMonth(input, 2026, month, OSLO)),
    adjustments: [correction],
    snapshots: input.snapshots,
    settings: input.settings,
    jobs,
    displayYM: { year: 2026, month: 11 },
    now,
    timeZone: OSLO,
  });

  test("is the payout on payday and can be marked received", () => {
    expect(payout?.payoutDate).toBe("2026-11-20");
    const context = payoutContext({
      payout: { ...payout!, usesDefaultTitle: true },
      displayYM: { year: 2026, month: 11 },
      jobs,
      settings: input.settings,
      markedReceived: false,
      now: now.getTime(),
      timeZone: OSLO,
    });
    expect(context.showsReceivedToggle).toBe(true);
  });
});

describe("overlapping shifts in two jobs", () => {
  // The bar pays 1000 kr and the shop 1600 kr for hours that overlap on 12 October, so the bar's shift counts.
  const jobs: PayJobRow[] = [
    { id: "bar", name: "Bar", currency: "kr", is_default: true, sort_order: 0, payroll_day: 20 },
    { id: "shop", name: "Shop", currency: "kr", is_default: false, sort_order: 1, payroll_day: 20 },
  ];
  const wage = (jobId: string, hourly: number) => ({
    id: `pay-${jobId}`,
    job_id: jobId,
    hourly_wage: hourly,
    supplements: { rules: [] },
    tax_enabled: false,
    tax_percentage: 0,
    break_enabled: false,
  });
  const input: PayrollInput = {
    settings: { payroll_day: 20, currency: "kr" },
    jobs,
    snapshots: [wage("bar", 125), wage("shop", 200)],
    shifts: [
      { id: "bar", job_id: "bar", shift_date: "2026-10-12", start_time: "08:00", end_time: "16:00" },
      { id: "shop", job_id: "shop", shift_date: "2026-10-12", start_time: "12:00", end_time: "20:00" },
      { id: "alone", job_id: "shop", shift_date: "2026-10-14", start_time: "12:00", end_time: "20:00" },
    ],
    recurring: [],
  };
  const priced = (month: number) => computeShiftsForMonth(input, 2026, month, OSLO);
  const home = (month: number, jobRows = jobs) =>
    homePay({
      settings: input.settings,
      jobs: jobRows,
      snapshots: input.snapshots,
      adjustments: [],
      months: { earlier: priced(month - 2), previous: priced(month - 1), current: priced(month), later: [priced(month + 1)] },
      displayYM: { year: 2026, month },
      now: Date.parse("2026-11-10T10:00:00Z"),
      timeZone: OSLO,
    });

  test("the payout pays what the month total says", () => {
    expect(home(10).total).toMatchObject({ gross: 2600, shiftCount: 2 });
    const { payout, payoutShifts } = home(11);
    expect(payout).toMatchObject({ payoutDate: "2026-11-20", gross: 2600 });
    expect(payoutShifts.map((s) => s.shift.id)).toEqual(["bar", "alone"]);
  });

  test("a left-out shift in another currency adds no pay to that currency", () => {
    const { aggregate } = home(10, [jobs[0]!, { ...jobs[1]!, currency: "$" }]).total;
    const counts = Object.fromEntries([aggregate.primary, ...aggregate.secondary].map((c) => [c.currency, c.shiftCount]));
    expect(counts).toEqual({ kr: 1, $: 1 });
  });
});

// PayPeriodTests.testDashboardSkipsAPaydayWithNothingToPay runs the first case on iOS.
describe("the next payout when the first payday has no pay", () => {
  const jobs: PayJobRow[] = [
    { id: "old", name: "Old", currency: "kr", is_default: true, sort_order: 0, payroll_day: 15 },
    { id: "new", name: "New", currency: "kr", is_default: false, sort_order: 1, payroll_day: 25 },
  ];
  const home = (shifts: PayrollInput["shifts"], jobRows = jobs) => {
    const input: PayrollInput = {
      settings: { payroll_day: 15, currency: "kr" },
      jobs: jobRows,
      snapshots: jobRows.map(({ id }) => ({ id: `pay-${id}`, job_id: id, hourly_wage: 200, supplements: { rules: [] }, tax_enabled: false, tax_percentage: 0, break_enabled: false })),
      shifts,
      recurring: [],
    };
    const now = Date.parse("2026-12-22T10:00:00Z");
    const priced = (year: number, month: number) => computeShiftsForMonth(input, year, month, OSLO);
    const { payout } = homePay({
      settings: input.settings,
      jobs: jobRows,
      snapshots: input.snapshots,
      adjustments: [],
      months: { earlier: priced(2026, 10), previous: priced(2026, 11), current: priced(2026, 12), later: laterMonths({ year: 2026, month: 12 }, true).map(({ year, month }) => priced(year, month)) },
      displayYM: { year: 2026, month: 12 },
      now,
      timeZone: OSLO,
    });
    const context = payoutContext({ payout, displayYM: { year: 2026, month: 12 }, jobs: jobRows, settings: input.settings, markedReceived: false, now, timeZone: OSLO });
    return { payout, context };
  };
  const day = (job_id: string, shift_date: string) => ({ id: shift_date, job_id, shift_date, start_time: "09:00", end_time: "17:00" });

  test("is the next payday with money in it, with its own progress", () => {
    const { payout, context } = home([day("old", "2026-12-21")]);
    expect(payout).toMatchObject({ jobName: "Old", payoutDate: "2027-01-15", gross: 1600 });
    expect(context.label).toBe("nextPayout");
    // One week of the month from 15 December has passed, not three weeks of December.
    expect(context.progress).toBeCloseTo((7.46 / 31) * 100, 0);
  });

  test("can be two months ahead", () => {
    const { payout } = home([day("new", "2027-01-12")], [jobs[1]!]);
    expect(payout).toMatchObject({ payoutDate: "2027-02-25", gross: 1600 });
  });

  // Paid on the 25th for the 16th to the 15th, so a payout spans two months.
  const midMonth: PayJobRow = { ...jobs[1]!, pay_period: { type: "monthly", startDay: 16, payoutMonthOffset: 0 } };

  test("pays all of its shifts two and three months ahead", () => {
    expect(home([day("new", "2027-01-20"), day("new", "2027-02-10")], [midMonth]).payout).toMatchObject({ payoutDate: "2027-02-25", gross: 3200 });
    // 25 March 2027 is Maundy Thursday, so that payday moves to the day before.
    expect(home([day("new", "2027-02-20"), day("new", "2027-03-10")], [midMonth]).payout).toMatchObject({ payoutDate: "2027-03-24", gross: 3200 });
  });

  test("stays the first payday when no payout has any pay", () => {
    expect(home([]).payout).toMatchObject({ jobName: "New", gross: 0 });
    expect(home([]).payout.payoutDate.slice(0, 7)).toBe("2026-12");
  });
});
