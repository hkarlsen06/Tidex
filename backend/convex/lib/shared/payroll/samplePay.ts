import { computeShift } from "./calc";
import { netAmount, type PayoutTaxSettings, taxAmount } from "./tax";
import type { ShiftRow, SupplementRule, WageSnapshot } from "./types";

// Example pay shown before an account has a wage, at a currency's example hourly wage. Ports of
// PreAuthAddShiftSimulatorViewModel (the pre-auth demo), ghostedAmountText (WelcomeScreen and
// AuthHeroVisual) and PurposeScreen.sampleShift.

export const DEMO_TAX_PERCENT = 20;

export type DemoSupplement = "evening" | "saturday" | "sunday";

const DEMO_SUPPLEMENTS: Record<DemoSupplement, SupplementRule & { percent: number }> = {
  evening: { days: [1, 2, 3, 4, 5], from: "18:00", to: "24:00", percent: 20 },
  saturday: { days: [6], from: "13:00", to: "24:00", percent: 30 },
  sunday: { days: [7], from: "00:00", to: "24:00", percent: 50 },
};
const DEMO_SUPPLEMENT_ORDER: DemoSupplement[] = ["evening", "saturday", "sunday"];
const DEMO_TAX: PayoutTaxSettings = { enabled: true, percentage: DEMO_TAX_PERCENT };

export type DemoLine =
  | { kind: "hours"; hours: number; rate: number; amount: number }
  | { kind: "supplement"; supplement: DemoSupplement; percent: number; amount: number }
  | { kind: "unpaidBreak"; minutes: number; amount: number }
  | { kind: "tax"; percent: number; amount: number };

export type DemoShiftPay = {
  /** The lines add up to `net`. */
  lines: DemoLine[];
  net: number;
  /** Each date's pay after tax. */
  dailyNet: Map<string, number>;
};

/** 1 for Monday through 7 for Sunday. */
const weekdayOf = (date: string) => ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;

/** The supplement that pays on a weekday, 1 for Monday through 7 for Sunday. */
const supplementOn = (weekday: number): DemoSupplement => (weekday === 6 ? "saturday" : weekday === 7 ? "sunday" : "evening");

const demoSnapshot = (hourlyWage: number): WageSnapshot => ({
  id: "onboarding-baseline",
  user_id: "onboarding-demo",
  from_date: null,
  hourly_wage: hourlyWage,
  wage_level: null,
  tariff_type_id: null,
  supplements: { rules: DEMO_SUPPLEMENT_ORDER.map((key) => DEMO_SUPPLEMENTS[key]) },
  tax_enabled: true,
  tax_percentage: DEMO_TAX_PERCENT,
  break_enabled: true,
  break_method: "proportional",
  break_threshold_hours: 5.5,
  break_deduction_minutes: 30,
});

/**
 * What the demo shift pays on each of its dates with the example supplements, break and 20 % tax,
 * split into the lines the demo lists. Net pay goes through `netAmount` for the total and for
 * each date alike, so a one-day shift shows the same figure in its calendar cell and the total.
 */
export function demoShiftPay(
  shift: { dates: readonly string[]; startTime: string; endTime: string },
  hourlyWage: number,
): DemoShiftPay {
  const wage = demoSnapshot(hourlyWage);
  let hours = 0;
  let base = 0;
  let breakHours = 0;
  let gross = 0;
  const supplements = new Map<DemoSupplement, number>();
  const dailyNet = new Map<string, number>();

  for (const date of shift.dates) {
    const row: ShiftRow = { id: `onboarding-preview-${date}`, user_id: "", shift_date: date, start_time: shift.startTime, end_time: shift.endTime };
    const computed = computeShift(row, {}, [], wage);
    hours += computed.durationHours;
    gross += computed.gross;
    breakHours += computed.breakAudit.deductedHours;
    dailyNet.set(date, netAmount(DEMO_TAX, computed.gross));
    for (const period of computed.originalWagePeriods) {
      const periodHours = (period.toMin - period.fromMin) / 60;
      if (!(periodHours > 0)) continue;
      base += periodHours * period.baseRate;
      if (!(period.supplementRate > 0)) continue;
      const day = Math.floor(period.fromMin / 1440);
      const kind = supplementOn(((weekdayOf(date) - 1 + day) % 7) + 1);
      supplements.set(kind, (supplements.get(kind) ?? 0) + periodHours * period.supplementRate);
    }
  }

  const preBreakGross = base + [...supplements.values()].reduce((sum, amount) => sum + amount, 0);
  const net = netAmount(DEMO_TAX, gross);
  const lines: DemoLine[] = [{ kind: "hours", hours, rate: hourlyWage, amount: base }];
  for (const supplement of DEMO_SUPPLEMENT_ORDER) {
    const amount = supplements.get(supplement);
    if (amount !== undefined) lines.push({ kind: "supplement", supplement, percent: DEMO_SUPPLEMENTS[supplement].percent, amount });
  }
  if (breakHours > 0) lines.push({ kind: "unpaidBreak", minutes: Math.round(breakHours * 60), amount: gross - preBreakGross });
  lines.push({ kind: "tax", percent: DEMO_TAX_PERCENT, amount: net - gross });
  return { lines, net, dailyNet };
}

/** A typical month's take-home pay: 162 hours at the hourly wage, less 20 % tax. */
export function sampleMonthlyNet(hourlyWage: number): number {
  return netAmount(DEMO_TAX, hourlyWage * 162);
}

/** The purpose screen's sample 8-hour shift: base pay and supplements at 14 % of it, rounded. */
export function sampleShiftPay(hourlyWage: number): { basePay: number; supplementPay: number; gross: number } {
  const basePay = 8 * hourlyWage;
  const supplementPay = Math.round(basePay * 0.14);
  return { basePay, supplementPay, gross: basePay + supplementPay };
}
