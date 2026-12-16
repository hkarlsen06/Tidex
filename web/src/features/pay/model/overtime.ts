// Port of OvertimeConfig (Models/WageSnapshot.swift) and Settings/Pay/Models/OvertimeRates.swift.
import { isValidDailyThreshold, isValidDailyThresholdFrom, PAY_LIMITS } from "@payroll";
import { newId } from "@/data/ids";
import type { OvertimeConfig, OvertimeDraft, OvertimeRule, OvertimeRuleDraft } from "./types";

export const DEFAULT_WEEKLY_THRESHOLD_HOURS = 40;
/** Where the daily limit starts when someone switches it on. */
export const DEFAULT_DAILY_THRESHOLD_HOURS = 9;
export const DAY_MINUTES = 24 * 60;
export const ALL_DAYS: readonly number[] = [1, 2, 3, 4, 5, 6, 7];

export const DISABLED_OVERTIME: OvertimeConfig = {
  enabled: false,
  weeklyThresholdHours: DEFAULT_WEEKLY_THRESHOLD_HOURS,
  rules: [],
  retainSupplements: false,
};

const stringArray = (value: unknown) => Array.isArray(value) && value.every((item) => typeof item === "string");

/** OvertimeRule's decoder: days, appliesOnHolidays, from, to and percent are required; dates lists are optional. */
function decodesAsRule(rule: OvertimeRule): boolean {
  return (
    Array.isArray(rule?.days) &&
    rule.days.every((day) => typeof day === "number") &&
    typeof rule.appliesOnHolidays === "boolean" &&
    typeof rule.from === "string" &&
    typeof rule.to === "string" &&
    typeof rule.percent === "number" &&
    (rule.dates == null || stringArray(rule.dates)) &&
    (rule.excludedDates == null || stringArray(rule.excludedDates))
  );
}

/** What the Swift decoder does with a stored overtime column: null is disabled, retainSupplements defaults to false. */
export function normalizeOvertime(config: OvertimeConfig | null | undefined): OvertimeConfig {
  // WageSnapshot decodes overtime with `try?`: a value missing a required field, here or in any rule, reads as disabled.
  if (!config || typeof config.enabled !== "boolean" || typeof config.weeklyThresholdHours !== "number" || !Array.isArray(config.rules)) {
    return DISABLED_OVERTIME;
  }
  if (!config.rules.every(decodesAsRule)) return DISABLED_OVERTIME;
  return { ...config, retainSupplements: config.retainSupplements ?? false };
}

const asHHMM = (time: string) => time as OvertimeRule["from"];
const sortedUnique = (days: Iterable<number>) => [...new Set(days)].sort((a, b) => a - b);
const sameDays = (a: readonly number[], b: readonly number[]) => {
  const left = sortedUnique(a);
  const right = sortedUnique(b);
  return left.length === right.length && left.every((day, i) => day === right[i]);
};
const isAllDays = (days: readonly number[]) => sameDays(days, ALL_DAYS);

/** "HH:mm" to minutes after midnight. 24:00 is allowed, nothing later. */
export function timeToMinutes(value: string): number | null {
  const parts = value.split(":");
  if (parts.length !== 2 || !/^[+-]?\d+$/.test(parts[0]) || !/^[+-]?\d+$/.test(parts[1])) return null;
  const hours = Number(parts[0]);
  const minutes = Number(parts[1]);
  if (minutes < 0 || minutes >= 60 || hours < 0 || hours > 24 || (hours === 24 && minutes !== 0)) return null;
  return hours * 60 + minutes;
}

/** Minutes after midnight as "HH:mm", 1440 as "24:00". */
export const formatMinutes = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export function isValidRule(rule: OvertimeRule): boolean {
  if (rule.days.length === 0 || !rule.days.every((day) => ALL_DAYS.includes(day))) return false;
  if (!Number.isFinite(rule.percent) || rule.percent <= 0) return false;
  const from = timeToMinutes(rule.from);
  const to = timeToMinutes(rule.to);
  if (from === null || to === null) return false;
  return from < to && to <= DAY_MINUTES;
}

