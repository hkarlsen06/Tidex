import { describe, expect, test } from "bun:test";
import { payoutScheduleFor as mcpPayoutScheduleFor, payWindowForDate } from "../convex/lib/shared/payroll/payPeriod";
import {
  computeShiftsForMonth,
  type PayAdjustmentRow,
  type PayJobRow,
  type PayrollInput,
  type PayShiftRow,
  type PaySnapshotRow,
  payoutShiftBreakdown,
  payrollAdjustmentTotals,
  type PricedShift,
  shiftEffectiveTaxPercentage,
  shiftNetPay,
  summarizeShiftTotals,
} from "../convex/lib/shared/payroll";
import { applyCustomPauseWindowClipping } from "../convex/lib/shared/payroll/pauseWindows";
import type { OvertimeConfig } from "../convex/lib/shared/payroll/types";
import {
  buildPayEngineVectors,
  dailyOvertimeScenario,
  PAY_ENGINE_VECTORS_PATH,
  payslipScenario,
  roundingScenario,
  storedTimeFormatsScenario,
} from "./pay-engine-vectors";

test("the committed pay engine vectors are what the engine produces", async () => {
  // Rewrite them with: bun backend/scripts/pay-engine-vectors.ts
  expect(await Bun.file(PAY_ENGINE_VECTORS_PATH).json()).toEqual(buildPayEngineVectors());
});

function pricedScenario(scenario: ReturnType<typeof payslipScenario>) {
  const payroll: PayrollInput = {
    settings: scenario.user_settings,
    jobs: scenario.jobs,
    snapshots: scenario.wage_snapshots,
    shifts: scenario.user_shifts,
    recurring: scenario.recurring_shifts,
  };
  return scenario.months.flatMap((ym) => computeShiftsForMonth(payroll, ym.year, ym.month, "Europe/Oslo"));
}

describe("reconciled payslip shifts on HK-Virke retail with the employer's own night pay", () => {
  const priced = pricedScenario(payslipScenario());
  const byJob = (name: string) => {
    const jobId = payslipScenario().jobs.find((row) => row.name === name)?.id;
    return priced.filter((row) => row.shift.job_id === jobId);
  };
  const supplementsByRate = (row: PricedShift) => {
    const byRate = new Map<number, number>();
    for (const period of row.computed.wagePeriods) {
      const amount = ((period.toMin - period.fromMin) / 60) * period.supplementRate;
      if (amount > 0) byRate.set(period.supplementRate, (byRate.get(period.supplementRate) ?? 0) + amount);
    }
    return Object.fromEntries([...byRate].map(([rate, amount]) => [rate, Math.round(amount * 100) / 100]));
  };

  for (const name of ["Butikk", "Butikk 2"]) {
    test(`${name === "Butikk" ? "a break 210 minutes in" : "a manual break"} gives the payslip's supplements`, () => {
      const [friday, fridayDay, saturday, sunday] = byJob(name);
      // Friday 16:00-00:30, break 19:30-20:00.
      expect(supplementsByRate(friday)).toEqual({ 22: 55, 45: 135, 110: 55 });
      expect(friday.computed.supplementPay).toBe(245);
      // Friday 12:00-20:00, break 15:30-16:00.
      expect(fridayDay.computed.supplementPay).toBe(44);
      // Saturday 16:00-24:00, break 19:30-20:00.
      expect(saturday.computed.supplementPay).toBe(715);
      // Sunday 14:00-20:00, break 17:30-18:00.
      expect(sunday.computed.supplementPay).toBe(632.5);
      for (const row of [friday, fridayDay, saturday, sunday]) expect(row.computed.overtimeMinutes).toBe(0);
    });
  }

  test("the fixed-time break and the manual break price every shift the same", () => {
    expect(byJob("Butikk").map((row) => row.computed.gross)).toEqual(byJob("Butikk 2").map((row) => row.computed.gross));
  });
});

