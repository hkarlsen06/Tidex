import { asObject, sameOvertimeOrRules } from "./savedRules";
import { retailDateLists } from "./tariffCatalogue/retailHolidays";

/**
 * How builds before 3.1.2 keep using HK retail jobs. They can't read a rule for set dates and would
 * pay it every day. So they get a pay entry without retail's eve and red-day rules, which is the
 * entry they had before the rules came. The server keeps the full entry, and keeps the rules when
 * such a build saves something else on it.
 *
 * Only retail's rules are left out. An entry whose other rules a build can't read is still held back
 * by `payrollCompatibility.ts`.
 *
 * Every sync call loads this file, so it must not import the catalogue.
 */

/** The payroll revision 3.1.2 sends, the first build that reads rules for set dates. */
const DATED_RULES = "2026-11";

const RETAIL = "hk_retail";

type Row = Record<string, unknown>;
type Rules = { rules: unknown[] };

const RULE_FIELDS = ["supplements", "overtime", "custom_supplements"] as const;
/** Rules per occurrence date of a repeating shift. */
const RULES_BY_DATE = "date_specific_supplements";

const hasRules = (value: unknown): value is Row & Rules => Array.isArray(asObject(value)?.rules);

const dateList = (rule: unknown): string | undefined => {
  const dates = asObject(rule)?.dates;
  return Array.isArray(dates) ? dates.join() : undefined;
};

const knownLists = new Set(retailDateLists.map((dates) => dates.join()));

/**
 * Whether a rule is one of retail's holiday rules. The date list identifies the rule, because a user can change
 * its rate on one shift or in custom pay copied from the agreement, but not its dates. Other
 * agreements have the same lists, so an entry on one of them is never changed here.
 */
const isHoliday = (rule: unknown) => {
  const dates = dateList(rule);
  return dates !== undefined && knownLists.has(dates);
};

const withoutHolidays = (value: unknown): unknown =>
  hasRules(value) && value.rules.some(isHoliday) ? { ...value, rules: value.rules.filter((rule) => !isHoliday(rule)) } : value;

const byDate = (value: unknown, change: (rules: unknown, date: string) => unknown): unknown => {
  const dates = asObject(value);
  return dates && Object.fromEntries(Object.entries(dates).map(([date, rules]) => [date, change(rules, date)]));
};

export const readsDatedRules = (revision: string | undefined) => revision !== undefined && revision >= DATED_RULES;

/** The row as a client sending `revision` can use it. The same object when nothing is left out. */
export function rowForBuild<R extends object>(revision: string | undefined, row: R): R {
  if (readsDatedRules(revision)) return row;
  const agreement = (row as Row).tariff_type_id;
  if (agreement !== undefined && agreement !== RETAIL) return row;
  const changes: Row = {};
  for (const field of RULE_FIELDS) {
    const stored = (row as Row)[field];
    const shown = withoutHolidays(stored);
    if (shown !== stored) changes[field] = shown;
  }
  const occurrences = asObject((row as Row)[RULES_BY_DATE]);
  if (occurrences && Object.values(occurrences).some((rules) => withoutHolidays(rules) !== rules)) {
    changes[RULES_BY_DATE] = byDate(occurrences, withoutHolidays);
  }
  return Object.keys(changes).length > 0 ? { ...row, ...changes } : row;
}

/**
 * What to store when a client sending `revision` saves `set` on `prev`, so the rules it never saw
 * survive its write.
 * - Rules it sends back unchanged stay as stored.
 * - Rules it changed on custom pay or on one shift are stored beside the holiday rules. An empty
 *   list means the user removed every rule, so nothing is added.
 * - Rules it changed on an agreement entry are stored as sent. They are a copy of a version the
 *   agreement upkeep knows, or the user's own overtime, and the next run adds the holiday rules.
 * - When it moves the entry to another agreement, retail's rules go.
 */
export function writeFromBuild(revision: string | undefined, prev: Row, set: Row, cleared: string[] = []): Row {
  const shown = rowForBuild(revision, prev);
  if (shown === prev) return set;
  const agreement = cleared.includes("tariff_type_id") ? undefined : (set.tariff_type_id ?? prev.tariff_type_id);
  const changesAgreement = agreement !== undefined && agreement !== prev.tariff_type_id;
  const next = { ...set };
  for (const field of [...RULE_FIELDS, RULES_BY_DATE]) {
    if (shown[field] === prev[field] || cleared.includes(field)) continue;
    if (changesAgreement) next[field] = set[field] ?? shown[field];
    else if (set[field] === undefined) continue;
    else if (field === RULES_BY_DATE) {
      const stored = asObject(prev[field]);
      next[field] = byDate(set[field], (rules, date) => keepHolidays(rules, stored?.[date], true)) ?? set[field];
    } else next[field] = keepHolidays(set[field], prev[field], agreement === undefined);
  }
  return next;
}

/**
 * What to store when a client sending `revision` adds a pay entry to a job. The build copies the entry
 * in effect on the new one's start date, so rules it copied unchanged keep the ones it never saw. Rules
 * it changed are stored as sent.
 */
export function entryFromBuild(revision: string | undefined, entry: Row, jobEntries: Row[]): Row {
  const start = (row: Row) => (row.from_date as string | undefined) ?? "";
  const copied = jobEntries
    .filter((row) => row.deleted_at === undefined && start(row) <= start(entry))
    .reduce<Row | undefined>((latest, row) => (latest && start(latest) >= start(row) ? latest : row), undefined);
  if (!copied || (entry.tariff_type_id !== undefined && entry.tariff_type_id !== copied.tariff_type_id)) return entry;
  const shown = rowForBuild(revision, copied);
  const next = { ...entry };
  for (const field of ["supplements", "overtime"]) {
    if (shown[field] !== copied[field]) next[field] = keepHolidays(entry[field], copied[field], false);
  }
  return next;
}

function keepHolidays(sent: unknown, stored: unknown, addToChanged: boolean): unknown {
  if (!hasRules(sent) || !hasRules(stored)) return sent;
  if (sameOvertimeOrRules(sent, withoutHolidays(stored))) return stored;
  return addToChanged && sent.rules.length > 0 ? { ...sent, rules: [...sent.rules, ...stored.rules.filter(isHoliday)] } : sent;
}