const isHolidayOnlyRule = (rule: Pick<OvertimeRule, "appliesOnHolidays" | "days">) =>
  rule.appliesOnHolidays && isAllDays(rule.days);

/** The intervals payroll reads for one day: set-date rules never count, and a holiday-only rule counts only on holidays. */
function intervals(rules: readonly OvertimeRule[], day: number, holiday: boolean, validOnly: boolean): [number, number][] {
  const result: [number, number][] = [];
  for (const rule of rules) {
    if (rule.dates != null || !rule.days.includes(day)) continue;
    if (validOnly && !isValidRule(rule)) continue;
    if (holiday) {
      if (!rule.appliesOnHolidays) continue;
    } else if (isHolidayOnlyRule(rule)) {
      continue;
    }
    const from = timeToMinutes(rule.from);
    const to = timeToMinutes(rule.to);
    if (from === null || to === null) continue;
    result.push([from, to]);
  }
  return result;
}

function coversFullDay(list: [number, number][]): boolean {
  let coveredUntil = 0;
  for (const [from, to] of [...list].sort((a, b) => a[0] - b[0])) {
    if (from > coveredUntil) return false;
    coveredUntil = Math.max(coveredUntil, to);
    if (coveredUntil >= DAY_MINUTES) return true;
  }
  return false;
}

const rulesCoverFullDay = (rules: readonly OvertimeRule[], holiday: boolean) =>
  ALL_DAYS.every((day) => coversFullDay(intervals(rules, day, holiday, false)));

/** The config payroll would run, or null when payroll ignores it. */
export function runtimeEnabledConfig(config: OvertimeConfig): OvertimeConfig | null {
  if (!config.enabled) return null;
  if (!Number.isFinite(config.weeklyThresholdHours) || config.weeklyThresholdHours <= 0) return null;
  if (config.dailyThresholdHours != null && !isValidDailyThreshold(config.dailyThresholdHours)) return null;
  if (config.dailyThresholdFrom != null && !isValidDailyThresholdFrom(config.dailyThresholdFrom)) return null;
  if (config.premiumBaseMultiplier != null && !(Number.isFinite(config.premiumBaseMultiplier) && config.premiumBaseMultiplier > 0)) return null;
  if (config.baseRate != null && !(Number.isFinite(config.baseRate) && config.baseRate > 0)) return null;
  if (!config.rules.every(isValidRule)) return null;
  if (!rulesCoverFullDay(config.rules, false) || !rulesCoverFullDay(config.rules, true)) return null;
  return config;
}

/** The daily limit the editor accepts, which is narrower than what the engines read. */
export const isDailyThresholdInEditorRange = (hours: number) =>
  Number.isFinite(hours) && hours >= PAY_LIMITS.dailyOvertimeHours.min && hours <= PAY_LIMITS.dailyOvertimeHours.max;

export const isOvertimeValidForEditing = (config: OvertimeConfig) =>
  !config.enabled || (runtimeEnabledConfig(config) !== null && (config.dailyThresholdHours == null || isDailyThresholdInEditorRange(config.dailyThresholdHours)));

// MARK: - Rule drafts

export function overtimeRuleDraftFromRule(rule: OvertimeRule, id: string = newId()): OvertimeRuleDraft {
  return {
    id,
    days: sortedUnique(rule.days),
    appliesOnHolidays: rule.appliesOnHolidays,
    from: rule.from,
    to: rule.to,
    percent: rule.percent,
    ...(rule.dates != null ? { dates: rule.dates } : {}),
    ...(rule.excludedDates != null ? { excludedDates: rule.excludedDates } : {}),
  };
}

export function overtimeRuleFromDraft(draft: OvertimeRuleDraft): OvertimeRule {
  return {
    days: sortedUnique(draft.days),
    appliesOnHolidays: draft.appliesOnHolidays,
    from: asHHMM(draft.from),
    to: asHHMM(draft.to),
    percent: draft.percent,
    ...(draft.dates != null ? { dates: draft.dates } : {}),
    ...(draft.excludedDates != null ? { excludedDates: draft.excludedDates } : {}),
  };
}