test("half a cent rounds up, and the payout sheet's rows add up to gross", () => {
  const rows = pricedScenario(roundingScenario()).map((row) => {
    const sheet = payoutShiftBreakdown([row]);
    return [row.shift.start_time, row.computed.gross, sheet.basePay, sheet.supplementPay, sheet.postDeductions].map((value) =>
      typeof value === "number" ? Math.round(value * 100) / 100 : value,
    );
  });
  expect(rows).toEqual([
    // 8.25 paid hours at 213.55, and 15 minutes of 22 kr cut by the proportional break.
    ["09:30", 1766.98, 1706.6, 167.46, 107.08],
    // 1600 base, 2.5 h of 22 kr and 3.5 h of 100 kr overtime, less a break of 100 + 11 kr.
    ["16:00", 1894, 1600, 405, 111],
    // 17.25 h at 219.26 is 3782.235.
    ["06:15", 3782.24, 3891.87, 0, 109.63],
  ]);
});

test("a stored time is its hour and two minute digits, whatever follows them", () => {
  const rows = pricedScenario(storedTimeFormatsScenario()).map((row) => [
    `${row.shift.shift_date} ${row.shift.start_time}-${row.shift.end_time}`,
    row.computed.paidHours,
    row.computed.gross,
    row.computed.overtimeMinutes,
  ]);
  expect(rows).toEqual([
    // Seconds, an offset and one hour digit: 8 hours at 200 each.
    ["2026-09-07 08:00:00-16:00:00", 8, 1600, 0],
    ["2026-09-08 08:00:00+02-16:00:00+02", 8, 1600, 0],
    ["2026-09-09 9:00-17:00:00-05", 8, 1600, 0],
    // 2 h at 200, 4 h at 250 with the 18:00:00-6:00 supplement, then 2 h of 50% overtime at 300
    // once the week has 30 hours. The overtime rules run 0:00 to 24:00:00.
    ["2026-09-10 16:00-24:00:00", 8, 2000, 120],
    // One minute digit is no time. Shifts on one date come in the order of their start text.
    ["2026-09-10 7:5-15:00", 0, 0, 0],
    // The 9:00-9:30 and 12:00:00-12:30:00+02 pauses come off, and the 7:5 one does not exist.
    ["2026-09-14 08:00-16:00", 7, 1400, 0],
    // A pause from 8:5 does not exist either.
    ["2026-09-15 08:00-16:00", 8, 1600, 0],
    ["2026-09-16 16:00-24:30", 0, 0, 0],
    // The recurring shift is stored as 9:00:00-13:00:00+02. 17 September has a pause from 10:00:00
    // to 10:30, and 24 September has 25 kr an hour from 9:00 to 13:00:00.
    ["2026-09-17 9:00-13:00", 3.5, 700, 0],
    ["2026-09-24 9:00-13:00", 4, 900, 0],
  ]);
});

test("overtime after 9 hours in a day never counts a minute toward the week too", () => {
  const priced = pricedScenario(dailyOvertimeScenario());
  const minutes = Object.fromEntries(
    priced.map((row) => [`${row.shift.shift_date} ${row.shift.start_time}`, row.computed.overtimeMinutes]),
  );
  expect(minutes).toEqual({
    // 10 hours: the last one.
    "2026-11-09 08:00": 60,
    // Another job's hours that day count only for that job.
    "2026-11-09 19:00": 0,
    // Two shifts, 11 hours in all: the last two.
    "2026-11-10 06:00": 0,
    "2026-11-10 14:00": 120,
    // Six hours on Wednesday and four on Thursday.
    "2026-11-11 18:00": 0,
    // Thursday reaches 9 hours at 13:00.
    "2026-11-12 08:00": 180,
    // The week reaches 37.5 ordinary hours at 13:00, after 4.5 of Friday's 9.5.
    "2026-11-13 08:00": 300,
    // 10 paid hours after a proportional break: the last one.
    "2026-11-18 11:40": 60,
    // Two jobs whose daily rule counts from 25 November, 10 hours a shift. Before that day the
    // shifts stay ordinary, from it the tenth hour is overtime: recurring Tuesdays, without the
    // skipped 24 November and ending 8 December, and a mix of shifts and recurring Fridays.
    "2026-11-17 08:00": 0,
    "2026-12-01 08:00": 60,
    "2026-12-08 08:00": 60,
    "2026-11-20 08:00": 0,
    "2026-11-23 08:00": 0,
    "2026-11-25 08:00": 60,
    "2026-11-27 08:00": 60,
  });
  const shop = priced.filter((row) => row.shift.job_id === dailyOvertimeScenario().jobs[0]?.id);
  const worked = shop.reduce((sum, row) => sum + row.computed.paidHours, 0);
  const overtime = shop.reduce((sum, row) => sum + row.computed.overtimeMinutes, 0) / 60;
  expect(worked - overtime).toBe(37.5);
});

