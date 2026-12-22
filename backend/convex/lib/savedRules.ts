// Compares saved pay rules. Every sync call loads this file, so it imports nothing.

export const asObject = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;

export function withoutDaily(overtime: unknown): Record<string, unknown> {
  const { dailyThresholdHours: _daily, dailyThresholdFrom: _from, followsAgreement: _follows, ...rest } = asObject(overtime) ?? {};
  return rest;
}

/** Whether two saved rule sets match, apart from the overtime keys builds before 3.5.0 drop. */
export const sameOvertimeOrRules = (a: unknown, b: unknown) => sameJSON(withoutDaily(a), withoutDaily(b));

export const sameJSON = (a: unknown, b: unknown) => canonical(a) === canonical(b);

/**
 * JSON with sorted keys and without the values each client writes differently: missing keys,
 * nulls, and iOS's `retainSupplements: false`.
 */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (key, item) => {
    if (item === null || (key === "retainSupplements" && item === false)) return undefined;
    if (typeof item === "object" && !Array.isArray(item)) {
      return Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    }
    return item;
  });
}
