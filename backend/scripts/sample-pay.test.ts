import { describe, expect, test } from "bun:test";
import { demoShiftPay, sampleMonthlyNet, sampleShiftPay } from "../convex/lib/shared/payroll";

describe("onboarding sample pay", () => {
  test("a one-day demo shift shows the same pay in its calendar cell and its total", () => {
    // 2026-11-14 is a Saturday: 10:00-18:00 at 200 kr has five hours of Saturday supplement and a break.
    const pay = demoShiftPay({ dates: ["2026-11-14"], startTime: "10:00", endTime: "18:00" }, 200);
    expect(pay.lines.map((line) => line.kind)).toEqual(["hours", "supplement", "unpaidBreak", "tax"]);
    expect(pay.lines.reduce((sum, line) => sum + line.amount, 0)).toBeCloseTo(pay.net, 9);
    expect(pay.dailyNet.get("2026-11-14")).toBe(pay.net);
    expect(pay.lines[0]).toMatchObject({ kind: "hours", hours: 8, rate: 200, amount: 1600 });
    expect(pay.lines[1]).toMatchObject({ kind: "supplement", supplement: "saturday", percent: 30, amount: 300 });
  });

  test("several days add up and each keeps its own pay", () => {
    // A Wednesday evening pays the evening supplement, the Sunday pays the Sunday one.
    const pay = demoShiftPay({ dates: ["2026-11-11", "2026-11-15"], startTime: "14:00", endTime: "22:00" }, 25);
    const kinds = pay.lines.flatMap((line) => (line.kind === "supplement" ? [line.supplement] : []));
    expect(kinds).toEqual(["evening", "sunday"]);
    const cells = [...pay.dailyNet.values()].reduce((sum, net) => sum + net, 0);
    expect(cells).toBeCloseTo(pay.net, 9);
  });

  test("the sample paycheck and sample shift follow the Swift formulas", () => {
    expect(sampleMonthlyNet(200)).toBeCloseTo(200 * 162 * 0.8, 9);
    expect(sampleMonthlyNet(25)).toBeCloseTo(3240, 9);
    expect(sampleShiftPay(200)).toEqual({ basePay: 1600, supplementPay: 224, gross: 1824 });
    expect(sampleShiftPay(25)).toEqual({ basePay: 200, supplementPay: 28, gross: 228 });
  });
});
