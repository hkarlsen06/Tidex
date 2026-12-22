import type { OvertimeConfig, SupplementRule } from "./shared/payroll/types";
import type { CatalogueVersion } from "./tariffCatalogue";
import { type SupersededDefinition, supersededDefinitions, withVerifiedDailyLimit } from "./tariffCatalogue/history";

/**
 * Keeps the agreement rules saved pay entries copied in line with the catalogue, as
 * docs/payroll-history.md asks. Wages and anything the user chose stay as saved.
 */

type Definition = { overtime?: unknown; supplements?: unknown };

export type UpkeepAgreement = {
  current: Pick<CatalogueVersion, "overtime" | "supplements">;
  /** Earlier definitions of the current version, corrected since. */
  superseded: (Definition & Pick<SupersededDefinition, "only_with_current_supplements" | "dates_reach_own_overtime">)[];
  /** Definitions of earlier agreement periods, such as rows of the legacy `tariff_versions` table. */
  older: Definition[];
};

export type UpkeepEntry = { overtime?: unknown; supplements?: unknown };

export type OvertimeOutcome = "current" | "corrected" | "restored" | "user" | "unrecognised";
export type SupplementsOutcome = "current" | "corrected" | "earlier_period" | "unrecognised";

export type Upkeep = {
  overtime: OvertimeOutcome;
  supplements: SupplementsOutcome;
  /** The fields to write. Empty when the entry is already up to date. */
  set: { overtime?: OvertimeConfig; supplements?: { rules: SupplementRule[] } };
};

/** `legacy` holds the definitions of earlier agreement periods, such as `tariff_versions` rows. */
export function upkeepAgreement(
  current: Pick<CatalogueVersion, "tariff_type_id" | "overtime" | "supplements">,
  legacy: Definition[],
): UpkeepAgreement {
  return {
    current,
    superseded: supersededDefinitions.filter((d) => d.tariff_type_id === current.tariff_type_id),
    // Editors offer these versions with the daily limit added, so a copy may carry it.
    older: legacy.map((version) => withVerifiedDailyLimit(version, current)),
  };
}

/**
 * An earlier version as the editors should offer it: with the rules the upkeep would give an entry
 * that copied it, so an entry the upkeep corrected still matches the version for its date.
 */
export function correctedVersion<T extends Definition>(
  version: T,
  current: Parameters<typeof upkeepAgreement>[0],
): T {
  const { overtime, supplements } = upkeepEntry(version, upkeepAgreement(current, [version])).set;
  return {
    ...version,
    ...(supplements === undefined ? {} : { supplements }),
    ...(overtime === undefined ? {} : { overtime: withoutMarker(overtime) }),
  };
}

/** What the upkeep changes on one agreement entry. */
export function upkeepEntry(entry: UpkeepEntry, agreement: UpkeepAgreement): Upkeep {
  const set: Upkeep["set"] = {};
  const overtime = upkeepOvertime(entry, agreement);
  if (overtime.value !== undefined) set.overtime = overtime.value;
  const supplements = upkeepSupplements(entry.supplements, agreement);
  if (supplements.value !== undefined) set.supplements = supplements.value;
  return { overtime: overtime.outcome, supplements: supplements.outcome, set };
}