/** Agreement rules for set dates, or rules that skip set dates. The editor shows them without changing them. */
export const isCalendarRule = (draft: Pick<OvertimeRuleDraft, "dates" | "excludedDates">) =>
  draft.dates != null || draft.excludedDates != null;

export function overtimeDraftFromConfig(config: OvertimeConfig | null | undefined): OvertimeDraft {
  const c = normalizeOvertime(config);
  return {
    enabled: c.enabled,
    thresholdHours: c.weeklyThresholdHours,
    ...(c.dailyThresholdHours != null ? { dailyThresholdHours: c.dailyThresholdHours } : {}),
    ...(c.dailyThresholdHours != null && c.dailyThresholdFrom != null ? { dailyThresholdStart: { hours: c.dailyThresholdHours, from: c.dailyThresholdFrom } } : {}),
    rules: c.rules.map((rule) => overtimeRuleDraftFromRule(rule)),
    retainSupplements: c.retainSupplements ?? false,
    ...(c.premiumBaseMultiplier != null ? { premiumBaseMultiplier: c.premiumBaseMultiplier } : {}),
    ...(c.baseRate != null ? { baseRate: c.baseRate } : {}),
    ...(c.retainedSupplements != null ? { retainedSupplements: c.retainedSupplements } : {}),
  };
}

/** The draft with its daily limit set, or without one when `hours` is undefined, so the saved config has no daily key. */
export function withDailyThreshold(draft: OvertimeDraft, hours: number | undefined): OvertimeDraft {
  const { dailyThresholdHours: _, ...rest } = draft;
  return hours === undefined ? rest : { ...rest, dailyThresholdHours: hours };
}

export function overtimeConfigFromDraft(draft: OvertimeDraft): OvertimeConfig {
  return {
    enabled: draft.enabled,
    weeklyThresholdHours: draft.thresholdHours,
    ...(draft.dailyThresholdHours != null ? { dailyThresholdHours: draft.dailyThresholdHours } : {}),
    ...(draft.dailyThresholdHours != null && draft.dailyThresholdStart?.hours === draft.dailyThresholdHours ? { dailyThresholdFrom: draft.dailyThresholdStart.from } : {}),
    rules: draft.rules.map(overtimeRuleFromDraft),
    retainSupplements: draft.retainSupplements,
    ...(draft.premiumBaseMultiplier != null ? { premiumBaseMultiplier: draft.premiumBaseMultiplier } : {}),
    ...(draft.baseRate != null ? { baseRate: draft.baseRate } : {}),
    ...(draft.retainedSupplements != null ? { retainedSupplements: draft.retainedSupplements } : {}),
  };
}

// MARK: - Rates

/** Ordinary days, numbered 1 (Monday) to 7 (Sunday), or the public holidays. */
export type OvertimeRateDays = { kind: "week"; days: number[]; alsoOnHolidays: boolean } | { kind: "publicHolidays" };

/**
 * One line in the overtime pay list. It is one stored rule, or two that together run past
 * midnight: the evening part on `days` and the morning part on the day after each of them.
 */
export type OvertimeRate = {
  days: OvertimeRateDays;
  /** Minutes after midnight, 0 to 1439. */
  start: number;
  /** Minutes after midnight, 1 to 1440. An end at or before the start runs past midnight. */
  end: number;
  percent: number;
};

export const weekRate = (days: Iterable<number>, alsoOnHolidays = false): OvertimeRateDays => ({
  kind: "week",
  days: sortedUnique(days),
  alsoOnHolidays,
});
export const PUBLIC_HOLIDAYS: OvertimeRateDays = { kind: "publicHolidays" };

export const sameRateDays = (a: OvertimeRateDays, b: OvertimeRateDays) =>
  a.kind === "publicHolidays"
    ? b.kind === "publicHolidays"
    : b.kind === "week" && a.alsoOnHolidays === b.alsoOnHolidays && sameDays(a.days, b.days);

