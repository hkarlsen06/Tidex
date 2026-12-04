import { describe, expect, test } from "bun:test";
import { computeShift, PRESET_SUPPLEMENT_RULES, type WageSnapshot } from "@payroll";
import { carriedShiftPay } from "./carriedPay";
import { demoPay, demoShift, suggestedDate } from "./demoPay";

const baseline = (overrides: Partial<WageSnapshot> = {}): WageSnapshot => ({
  id: "b",
  user_id: "",
  from_date: null,
  hourly_wage: 200,
  wage_level: null,
  tariff_type_id: null,
  supplements: { rules: [{ days: [6], from: "13:00", to: "24:00", percent: 30 }] },
  tax_enabled: false,
  tax_percentage: 0,
  break_enabled: true,
  break_method: "proportional",
  break_threshold_hours: 5.5,
  break_deduction_minutes: 30,
  ...overrides,
});

describe("demo shift", () => {
  test("a Saturday afternoon pays its supplement, and the lines add up to the net", () => {
    // 2026-11-14 is a Saturday.
    const shift = demoShift(new Set(["2026-11-14"]), "10:00", "18:00")!;
    const pay = demoPay(shift, "kr");
    expect(pay.lines.map((line) => line.kind)).toEqual(["hours", "supplement", "unpaidBreak", "tax"]);
    expect(pay.lines.reduce((sum, line) => sum + line.amount, 0)).toBeCloseTo(pay.net, 6);
    expect(pay.dailyNet.get("2026-11-14")).toBeCloseTo(pay.net, 6);
    expect(pay.net).toBeGreaterThan(0);
  });

  test("an end at midnight is stored as 24:00 so the shift stays on its day", () => {
    expect(demoShift(new Set(["2026-11-14"]), "16:00", "00:00")?.endTime).toBe("24:00");
    expect(demoShift(new Set(), "08:00", "16:00")).toBeNull();
    expect(demoShift(new Set(["2026-11-14"]), "08:00", null)).toBeNull();
  });

  test("the suggested day is the next Saturday this month, else tomorrow, else today", () => {
    expect(suggestedDate("2026-12-04")).toBe("2026-12-05");
    expect(suggestedDate("2026-12-29")).toBe("2026-12-30");
    expect(suggestedDate("2026-12-31")).toBe("2026-12-31");
  });
});

describe("carried shift pay", () => {
  test("totals match the engine and split into base, supplement and break", () => {
    const shift = { dates: ["2026-11-14", "2026-11-21"], startTime: "10:00", endTime: "18:00" };
    const snapshot = baseline();
    const pay = carriedShiftPay(shift, [snapshot], "kr");
    const engine = shift.dates.map((date) =>
      computeShift({ id: date, user_id: "", shift_date: date, start_time: "10:00", end_time: "18:00" }, {}, PRESET_SUPPLEMENT_RULES, snapshot),
    );
    expect(pay.gross).toBeCloseTo(engine.reduce((sum, c) => sum + c.gross, 0), 6);
    expect(pay.basePay + pay.supplementPay - pay.breakDeduction).toBeCloseTo(pay.gross, 1);
    expect(pay.breakDeduction).toBeGreaterThan(0);
    expect(pay.workedHours).toBe(16);
  });

  test("a wage without break or supplements is hours times the rate", () => {
    const pay = carriedShiftPay(
      { dates: ["2026-11-11"], startTime: "08:00", endTime: "12:00" },
      [baseline({ supplements: { rules: [] }, break_enabled: false })],
      "$",
    );
    expect(pay.gross).toBe(800);
    expect(pay.supplementPay).toBe(0);
    expect(pay.breakDeduction).toBe(0);
  });
});