function upkeepOvertime(
  entry: UpkeepEntry,
  agreement: UpkeepAgreement,
): { outcome: OvertimeOutcome; value?: OvertimeConfig } {
  const { current, older } = agreement;
  const superseded = supersededFor(entry, agreement);
  const stored = asObject(entry.overtime);
  if (stored === undefined) return { outcome: "unrecognised" };
  if (stored.followsAgreement === false) return { outcome: "user", ...ownOvertimeDates(entry, stored, agreement) };
  const currentOvertime = current.overtime as OvertimeConfig;
  let next: Record<string, unknown>;
  if (copiesAny(stored, [current, ...superseded])) {
    // A copy of the current version takes its corrected definition in full.
    next = withoutMarker(currentOvertime);
  } else if (stored.followsAgreement === true || copiesAny(stored, older)) {
    // An earlier period's rules stay. The daily limit is added with the day it starts, so it
    // counts only on the shifts it applies to.
    const { dailyThresholdHours: daily, dailyThresholdFrom: from } = currentOvertime;
    const takesDaily = stored.enabled === true && daily !== undefined && matchesDaily(stored, currentOvertime);
    next = { ...withoutMarker(stored), ...(takesDaily ? { dailyThresholdHours: daily, ...(from ? { dailyThresholdFrom: from } : {}) } : {}) };
  } else if (sameJSON(stored, SETUP_DEFAULT)) {
    return restoredOvertime(entry, agreement);
  } else {
    return { outcome: "unrecognised", ...ownOvertimeDates(entry, stored, agreement) };
  }
  // The marker alone is no reason to write, unless older builds need it to sync the daily limit.
  const unmarkedDaily = stored.followsAgreement !== true && next.dailyThresholdHours != null;
  if (sameJSON(next, withoutMarker(stored)) && !unmarkedDaily) return { outcome: "current" };
  return { outcome: "corrected", value: { ...next, followsAgreement: true } as OvertimeConfig };
}

/**
 * Overtime the user set, with the agreement's rules for set dates. The editors show those rules but
 * can't add, change or remove them, so a missing one is never the user's choice. Without it, an
 * overtime hour would pay less than an ordinary hour, which gets the supplement for the same dates.
 * The user's limits and percentages stay, and the highest percentage applies where rules overlap.
 */
function ownOvertimeDates(
  entry: UpkeepEntry,
  stored: Record<string, unknown>,
  { current, superseded }: UpkeepAgreement,
): { value?: OvertimeConfig } {
  const corrected = superseded.filter((definition) => definition.dates_reach_own_overtime);
  if (corrected.length === 0 || !Array.isArray(stored.rules)) return {};
  const rules: unknown[] = stored.rules;
  const dated = ({ overtime }: Definition) =>
    ((asObject(overtime)?.rules ?? []) as unknown[]).filter((rule) => asObject(rule)?.dates != null);
  const has = (list: unknown[], rule: unknown) => list.some((other) => sameJSON(other, rule));
  const now = dated(current);
  const before = corrected.flatMap(dated).filter((rule) => !has(now, rule));
  // Overtime that keeps supplements already pays the one for the date.
  const applies = stored.enabled === true && stored.retainSupplements !== true && [current, ...superseded].some(copiesSupplements(entry));
  const kept = rules.filter((rule) => !has(before, rule));
  const missing = applies ? now.filter((rule) => !has(rules, rule)) : [];
  if (kept.length === rules.length && missing.length === 0) return {};
  return { value: { ...stored, rules: [...kept, ...clone(missing)] } as OvertimeConfig };
}

/**
 * The overtime every app build before 3.5.0 saved when someone finished pay setup on a job that had
 * none: off, with no rates and a 40-hour week.
 */
const SETUP_DEFAULT = { enabled: false, weeklyThresholdHours: 40, rules: [] };

/**
 * The overtime of the agreement period the entry's supplements copy, which the entry should have had.
 * Turning overtime off in the editors saves the agreement's own week, and in 2.7.0 also drops its
 * rates. So the setup default is no choice of the user's only where the agreement's week isn't 40 hours.
 */
function restoredOvertime(
  entry: UpkeepEntry,
  { current, superseded, older }: UpkeepAgreement,
): { outcome: OvertimeOutcome; value?: OvertimeConfig } {
  const copies = copiesSupplements(entry);
  const period = [current, ...superseded].some(copies) ? current : older.find(copies);
  if (period === undefined) return { outcome: "unrecognised" };
  const overtime = asObject(period.overtime);
  if (overtime?.weeklyThresholdHours === SETUP_DEFAULT.weeklyThresholdHours) return { outcome: "unrecognised" };
  if (overtime?.enabled !== true) return { outcome: "current" };
  return { outcome: "restored", value: { ...withoutMarker(overtime), followsAgreement: true } as OvertimeConfig };
}