export const sameRate = (a: OvertimeRate, b: OvertimeRate) =>
  sameRateDays(a.days, b.days) && a.start === b.start && a.end === b.end && a.percent === b.percent;

export const isAllDay = (rate: OvertimeRate) => rate.start === 0 && rate.end === DAY_MINUTES;
export const runsPastMidnight = (rate: OvertimeRate) => rate.end <= rate.start;
export const nextDay = (day: number) => (day % 7) + 1;

export function isRateValid(rate: OvertimeRate): boolean {
  if (!Number.isFinite(rate.percent) || rate.percent <= 0) return false;
  if (!(rate.start >= 0 && rate.start < DAY_MINUTES && rate.end >= 1 && rate.end <= DAY_MINUTES)) return false;
  if (rate.days.kind === "publicHolidays") return !runsPastMidnight(rate);
  return rate.days.days.length > 0 && rate.days.days.every((day) => ALL_DAYS.includes(day));
}

function plainRule(days: Iterable<number>, holidays: boolean, start: number, end: number, percent: number): OvertimeRule {
  return {
    days: sortedUnique(days),
    appliesOnHolidays: holidays,
    from: asHHMM(formatMinutes(start)),
    to: asHHMM(formatMinutes(end)),
    percent,
  };
}

/**
 * The rules payroll reads. A rule for all seven days that also applies on holidays counts as a
 * holiday-only rule, so a rate for every day leaves holidays to the holiday rate.
 */
export function rateToRules(rate: OvertimeRate): OvertimeRule[] {
  if (rate.days.kind === "publicHolidays") return [plainRule(ALL_DAYS, true, rate.start, rate.end, rate.percent)];
  const { days } = rate.days;
  const holidays = rate.days.alsoOnHolidays && !isAllDays(days);
  if (!runsPastMidnight(rate)) return [plainRule(days, holidays, rate.start, rate.end, rate.percent)];
  return [
    plainRule(days, holidays, rate.start, DAY_MINUTES, rate.percent),
    plainRule(days.map(nextDay), holidays, 0, rate.end, rate.percent),
  ];
}

/** +50 % for every overtime hour, holidays included (OvertimeRates.oneRate). */
export const ONE_RATE_RULES: OvertimeRule[] = [
  ...rateToRules({ days: weekRate(ALL_DAYS), start: 0, end: DAY_MINUTES, percent: 50 }),
  ...rateToRules({ days: PUBLIC_HOLIDAYS, start: 0, end: DAY_MINUTES, percent: 50 }),
];

/** The rate for a new row in the sheet: 21:00 to 06:00, 100 %, every day. */
export const NEW_RATE: OvertimeRate = { days: weekRate(ALL_DAYS), start: 21 * 60, end: 6 * 60, percent: 100 };

/** Nil for a calendar rule and for a rule whose times payroll can't read. */
export function rateFromDraft(rule: OvertimeRuleDraft): OvertimeRate | null {
  if (isCalendarRule(rule)) return null;
  const start = timeToMinutes(rule.from);
  const end = timeToMinutes(rule.to);
  if (start === null || end === null || !(start < end)) return null;
  const holidayOnly = rule.appliesOnHolidays && isAllDays(rule.days);
  return {
    days: holidayOnly ? PUBLIC_HOLIDAYS : weekRate(rule.days, rule.appliesOnHolidays),
    start,
    end,
    percent: rule.percent,
  };
}

export type OvertimeRow = {
  /** One rule, or the evening and morning rules of a rate that runs past midnight. */
  ruleIds: string[];
  /** Null when payroll can't read the rule's times. */
  rate: OvertimeRate | null;
  rule: OvertimeRuleDraft;
};

export const rowId = (row: OvertimeRow) => row.ruleIds[0];

function isMorning(rate: OvertimeRate | null | undefined, evening: OvertimeRate): boolean {
  if (evening.days.kind !== "week" || evening.end !== DAY_MINUTES || evening.start <= 0 || !rate) return false;
  const expected = weekRate(evening.days.days.map(nextDay), evening.days.alsoOnHolidays);
  return sameRateDays(rate.days, expected) && rate.start === 0 && rate.end <= evening.start && rate.percent === evening.percent;
}