const OSLO = "Europe/Oslo";

const job = (id: string, fields: Partial<PayJobRow> = {}): PayJobRow => ({
  id,
  name: id,
  currency: "kr",
  is_default: false,
  sort_order: 0,
  ...fields,
});

const snapshot = (id: string, jobId: string | null, fields: Partial<PaySnapshotRow> = {}): PaySnapshotRow => ({
  id,
  job_id: jobId,
  hourly_wage: 200,
  supplements: { rules: [] },
  tax_enabled: false,
  break_enabled: false,
  ...fields,
});

const shift = (id: string, jobId: string | null, date: string, start: string, end: string): PayShiftRow => ({
  id,
  job_id: jobId,
  shift_date: date,
  start_time: start,
  end_time: end,
});

const input = (fields: Partial<PayrollInput>): PayrollInput => ({
  settings: { payroll_day: 20 },
  jobs: [job("work", { is_default: true })],
  snapshots: [],
  shifts: [],
  recurring: [],
  ...fields,
});

function priced(payroll: PayrollInput, year: number, month: number, timeZone = OSLO): Map<string, PricedShift> {
  return new Map(computeShiftsForMonth(payroll, year, month, timeZone).map((row) => [row.shift.id, row]));
}

describe("tax", () => {
  test("a rate above 100% takes the whole shift and never more", () => {
    const shifts = priced(
      input({
        snapshots: [snapshot("pay", "work", { tax_enabled: true, tax_percentage: 150 })],
        shifts: [shift("a", "work", "2026-11-10", "08:00", "16:00")],
      }),
      2026,
      11,
    );
    const a = shifts.get("a")!;
    expect(a.computed.gross).toBe(1600);
    expect(shiftNetPay(a)).toBe(0);
  });

  test("the rate comes from the pay saved for the payday, and a raise counts from its date", () => {
    const shifts = priced(
      input({
        snapshots: [
          snapshot("old", "work", { tax_enabled: true, tax_percentage: 30 }),
          snapshot("raise", "work", { from_date: "2026-12-10", hourly_wage: 250, tax_enabled: true, tax_percentage: 40 }),
        ],
        shifts: [
          shift("before", "work", "2026-12-09", "08:00", "16:00"),
          shift("after", "work", "2026-12-10", "08:00", "16:00"),
        ],
      }),
      2026,
      12,
    );
    expect(shifts.get("before")!.computed.gross).toBe(1600);
    expect(shifts.get("after")!.computed.gross).toBe(2000);
    expect(shiftNetPay(shifts.get("before")!)).toBeCloseTo(960, 6);
    expect(shiftNetPay(shifts.get("after")!)).toBeCloseTo(1200, 6);
  });

  test("half tax follows the job's half-tax month, not the shift's month", () => {
    const payroll = input({
      jobs: [job("work", { is_default: true, half_tax_month: 12 })],
      snapshots: [snapshot("pay", "work", { tax_enabled: true, tax_percentage: 30 })],
      shifts: [
        shift("paid-in-december", "work", "2026-11-10", "08:00", "16:00"),
        shift("paid-in-january", "work", "2026-12-10", "08:00", "16:00"),
      ],
    });
    expect(shiftEffectiveTaxPercentage(priced(payroll, 2026, 11).get("paid-in-december")!)).toBe(15);
    expect(shiftEffectiveTaxPercentage(priced(payroll, 2026, 12).get("paid-in-january")!)).toBe(30);
  });
});