/** Whether the entry's supplements, without the local rules, copy a definition's. */
function copiesSupplements(entry: UpkeepEntry): (definition: Definition) => boolean {
  const rules = asObject(entry.supplements)?.rules;
  const agreementRules = Array.isArray(rules) ? rules.filter((rule) => asObject(rule)?.origin !== "local") : undefined;
  return (definition) => agreementRules !== undefined && sameJSON(agreementRules, asObject(definition.supplements)?.rules);
}

/** The superseded definitions whose overtime this entry can hold a copy of. */
function supersededFor(entry: UpkeepEntry, { current, superseded }: UpkeepAgreement): Definition[] {
  const inCurrentVersion = [current, ...superseded].some(copiesSupplements(entry));
  return superseded.filter((definition) => !definition.only_with_current_supplements || inCurrentVersion);
}

/**
 * Whether a saved overtime copies one of the definitions. Users can't set the daily limit's start
 * date, and a copy without the limit predates Tidex's support for it, so neither tells a copy apart.
 */
function copiesAny(stored: Record<string, unknown>, definitions: Definition[]): boolean {
  const exact = canonical(withoutMarker(stored));
  const loose = canonical(withoutDaily(stored));
  return definitions.some(({ overtime }) => {
    const definition = asObject(overtime);
    if (definition === undefined) return false;
    return canonical(withoutMarker(definition)) === exact || (matchesDaily(stored, definition) && canonical(withoutDaily(definition)) === loose);
  });
}

/** Whether a saved overtime has no daily limit or the definition's. */
const matchesDaily = (stored: Record<string, unknown>, definition: Record<string, unknown> | OvertimeConfig) =>
  stored.dailyThresholdHours == null || stored.dailyThresholdHours === definition.dailyThresholdHours;

function upkeepSupplements(
  supplements: unknown,
  { current, superseded, older }: UpkeepAgreement,
): { outcome: SupplementsOutcome; value?: { rules: SupplementRule[] } } {
  const rules = asObject(supplements)?.rules;
  if (!Array.isArray(rules)) return { outcome: "unrecognised" };
  const agreement = rules.filter((rule) => asObject(rule)?.origin !== "local");
  const local = rules.filter((rule) => asObject(rule)?.origin === "local") as SupplementRule[];
  const currentRules = (current.supplements as { rules: SupplementRule[] }).rules;
  if (sameJSON(agreement, currentRules)) return { outcome: "current" };
  const copies = (definitions: Definition[]) => definitions.some((d) => sameJSON(agreement, asObject(d.supplements)?.rules));
  // An earlier period's supplements keep that period's rates.
  if (!copies(superseded)) return { outcome: copies(older) ? "earlier_period" : "unrecognised" };
  return { outcome: "corrected", value: { rules: [...clone(currentRules), ...local] } };
}

const asObject = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function withoutMarker(overtime: Record<string, unknown>): Record<string, unknown> {
  const { followsAgreement: _follows, ...rest } = overtime;
  return rest;
}

function withoutDaily(overtime: unknown): Record<string, unknown> {
  const { dailyThresholdHours: _daily, dailyThresholdFrom: _from, followsAgreement: _follows, ...rest } = asObject(overtime) ?? {};
  return rest;
}

/** Whether two saved rule sets match, apart from the overtime keys builds before 3.5.0 drop. */
export const sameOvertimeOrRules = (a: unknown, b: unknown) => sameJSON(withoutDaily(a), withoutDaily(b));

const sameJSON = (a: unknown, b: unknown) => canonical(a) === canonical(b);

/**
 * JSON with sorted keys and without the values each client writes differently: missing keys,
 * nulls, and iOS's `retainSupplements: false`.
 */
function canonical(value: unknown): string {
  return JSON.stringify(value, (key, item) => {
    if (item === null || (key === "retainSupplements" && item === false)) return undefined;
    if (typeof item === "object" && !Array.isArray(item)) {
      return Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    }
    return item;
  });
}
