import { computeShift, netAmount, type ShiftRow, type SupplementRule, type WageSnapshot } from "@payroll";
import { defaultHourlyWage } from "@/ui/currency";
import { storedEndTime } from "@/features/shifts/time";
import type { CarriedShift } from "./storage";

// PreAuthAddShiftSimulatorViewModel: what a what-if shift pays at the currency's example wage,
// through the shared payroll engine. Nothing is saved.

export const DEMO_TAX_PERCENT = 20;
export const DEMO_PAYROLL_DAY = 15;

export type DemoSupplement = "evening" | "saturday" | "sunday";

const SUPPLEMENTS: Record<DemoSupplement, { percent: number; rule: SupplementRule }> = {
  evening: { percent: 20, rule: { days: [1, 2, 3, 4, 5], from: "18:00", to: "24:00", percent: 20 } },
  saturday: { percent: 30, rule: { days: [6], from: "13:00", to: "24:00", percent: 30 } },
  sunday: { percent: 50, rule: { days: [7], from: "00:00", to: "24:00", percent: 50 } },
};
const ORDER: DemoSupplement[] = ["evening", "saturday", "sunday"];

/** The supplement that pays on a weekday, 1 for Monday through 7 for Sunday. */
const supplementOn = (weekday: number): DemoSupplement => (weekday === 6 ? "saturday" : weekday === 7 ? "sunday" : "evening");

/** The usual start and end pairs offered above the time inputs, most used first. */
export const DEMO_PRESETS = [
  { start: "08:00", end: "16:00", count: 3 },
  { start: "10:00", end: "18:00", count: 2 },
  { start: "14:00", end: "22:00", count: 1 },
] as const;

export type DemoLine =
  | { kind: "hours"; hours: number; rate: number; amount: number }
  | { kind: "supplement"; supplement: DemoSupplement; percent: number; amount: number }
  | { kind: "unpaidBreak"; minutes: number; amount: number }
  | { kind: "tax"; percent: number; amount: number };

export type DemoPay = {
  /** The lines add up to `net`. */
  lines: DemoLine[];
  net: number;
  /** Each day's pay after tax, drawn in its calendar cell. */
  dailyNet: Map<string, number>;
};

/** 1 for Monday through 7 for Sunday. */
const weekdayOf = (date: string) => ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;

const snapshot = (hourlyWage: number): WageSnapshot => ({
  id: "onboarding-baseline",
  user_id: "onboarding-demo",
  from_date: null,
  hourly_wage: hourlyWage,
  wage_level: null,
  tariff_type_id: null,
  supplements: { rules: ORDER.map((key) => SUPPLEMENTS[key].rule) },
  tax_enabled: true,
  tax_percentage: DEMO_TAX_PERCENT,
  break_enabled: true,
  break_method: "proportional",
  break_threshold_hours: 5.5,
  break_deduction_minutes: 30,
});

/** The shift the demo carries: an end of 00:00 after a later start is stored as 24:00. */
export function demoShift(dates: ReadonlySet<string>, start: string | null, end: string | null): CarriedShift | null {
  if (!start || !end || dates.size === 0) return null;
  return { dates: [...dates].sort(), startTime: start, endTime: storedEndTime(end, start) };
}

/** The first Saturday after today in this month, else tomorrow, else today. The calendar shows only this month. */
export function suggestedDate(today: string): string {
  const month = today.slice(0, 7);
  const following = [1, 2, 3, 4, 5, 6, 7]
    .map((offset) => new Date(Date.parse(`${today}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10))
    .filter((date) => date.startsWith(month));
  return following.find((date) => weekdayOf(date) === 6) ?? following[0] ?? today;
}

export function demoPay(shift: CarriedShift, currency: string): DemoPay {
  const rate = defaultHourlyWage(currency);
  const wage = snapshot(rate);
  const taxSettings = { enabled: true, percentage: DEMO_TAX_PERCENT };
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
    dailyNet.set(date, netAmount(taxSettings, computed.gross));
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
  const tax = (gross * DEMO_TAX_PERCENT) / 100;
  const lines: DemoLine[] = [{ kind: "hours", hours, rate, amount: base }];
  for (const supplement of ORDER) {
    const amount = supplements.get(supplement);
    if (amount !== undefined) lines.push({ kind: "supplement", supplement, percent: SUPPLEMENTS[supplement].percent, amount });
  }
  if (breakHours > 0) lines.push({ kind: "unpaidBreak", minutes: Math.round(breakHours * 60), amount: gross - preBreakGross });
  lines.push({ kind: "tax", percent: DEMO_TAX_PERCENT, amount: -tax });
  return { lines, net: gross - tax, dailyNet };
}