describe("pay without a saved rate", () => {
  test("a user who never saved pay gets the built-in rate and evening supplement", () => {
    const shifts = priced(input({ shifts: [shift("evening", "work", "2026-11-10", "17:00", "21:00")] }), 2026, 11);
    expect(shifts.get("evening")!.computed.gross).toBeCloseTo(4 * 184.54 + 3 * 22, 6);
  });

  test("a job without its own pay is paid like the default job", () => {
    const shifts = priced(
      input({
        jobs: [job("main", { is_default: true }), job("side", { sort_order: 1 })],
        snapshots: [snapshot("main-pay", "main", { hourly_wage: 300 })],
        shifts: [shift("a", "side", "2026-11-10", "08:00", "16:00")],
      }),
      2026,
      11,
    );
    expect(shifts.get("a")!.computed.gross).toBe(2400);
  });
});

describe("rounding", () => {
  // Test case 3 in docs/PAYROLL_ENGINE_SPEC.md. The break takes 7.5 minutes of the two evening
  // hours and 22.5 of the six after midnight. Base is 7.5 hours at 185, and the supplement 1.875
  // hours at 45. Rounding the two periods' base pay apart gave 346.88 + 1040.63, one øre too much.
  test("a shift's base pay and supplement pay are each rounded once, not per period", () => {
    const shifts = priced(
      input({
        snapshots: [
          snapshot("pay", "work", {
            hourly_wage: 185,
            supplements: { rules: [{ days: [1, 2, 3, 4, 5], from: "21:00", to: "24:00", rate: 45 }] },
            break_enabled: true,
            break_method: "proportional",
            break_threshold_hours: 5.5,
            break_deduction_minutes: 30,
          }),
        ],
        shifts: [shift("night", "work", "2025-01-15", "22:00", "06:00")],
      }),
      2025,
      1,
    );
    const { basePay, supplementPay, gross } = shifts.get("night")!.computed;
    expect([basePay, supplementPay, gross]).toEqual([1387.5, 84.38, 1471.88]);
  });
});

