import { describe, expect, test } from "bun:test";
import { computeShiftsForMonth, computeShiftsInRange, type OvertimeConfig, type PaySnapshotRow, type PricedShift, type SupplementRule } from "@payroll";
import { shareCardBreakdown, shiftBreakdown } from "./breakdown";

const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];
const rules: SupplementRule[] = [
  { days: ALL_DAYS, from: "18:00", to: "21:00", rate: 22 },
  { days: ALL_DAYS, from: "21:00", to: "24:00", rate: 45 },
  { days: ALL_DAYS, from: "00:00", to: "24:00", rate: 18.5, stackingGroup: "add-on:top-up", origin: "local" },
];

const anyTime = (percent: number): OvertimeConfig["rules"] =>
  [false, true].map((appliesOnHolidays) => ({ days: ALL_DAYS, appliesOnHolidays, from: "00:00", to: "24:00", percent }));

function priced(pay: Partial<PaySnapshotRow>): PricedShift {
  const [shift] = computeShiftsForMonth(
    {
      settings: { payroll_day: 20 },
      jobs: [{ id: "work", name: "work", currency: "kr", is_default: true, sort_order: 0 }],
      snapshots: [
        { id: "pay", job_id: "work", hourly_wage: 200, supplements: { rules }, tax_enabled: false, break_enabled: false, ...pay },
      ],
      shifts: [{ id: "thu", job_id: "work", shift_date: "2026-11-12", start_time: "16:00", end_time: "24:00" }],
      recurring: [],
    },
    2026,
    11,
    "Europe/Oslo",
  );
  return shift!;
}

const rows = (segments: { fromMin: number; toMin: number; rate: number; hours: number }[]) =>
  segments.map(({ fromMin, toMin, rate, hours }) => [fromMin, toMin, rate, hours]);

