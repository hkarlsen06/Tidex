import { payTotals } from "./calc";
import type { ShiftComputed, WagePeriod } from "./types";

// An agreement entry's own hourly wage over or under its level's table rate. `wage_addition` holds
// the difference, and `hourly_wage` stays the whole wage, so pay never reads the addition. Only
// `withWageAdditionPart` does, to show a positive addition as its own supplement line.

export const roundToCents = (value: number) => Math.round(value * 100) / 100;

/** The largest addition in size, in the job's currency per hour. */
export const WAGE_ADDITION_LIMIT = 10_000;

/** A saved addition is never 0, because an entry at the table rate leaves it out. */
export const isValidWageAddition = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value !== 0 && Math.abs(value) <= WAGE_ADDITION_LIMIT;

/** The addition to save for a whole wage over a table rate, or undefined at the table rate. */
export function wageAdditionFor(hourlyWage: number, tableRate: number): number | undefined {
  const addition = roundToCents(hourlyWage - tableRate);
  return addition === 0 ? undefined : addition;
}

/** The whole wage for a table rate and an addition. */
export const wageWithAddition = (tableRate: number, addition: number | undefined) =>
  roundToCents(tableRate + (addition ?? 0));

/** The supplement part that shows a positive wage addition apart from the table rate. */
export const WAGE_ADDITION_GROUP = "wage-addition";

/**
 * Shows a positive wage addition as its own supplement instead of inside the base rate. Runs after
 * overtime, so every rate that reads the whole wage has already used it. Gross stays the same; the
 * addition moves from `basePay` to `supplementPay`. An addition below the table rate stays in the base.
 */
export function withWageAdditionPart(computed: ShiftComputed, addition: number | null | undefined): ShiftComputed {
  if (addition == null || !(addition > 0)) return computed;
  const wagePeriods = computed.wagePeriods.map((period) => splitPeriod(period, addition));
  const basePay = payTotals(wagePeriods).basePay;
  return {
    ...computed,
    basePay,
    supplementPay: roundToCents(computed.gross - basePay),
    wagePeriods,
    originalWagePeriods: computed.originalWagePeriods.map((period) => splitPeriod(period, addition)),
  };
}

function splitPeriod(period: WagePeriod, addition: number): WagePeriod {
  if (!(period.baseRate > addition)) return period;
  const parts = period.supplements ?? (period.supplementRate > 0
    ? [{ group: "", rate: period.supplementRate, ...(period.isOvertime ? { overtime: true as const } : {}) }]
    : []);
  const premium = parts.filter((part) => part.overtime);
  const others = [...parts.filter((part) => !part.overtime), { group: WAGE_ADDITION_GROUP, rate: addition }]
    .sort((a, b) => (a.group < b.group ? -1 : a.group > b.group ? 1 : 0));
  return {
    ...period,
    baseRate: roundToCents(period.baseRate - addition),
    supplementRate: period.supplementRate + addition,
    supplements: [...premium, ...others],
  };
}