describe("clock and calendar", () => {
  const overtime: OvertimeConfig = {
    enabled: true,
    weeklyThresholdHours: 9,
    rules: [
      { days: [1, 2, 3, 4, 5, 6, 7], appliesOnHolidays: false, from: "00:00", to: "24:00", percent: 50 },
      { days: [1, 2, 3, 4, 5, 6, 7], appliesOnHolidays: true, from: "00:00", to: "24:00", percent: 50 },
    ],
  };

  test("the overtime week starts again at midnight on Monday", () => {
    const shifts = priced(
      input({
        snapshots: [snapshot("pay", "work", { hourly_wage: 100, overtime })],
        shifts: [
          shift("saturday", "work", "2027-01-09", "12:00", "20:00"),
          shift("sunday-night", "work", "2027-01-10", "22:00", "02:00"),
          shift("monday", "work", "2027-01-11", "08:00", "16:00"),
        ],
      }),
      2027,
      1,
    );
    expect(shifts.get("sunday-night")!.computed.overtimeMinutes).toBe(60);
    expect(shifts.get("monday")!.computed.overtimeMinutes).toBe(60);
  });

  test("overtime is paid on the day the engine's time scale starts, 2001-01-01 UTC", () => {
    const shifts = priced(
      input({
        snapshots: [snapshot("pay", "work", { hourly_wage: 100, overtime })],
        shifts: [shift("epoch", "work", "2001-01-01", "08:00", "18:00")],
      }),
      2001,
      1,
      "UTC",
    );
    expect(shifts.get("epoch")!.computed.overtimeMinutes).toBe(60);
    expect(shifts.get("epoch")!.computed.gross).toBe(1050);
  });

  test("a night shift over the spring-forward change is paid for its clock hours, as in the app", () => {
    const shifts = priced(
      input({ shifts: [shift("night", "work", "2026-03-29", "00:00", "06:00")], snapshots: [snapshot("pay", "work")] }),
      2026,
      3,
    );
    expect(shifts.get("night")!.computed.paidHours).toBe(6);
  });

  // Overtime follows the shift's own date and clock times. On the Sundays the clocks change,
  // 18:00-02:00 is six hours of Sunday and two of Monday, as on any other Sunday. After the weekly
  // limit of 4 hours, 22:00-24:00 is overtime at 100%, and the new week starts at 00:00.
  // Sunday 18:00-02:00 is six hours of Sunday's week and two of Monday's, so Monday 08:00-12:00
  // reaches the 4-hour limit at 10:00.
  test("the Sundays the clocks change count like any other Sunday", () => {
    const sundayNight = (sunday: string, monday: string) =>
      priced(
        input({
          snapshots: [
            snapshot("pay", "work", {
              hourly_wage: 200,
              overtime: {
                ...overtime,
                weeklyThresholdHours: 4,
                rules: overtime.rules.map((rule) => ({ ...rule, percent: 100 })),
              },
            }),
          ],
          shifts: [shift("night", "work", sunday, "18:00", "02:00"), shift("morning", "work", monday, "08:00", "12:00")],
        }),
        Number(sunday.slice(0, 4)),
        Number(sunday.slice(5, 7)),
      );
    for (const [sunday, monday] of [["2026-03-29", "2026-03-30"], ["2026-10-25", "2026-10-26"], ["2026-06-07", "2026-06-08"]] as const) {
      const shifts = sundayNight(sunday, monday);
      const overtimeOf = (id: string) =>
        shifts.get(id)!.computed.wagePeriods.filter((period) => period.isOvertime).map((period) => [period.fromMin, period.toMin]);
      expect([sunday, overtimeOf("night"), shifts.get("night")!.computed.gross]).toEqual([sunday, [[22 * 60, 24 * 60]], 2000]);
      expect([monday, overtimeOf("morning"), shifts.get("morning")!.computed.gross]).toEqual([monday, [[10 * 60, 12 * 60]], 1200]);
    }
  });

  // Cairo's clocks skipped midnight on Friday 24 April 2026. The night shift is still 1.5 hours of
  // Friday and 6.5 of Saturday, so Saturday reaches 9 hours 150 minutes into the second shift. The
  // zone is passed as callers pass it, and changes nothing.
  test("a clock change in the user's zone moves no day", () => {
    const shifts = priced(
      input({
        snapshots: [
          snapshot("pay", "work", {
            hourly_wage: 250,
            overtime: { ...overtime, weeklyThresholdHours: 40, dailyThresholdHours: 9 },
          }),
        ],
        shifts: [
          shift("friday-night", "work", "2026-04-24", "22:30", "06:30"),
          shift("saturday", "work", "2026-04-25", "08:17", "17:20"),
        ],
      }),
      2026,
      4,
      "Africa/Cairo",
    );
    expect(shifts.get("friday-night")!.computed.overtimeMinutes).toBe(0);
    expect(shifts.get("saturday")!.computed.overtimeMinutes).toBe(393);
    expect(shifts.get("saturday")!.computed.gross).toBe(3081.25);
  });

  test("a shift is earned once it has ended in the user's zone", () => {
    const payroll = input({
      snapshots: [snapshot("pay", "work")],
      shifts: [shift("today", "work", "2026-12-15", "08:00", "16:00")],
    });
    const now = new Date("2026-12-15T15:30:00Z");
    const totals = (timeZone: string) =>
      summarizeShiftTotals([...priced(payroll, 2026, 12, timeZone).values()], {
        halfTaxMonth: null,
        earningsMonth: 12,
        now,
        timeZone,
      });
    expect(totals(OSLO).completedGross).toBe(1600);
    expect(totals("America/New_York").completedGross).toBe(0);
  });
});

