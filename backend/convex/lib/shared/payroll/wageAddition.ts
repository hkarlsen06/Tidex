// An agreement entry's own hourly wage over or under its level's table rate. `wage_addition` holds
// the difference, and `hourly_wage` stays the whole wage, so the engines never read the addition.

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