/** The rules that aren't calendar rules, in stored order with holiday rates last. */
export function overtimeRows(rules: readonly OvertimeRuleDraft[]): OvertimeRow[] {
  const listed = rules.filter((rule) => !isCalendarRule(rule));
  const rates = new Map<string, OvertimeRate | null>(listed.map((rule) => [rule.id, rateFromDraft(rule)]));
  const mornings = new Map<string, OvertimeRuleDraft>();
  const used = new Set<string>();
  for (const evening of listed) {
    if (used.has(evening.id)) continue;
    const rate = rates.get(evening.id);
    if (!rate) continue;
    const morning = listed.find((other) => !used.has(other.id) && other.id !== evening.id && isMorning(rates.get(other.id), rate));
    if (!morning) continue;
    mornings.set(evening.id, morning);
    used.add(evening.id);
    used.add(morning.id);
  }
  const morningIds = new Set([...mornings.values()].map((rule) => rule.id));
  const rows = listed
    .filter((rule) => !morningIds.has(rule.id))
    .map((rule): OvertimeRow => {
      const morning = mornings.get(rule.id);
      const rate = rates.get(rule.id) ?? null;
      if (!morning || !rate) return { ruleIds: [rule.id], rate, rule };
      return { ruleIds: [rule.id, morning.id], rate: { ...rate, end: timeToMinutes(morning.to) ?? rate.end }, rule };
    });
  const isHoliday = (row: OvertimeRow) => row.rate?.days.kind === "publicHolidays";
  return [...rows.filter((row) => !isHoliday(row)), ...rows.filter(isHoliday)];
}

/**
 * The rules with `row` replaced by `rate`. A null rate removes the row, and a null row adds the
 * rate. Every other rule keeps its place and values.
 */
export function replaceOvertimeRow(row: OvertimeRow | null, rate: OvertimeRate | null, rules: readonly OvertimeRuleDraft[]): OvertimeRuleDraft[] {
  const ids = row?.ruleIds ?? [];
  const replacement = (rate ? rateToRules(rate) : []).map((rule, index) => overtimeRuleDraftFromRule(rule, ids[index] ?? newId()));
  if (ids.length === 0) return [...rules, ...replacement];
  return rules.flatMap((rule) => {
    if (rule.id === ids[0]) return replacement;
    return ids.includes(rule.id) ? [] : [rule];
  });
}

export type OvertimeGap = { kind: "day"; day: number; start: number; end: number } | { kind: "publicHolidays" };

function firstGapIn(list: [number, number][]): { start: number; end: number } | null {
  let coveredUntil = 0;
  for (const [from, to] of [...list].sort((a, b) => a[0] - b[0])) {
    if (from > coveredUntil) return { start: coveredUntil, end: from };
    coveredUntil = Math.max(coveredUntil, to);
  }
  return coveredUntil < DAY_MINUTES ? { start: coveredUntil, end: DAY_MINUTES } : null;
}

/** The first hours no rule covers. Payroll ignores overtime until every hour has a rate. */
export function firstOvertimeGap(rules: readonly OvertimeRule[]): OvertimeGap | null {
  for (const day of ALL_DAYS) {
    const gap = firstGapIn(intervals(rules, day, false, true));
    if (gap) return { kind: "day", day, ...gap };
  }
  for (const day of ALL_DAYS) {
    if (firstGapIn(intervals(rules, day, true, true))) return { kind: "publicHolidays" };
  }
  return null;
}

/** Whether two rules cover the same hour, where payroll pays the higher percentage. */
export function hasOvertimeOverlap(rules: readonly OvertimeRule[]): boolean {
  for (const day of ALL_DAYS) {
    for (const holiday of [false, true]) {
      let coveredUntil = 0;
      for (const [from, to] of intervals(rules, day, holiday, true).sort((a, b) => a[0] - b[0])) {
        if (from < coveredUntil) return true;
        coveredUntil = Math.max(coveredUntil, to);
      }
    }
  }
  return false;
}