describe("a break at a fixed time after the shift starts", () => {
  const evening = { rules: [{ days: [1, 2, 3, 4, 5], from: "18:00", to: "21:00", rate: 22 }, { days: [1, 2, 3, 4, 5], from: "21:00", to: "24:00", rate: 45 }] };
  const fixed = (offset: number | null, fields: Partial<PaySnapshotRow> = {}) =>
    snapshot("pay", "work", {
      supplements: evening,
      break_enabled: true,
      break_method: "fixed_offset",
      break_offset_minutes: offset,
      break_threshold_hours: 5.5,
      break_deduction_minutes: 30,
      ...fields,
    });
  const one = (pay: PaySnapshotRow, date: string, start: string, end: string) =>
    priced(input({ snapshots: [pay], shifts: [shift("s", "work", date, start, end)] }), Number(date.slice(0, 4)), Number(date.slice(5, 7))).get("s")!;

  test("removes the pay of the minutes it covers, supplements included", () => {
    // Monday 15:00-23:00. At 120 minutes the break is 17:00-17:30, before the evening supplement.
    const beforeEvening = one(fixed(120), "2026-12-07", "15:00", "23:00");
    expect(beforeEvening.computed.breakAudit.appliedPauseWindows).toEqual([{ start: "17:00", end: "17:30" }]);
    expect(beforeEvening.computed.gross).toBeCloseTo(7.5 * 200 + 3 * 22 + 2 * 45, 6);
    // At 210 minutes it is 18:30-19:00 and costs half an hour of the 22 kr supplement.
    const inEvening = one(fixed(210), "2026-12-07", "15:00", "23:00");
    expect(inEvening.computed.gross).toBeCloseTo(7.5 * 200 + 2.5 * 22 + 2 * 45, 6);
    expect(payoutShiftBreakdown([inEvening]).postDeductions).toBeCloseTo(0.5 * 200 + 0.5 * 22, 6);
    // Every method deducts the same time.
    for (const method of ["proportional", "base_only", "end_of_shift"]) {
      expect(one(fixed(null, { break_method: method }), "2026-12-07", "15:00", "23:00").computed.paidHours).toBe(7.5);
    }
    expect(inEvening.computed.paidHours).toBe(7.5);
  });

  test("ends with the shift when the shift is too short for the offset, or the offset is missing", () => {
    const short = one(fixed(210, { break_threshold_hours: 3 }), "2026-12-07", "16:00", "19:30");
    expect(short.computed.breakAudit.appliedPauseWindows).toEqual([{ start: "19:00", end: "19:30" }]);
    expect(short.computed.paidHours).toBe(3);
    for (const offset of [null, Number.NaN, 10_000]) {
      expect(one(fixed(offset), "2026-12-07", "08:00", "16:00").computed.breakAudit.appliedPauseWindows).toEqual([{ start: "15:30", end: "16:00" }]);
    }
    expect(one(fixed(-45), "2026-12-07", "08:00", "16:00").computed.breakAudit.appliedPauseWindows).toEqual([{ start: "08:00", end: "08:30" }]);
  });

  test("keeps its clock time across midnight", () => {
    const night = one(fixed(120), "2026-12-07", "22:00", "06:00");
    expect(night.computed.breakAudit.appliedPauseWindows).toEqual([{ start: "00:00", end: "00:30" }]);
    // Monday 22:00-24:00 pays 45 kr, and Tuesday has no night supplement in these rules.
    expect(night.computed.gross).toBeCloseTo(7.5 * 200 + 2 * 45, 6);
    const toMidnight = one(fixed(210), "2026-12-07", "20:00", "04:00");
    expect(toMidnight.computed.breakAudit.appliedPauseWindows).toEqual([{ start: "23:30", end: "24:00" }]);
    expect(toMidnight.computed.gross).toBeCloseTo(7.5 * 200 + 1 * 22 + 2.5 * 45, 6);
  });

  test("a custom break from midnight starts at 00:00, and one up to midnight ends at 24:00", () => {
    const night = [{ fromMin: 22 * 60, toMin: 30 * 60, baseRate: 200, supplementRate: 0, supplements: [] }];
    const clip = (start: string, end: string) =>
      applyCustomPauseWindowClipping(night, { windows: [{ start, end }] }, "22:00", "06:00").appliedPauseWindows;
    expect(clip("00:00", "00:30")).toEqual([{ start: "00:00", end: "00:30" }]);
    expect(clip("23:30", "24:00")).toEqual([{ start: "23:30", end: "24:00" }]);
    expect(clip("23:30", "00:00")).toEqual([{ start: "23:30", end: "24:00" }]);
  });

  test("is skipped up to the threshold, and a manual break replaces it", () => {
    const atThreshold = one(fixed(120), "2026-12-07", "10:00", "15:30");
    expect(atThreshold.computed.breakAudit.deductedHours).toBe(0);
    expect(atThreshold.computed.breakAudit.appliedPauseWindows).toBeUndefined();
    const manual = priced(
      input({
        snapshots: [fixed(120)],
        shifts: [{ ...shift("s", "work", "2026-12-07", "15:00", "23:00"), custom_pause_windows: { windows: [{ start: "19:00", end: "19:15" }] } }],
      }),
      2026,
      12,
    ).get("s")!;
    expect(manual.computed.breakAudit.source).toBe("custom_pause_windows");
    expect(manual.computed.paidHours).toBe(7.75);
    expect(manual.computed.gross).toBeCloseTo(7.75 * 200 + 2.75 * 22 + 2 * 45, 6);
  });

  test("moves overtime to the minutes worked after it", () => {
    const overtime: OvertimeConfig = {
      enabled: true,
      weeklyThresholdHours: 3,
      rules: [
        { days: [1, 2, 3, 4, 5, 6, 7], appliesOnHolidays: false, from: "00:00", to: "24:00", percent: 50 },
        { days: [1, 2, 3, 4, 5, 6, 7], appliesOnHolidays: true, from: "00:00", to: "24:00", percent: 50 },
      ],
    };
    // 08:00-16:00 with the break 10:00-10:30: the threshold is reached at 11:30, not 11:00.
    const shiftWithBreak = one(fixed(120, { supplements: { rules: [] }, overtime }), "2026-12-07", "08:00", "16:00");
    expect(shiftWithBreak.computed.overtimeMinutes).toBe(270);
    expect(shiftWithBreak.computed.gross).toBeCloseTo(7.5 * 200 + 4.5 * 100, 6);
  });
});

