// A supplement that ends at midnight is saved as ending at 24:00. Pay reads an end of 00:00 the same
// way, and 00:00-00:00 as the whole day, but 00:00-24:00 says so on its face, so that is the one
// form rules are kept in. Older builds could not enter 24:00 and still send 00:00.

type Rules = { rules: unknown[] };

const isRules = (value: unknown): value is Rules =>
  typeof value === "object" && value !== null && Array.isArray((value as { rules?: unknown }).rules);

const endsAtMidnight = (rule: unknown) =>
  typeof rule === "object" && rule !== null && typeof (rule as { to?: unknown }).to === "string" &&
  (rule as { to: string }).to.startsWith("00:00");

/** The rules with a 00:00 end saved as 24:00, or undefined when none ends at 00:00. */
export function rulesWithMidnightEnds<T>(value: T): T | undefined {
  if (!isRules(value) || !value.rules.some(endsAtMidnight)) return undefined;
  return {
    ...value,
    rules: value.rules.map((rule) => (endsAtMidnight(rule) ? { ...(rule as object), to: "24:00" } : rule)),
  } as T;
}

/** The same for a recurring shift's per-date supplements, keyed by date. */
export function datedRulesWithMidnightEnds<T>(value: T): T | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  let changed = false;
  const next: Record<string, unknown> = {};
  for (const [date, rules] of Object.entries(value)) {
    const fixed = rulesWithMidnightEnds(rules);
    if (fixed !== undefined) changed = true;
    next[date] = fixed ?? rules;
  }
  return changed ? (next as T) : undefined;
}
