import { describe, expect, test } from "bun:test";
import { overtimeHourlyPay, overtimePremiumBase, payPerPaidHour } from "../convex/lib/shared/payroll";

describe("overtimeHourlyPay (OvertimeRates.hourlyPay)", () => {
  test("adds the percentage of the wage when no agreement overrides it", () => {
    expect(overtimeHourlyPay(50, 200, {})).toBe(300);
    expect(overtimeHourlyPay(100, 200, {})).toBe(400);
    expect(overtimeHourlyPay(33, 200, {})).toBeCloseTo(266, 10);
  });

  test("takes the base rate over the wage", () => {
    expect(overtimeHourlyPay(50, 200, { baseRate: 240 })).toBe(360);
  });

  test("scales the premium, not the base, by the multiplier", () => {
    expect(overtimeHourlyPay(50, 200, { premiumBaseMultiplier: 1.2 })).toBe(320);
    expect(overtimeHourlyPay(50, 200, { baseRate: 240, premiumBaseMultiplier: 0.5 })).toBe(300);
  });

  test("does not round", () => {
    expect(overtimeHourlyPay(50, 199.99, {})).toBeCloseTo(299.985, 10);
  });
});

describe("overtimePremiumBase (OvertimeRates.premiumBase)", () => {
  test("is null when the percentage is taken from the wage", () => {
    expect(overtimePremiumBase(200, {})).toBeNull();
    expect(overtimePremiumBase(200, { premiumBaseMultiplier: 1 })).toBeNull();
  });

  test("multiplies the base rate or the wage", () => {
    expect(overtimePremiumBase(200, { baseRate: 240 })).toBe(240);
    expect(overtimePremiumBase(200, { premiumBaseMultiplier: 1.2 })).toBe(240);
    expect(overtimePremiumBase(200, { baseRate: 300, premiumBaseMultiplier: 0.5 })).toBe(150);
  });
});

describe("payPerPaidHour", () => {
  test("divides pay by paid hours", () => {
    expect(payPerPaidHour(2250, 15)).toBe(150);
  });

  test("is null without pay or paid hours", () => {
    expect(payPerPaidHour(0, 10)).toBeNull();
    expect(payPerPaidHour(100, 0)).toBeNull();
    expect(payPerPaidHour(-5, 3)).toBeNull();
  });
});