test("of two overlapping shifts only the cheaper one counts", () => {
  const payroll = input({
    jobs: [job("work", { is_default: true }), job("other", { sort_order: 1 })],
    snapshots: [snapshot("pay", "work"), snapshot("other-pay", "other", { hourly_wage: 150 })],
    shifts: [shift("long", "work", "2026-11-10", "08:00", "16:00"), shift("cheap", "other", "2026-11-10", "12:00", "20:00")],
  });
  const totals = summarizeShiftTotals([...priced(payroll, 2026, 11).values()], {
    halfTaxMonth: null,
    earningsMonth: 11,
    now: new Date("2026-12-15T11:00:00Z"),
    timeZone: OSLO,
  });
  expect(totals.gross).toBe(1200);
});

test("only gross taxable adjustments are taxed, and deleted ones count for nothing", () => {
  const adjustment = (id: string, amount: number, fields: Partial<PayAdjustmentRow>): PayAdjustmentRow => ({
    id,
    job_id: "work",
    amount,
    currency: "kr",
    category: "bonus",
    tax_treatment: "gross_taxable",
    payout_date: "2026-11-20",
    ...fields,
  });
  const totals = payrollAdjustmentTotals(
    [
      adjustment("bonus", 1000, {}),
      adjustment("travel", 500, { tax_treatment: "net_manual" }),
      adjustment("expenses", 300, { tax_treatment: "excluded_from_tax_estimate" }),
      adjustment("removed", 400, { deleted_at: "2026-11-01T00:00:00Z" }),
    ],
    () => ({ enabled: true, percentage: 30 }),
    null,
    11,
    [job("work", { is_default: true })],
  );
  expect(totals.gross).toBe(1800);
  expect(totals.net).toBeCloseTo(1500, 6);
});

test("without a payday on the account the app pays on the 1st, while MCP tools keep the 15th", () => {
  const shifts = priced(
    input({ settings: {}, snapshots: [snapshot("pay", "work")], shifts: [shift("a", "work", "2026-11-10", "08:00", "16:00")] }),
    2026,
    11,
  );
  expect(shifts.get("a")!.calculationContext?.scheduledPayoutDate).toBe("2026-12-01");
  expect(payWindowForDate(mcpPayoutScheduleFor({}), "2026-11-10")?.payoutDate).toBe("2026-12-15");
});