describe("shift details breakdown", () => {
  test("supplements that overlap are separate rows, not their sum", () => {
    const breakdown = shiftBreakdown(priced({}));
    expect(rows(breakdown.supplement.segments)).toEqual([
      [960, 1440, 18.5, 8],
      [1080, 1260, 22, 3],
      [1260, 1440, 45, 3],
    ]);
    expect(breakdown.supplement.amount).toBe(349);
    expect(breakdown.overtime.segments).toEqual([]);
  });

  test("overtime lists its premium alone, and the supplements kept on top show with the others", () => {
    const overtime: OvertimeConfig = {
      enabled: true,
      weeklyThresholdHours: 4,
      retainSupplements: true,
      rules: anyTime(50),
    };
    const shift = priced({ overtime });
    const breakdown = shiftBreakdown(shift);
    expect(rows(breakdown.overtime.segments)).toEqual([[1200, 1440, 100, 4]]);
    expect(breakdown.overtime.amount).toBe(400);
    expect(rows(breakdown.supplement.segments)).toEqual([
      [960, 1440, 18.5, 8],
      [1080, 1260, 22, 3],
      [1260, 1440, 45, 3],
    ]);
    expect(breakdown.supplement.amount + breakdown.overtime.amount).toBeCloseTo(shift.computed.supplementPay, 6);
  });

  test("a break and overtime in one shift show what each paid minute earned", () => {
    const shift = priced({
      supplements: { rules: rules.slice(0, 2) },
      // Overtime from 20:30 replaces the supplements. The break is 18:00-18:30.
      overtime: { enabled: true, weeklyThresholdHours: 4, rules: anyTime(50) },
      break_enabled: true,
      break_method: "fixed_offset",
      break_offset_minutes: 120,
      break_threshold_hours: 5.5,
      break_deduction_minutes: 30,
    });
    const breakdown = shiftBreakdown(shift);
    expect(shift.computed.gross).toBe(1894);
    expect(breakdown.base).toBe(1600);
    expect(rows(breakdown.supplement.segments)).toEqual([[1080, 1230, 22, 2.5]]);
    expect(breakdown.supplement.amount).toBe(55);
    expect(breakdown.overtime.amount).toBe(350);
    expect(breakdown.breakDeduction?.parts.map((part) => [part.kind, part.amount])).toEqual([["base", 100], ["supplement", 11]]);
  });

  test("the rows add up to gross for any mix of rules, breaks and overtime", () => {
    // A fixed sequence, so a failure repeats (mulberry32).
    let state = 20261222;
    const random = () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
    const money = (min: number, max: number) => int(min * 100, max * 100) / 100;
    const clock = (minutes: number) =>
      `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    const wrong: unknown[] = [];
    let withBreakAndOvertime = 0;

    for (let round = 0; round < 300; round++) {
      const wage = money(150, 400);
      const snapshot: PaySnapshotRow = {
        id: "pay",
        job_id: "work",
        hourly_wage: wage,
        wage_addition: random() < 0.5 ? money(1, 40) : undefined,
        supplements: {
          rules: [
            { days: ALL_DAYS, from: "17:00", to: "21:00", rate: money(5, 60), stackingGroup: "evening" },
            { days: ALL_DAYS, from: "21:00", to: "24:00", percent: int(10, 60), stackingGroup: "evening" },
            { days: ALL_DAYS, from: "00:00", to: "06:00", rate: money(5, 120), stackingGroup: "add-on:night" },
            { days: [6, 7], from: "00:00", to: "24:00", rate: money(20, 130), stackingGroup: "weekend" },
          ],
        },
        overtime: { enabled: true, weeklyThresholdHours: int(4, 30), retainSupplements: random() < 0.5, rules: anyTime(int(30, 100)) },
        tax_enabled: false,
        break_enabled: true,
        break_method: ["proportional", "base_only", "end_of_shift", "fixed_offset"][int(0, 3)],
        break_offset_minutes: int(0, 400),
        break_threshold_hours: 5,
        break_deduction_minutes: int(10, 60),
      };
      const shifts = ["2026-12-22", "2026-12-24", "2026-12-26", "2026-12-31"].map((date) => {
        const start = int(0, 1439);
        const end = random() < 0.2 ? "24:00" : clock((start + int(60, 900)) % 1440);
        return { id: date, job_id: "work", shift_date: date, start_time: clock(start), end_time: end };
      });
      const input = {
        settings: { payroll_day: 20 },
        jobs: [{ id: "work", name: "work", currency: "kr", is_default: true, sort_order: 0 }],
        snapshots: [snapshot],
        shifts,
        recurring: [],
      };
      for (const shift of computeShiftsInRange(input, "2026-12-21", "2027-01-03", "Europe/Oslo")) {
        const { base, supplement, overtime, breakDeduction } = shiftBreakdown(shift);
        const total = base + supplement.amount + overtime.amount - (breakDeduction?.amount ?? 0);
        if (Math.abs(total - shift.computed.gross) > 0.001) wrong.push({ total, gross: shift.computed.gross, shift: shift.shift, snapshot });
        if (shift.computed.overtimeApplied && breakDeduction) withBreakAndOvertime += 1;
      }
    }
    expect(wrong).toEqual([]);
    expect(withBreakAndOvertime).toBeGreaterThan(200);
  });
});

describe("shared image", () => {
  test("after a break its base and supplement rows add up to the gross pay under them", () => {
    // 16:00-24:00 at 200 with 22 from 18:00 and 45 from 21:00, and a 30 minute break spread over the shift.
    const shift = priced({
      supplements: { rules: rules.slice(0, 2) },
      break_enabled: true,
      break_method: "proportional",
      break_threshold_hours: 5.5,
      break_deduction_minutes: 30,
    });
    const card = shareCardBreakdown(shift)!;
    expect(shiftBreakdown(shift).breakDeduction).not.toBeNull();
    expect(card.base).toBe(1500);
    expect(card.base + card.supplementTotal).toBeCloseTo(shift.computed.basePay + shift.computed.supplementPay, 6);
    expect(card.segments.reduce((sum, segment) => sum + segment.hours * segment.rate, 0)).toBeCloseTo(card.supplementTotal, 1);
    // The details sheet shows the same shift before the break, with the break as its own row.
    expect(shiftBreakdown(shift).base).toBe(1600);
  });

  test("a shift with no supplement pay has no base and supplement rows", () => {
    expect(shareCardBreakdown(priced({ supplements: { rules: [] } }))).toBeNull();
  });
});
