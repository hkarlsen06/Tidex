import { expect, test } from "bun:test";
import { PRESET_OVERTIME_CONFIG } from "@payroll";
import {
  DISABLED_OVERTIME,
  firstOvertimeGap,
  hasOvertimeOverlap,
  isOvertimeValidForEditing,
  normalizeOvertime,
  ONE_RATE_RULES,
  overtimeConfigFromDraft,
  overtimeDraftFromConfig,
  overtimeRows,
  overtimeRuleDraftFromRule,
  overtimeRuleFromDraft,
  PUBLIC_HOLIDAYS,
  rateToRules,
  replaceOvertimeRow,
  timeToMinutes,
  weekRate,
  withDailyThreshold,
  type OvertimeRate,
} from "./overtime";
import type { OvertimeConfig, OvertimeRule } from "./types";

const rule = (days: number[], from: string, to: string, percent = 50, appliesOnHolidays = false): OvertimeRule => ({
  days,
  appliesOnHolidays,
  from: from as OvertimeRule["from"],
  to: to as OvertimeRule["to"],
  percent,
});
const config = (rules: OvertimeRule[], extra: Partial<OvertimeConfig> = {}): OvertimeConfig => ({
  enabled: true,
  weeklyThresholdHours: 40,
  rules,
  ...extra,
});

test("a disabled config is always valid, an enabled one with no rules is not", () => {
  expect(isOvertimeValidForEditing(DISABLED_OVERTIME)).toBe(true);
  expect(isOvertimeValidForEditing(config([]))).toBe(false);
});

test("the one-rate seed and the tariff preset cover every hour", () => {
  expect(isOvertimeValidForEditing(config(ONE_RATE_RULES))).toBe(true);
  expect(isOvertimeValidForEditing(PRESET_OVERTIME_CONFIG)).toBe(true);
  expect(ONE_RATE_RULES).toHaveLength(2);
  expect(ONE_RATE_RULES[1]).toMatchObject({ days: [1, 2, 3, 4, 5, 6, 7], appliesOnHolidays: true, from: "00:00", to: "24:00" });
});

test("a gap on one weekday blocks saving and names the first uncovered hours", () => {
  const rules = [rule([1, 2, 3, 4, 5, 6], "00:00", "21:00"), rule([7], "00:00", "24:00"), ...ONE_RATE_RULES.slice(1)];
  expect(isOvertimeValidForEditing(config(rules))).toBe(false);
  expect(firstOvertimeGap(rules)).toEqual({ kind: "day", day: 1, start: 21 * 60, end: 24 * 60 });
});

test("without a holiday rate the holidays are a gap, even when every normal day is covered", () => {
  const rules = [rule([1, 2, 3, 4, 5, 6, 7], "00:00", "24:00")];
  expect(firstOvertimeGap(rules)).toEqual({ kind: "publicHolidays" });
  expect(isOvertimeValidForEditing(config(rules))).toBe(false);
  expect(isOvertimeValidForEditing(config([...rules, rule([1, 2, 3, 4, 5, 6, 7], "00:00", "24:00", 100, true)]))).toBe(true);
});

test("a holiday rule that skips the evening leaves a holiday gap", () => {
  const rules = [rule([1, 2, 3, 4, 5, 6, 7], "00:00", "24:00"), rule([1, 2, 3, 4, 5, 6, 7], "00:00", "20:00", 100, true)];
  expect(firstOvertimeGap(rules)).toEqual({ kind: "publicHolidays" });
});

test("set-date rules never count toward coverage", () => {
  const rules = [rule([1, 2, 3, 4, 5, 6, 7], "00:00", "12:00"), { ...rule([1, 2, 3, 4, 5, 6, 7], "12:00", "24:00"), dates: ["2026-12-24"] }];
  expect(firstOvertimeGap(rules)).toEqual({ kind: "day", day: 1, start: 12 * 60, end: 24 * 60 });
});

test("an invalid rule, threshold or base rate stops payroll from using the config", () => {
  expect(isOvertimeValidForEditing(config(ONE_RATE_RULES, { weeklyThresholdHours: 0 }))).toBe(false);
  expect(isOvertimeValidForEditing(config([...ONE_RATE_RULES, rule([1], "10:00", "09:00")]))).toBe(false);
  expect(isOvertimeValidForEditing(config(ONE_RATE_RULES, { baseRate: -1 }))).toBe(false);
  expect(isOvertimeValidForEditing(config(ONE_RATE_RULES, { premiumBaseMultiplier: 0 }))).toBe(false);
});

test("normalizeOvertime follows the Swift decoder defaults", () => {
  expect(normalizeOvertime(null)).toEqual(DISABLED_OVERTIME);
  // Rows written as `overtime: {}` fail Swift's decode and fall back to disabled.
  expect(normalizeOvertime({} as OvertimeConfig)).toEqual(DISABLED_OVERTIME);
  // A rule without appliesOnHolidays fails OvertimeRule's decoder, which disables the whole config.
  const legacyRule = { days: [1], from: "00:00", to: "24:00", percent: 50 } as unknown as OvertimeRule;
  expect(normalizeOvertime({ enabled: true, weeklyThresholdHours: 40, rules: [legacyRule] })).toEqual(DISABLED_OVERTIME);
  expect(normalizeOvertime({ enabled: true, weeklyThresholdHours: 37.5, rules: [] }).retainSupplements).toBe(false);
});

test("timeToMinutes accepts 24:00 and nothing later", () => {
  expect(timeToMinutes("24:00")).toBe(1440);
  expect(timeToMinutes("24:01")).toBeNull();
  expect(timeToMinutes("07:60")).toBeNull();
  expect(timeToMinutes("7")).toBeNull();
});

test("a rate past midnight splits in two and lists as one row again", () => {
  const rate: OvertimeRate = { days: weekRate([5, 6, 7]), start: 21 * 60, end: 6 * 60, percent: 100 };
  const rules = rateToRules(rate);
  expect(rules).toEqual([rule([5, 6, 7], "21:00", "24:00", 100), rule([1, 6, 7], "00:00", "06:00", 100)]);
  const drafts = rules.map((r) => overtimeRuleDraftFromRule(r));
  const rows = overtimeRows(drafts);
  expect(rows).toHaveLength(1);
  expect(rows[0].ruleIds).toEqual(drafts.map((d) => d.id));
  expect(rows[0].rate).toEqual(rate);
});

test("editing a split row replaces both of its rules in place and keeps the others", () => {
  const before = overtimeRuleDraftFromRule(rule([1], "08:00", "10:00", 20));
  const split = rateToRules({ days: weekRate([1, 2]), start: 22 * 60, end: 4 * 60, percent: 100 }).map((r) => overtimeRuleDraftFromRule(r));
  const after = overtimeRuleDraftFromRule(rule([3], "08:00", "10:00", 30));
  const rules = [before, ...split, after];
  const row = overtimeRows(rules).find((r) => r.ruleIds.length === 2)!;
  const next = replaceOvertimeRow(row, { ...row.rate!, start: 20 * 60, percent: 75 }, rules);
  expect(next.map((r) => r.id)).toEqual([before.id, split[0].id, split[1].id, after.id]);
  expect(next[1]).toMatchObject({ from: "20:00", to: "24:00", percent: 75 });
  expect(next[2]).toMatchObject({ from: "00:00", to: "04:00", percent: 75, days: [2, 3] });
  expect(replaceOvertimeRow(row, null, rules).map((r) => r.id)).toEqual([before.id, after.id]);
  expect(replaceOvertimeRow(null, { days: weekRate([7]), start: 0, end: 1440, percent: 10 }, rules)).toHaveLength(5);
});

test("a holiday-only rate lists after the week rates, and a calendar rule is not listed", () => {
  const holiday = overtimeRuleDraftFromRule(rateToRules({ days: PUBLIC_HOLIDAYS, start: 0, end: 1440, percent: 100 })[0]);
  const week = overtimeRuleDraftFromRule(rule([1], "00:00", "24:00"));
  const calendar = overtimeRuleDraftFromRule({ ...rule([1], "00:00", "24:00"), dates: ["2026-12-25"] });
  const rows = overtimeRows([holiday, calendar, week]);
  expect(rows.map((r) => r.ruleIds[0])).toEqual([week.id, holiday.id]);
  expect(rows[1].rate?.days).toEqual(PUBLIC_HOLIDAYS);
});

test("a rule payroll cannot read has no rate but still lists", () => {
  const unreadable = overtimeRuleDraftFromRule(rule([1], "10:00", "09:00"));
  const rows = overtimeRows([unreadable]);
  expect(rows).toEqual([{ ruleIds: [unreadable.id], rate: null, rule: unreadable }]);
});

test("overlap is reported when two rates cover the same hour", () => {
  expect(hasOvertimeOverlap(ONE_RATE_RULES)).toBe(false);
  expect(hasOvertimeOverlap([...ONE_RATE_RULES, rule([1], "20:00", "22:00")])).toBe(true);
});

test("draft conversion drops absent keys and sorts days", () => {
  const d = overtimeRuleDraftFromRule(rule([3, 1, 2], "00:00", "24:00"));
  expect(overtimeRuleFromDraft(d)).toEqual(rule([1, 2, 3], "00:00", "24:00"));
  expect("dates" in overtimeRuleFromDraft(d)).toBe(false);
  const roundTrip = overtimeConfigFromDraft(overtimeDraftFromConfig(config(ONE_RATE_RULES, { baseRate: 200 })));
  expect(roundTrip).toEqual({ ...config(ONE_RATE_RULES, { baseRate: 200 }), retainSupplements: false });
});

test("an agreement's daily limit survives editing the weekly limit or a rate", () => {
  const agreement = config(ONE_RATE_RULES, { dailyThresholdHours: 9 });
  const draft = overtimeDraftFromConfig(agreement);
  expect(draft.dailyThresholdHours).toBe(9);
  expect(overtimeConfigFromDraft(draft).dailyThresholdHours).toBe(9);

  const weeklyEdited = overtimeConfigFromDraft({ ...draft, thresholdHours: 37.5 });
  expect(weeklyEdited).toMatchObject({ weeklyThresholdHours: 37.5, dailyThresholdHours: 9 });

  const rateEdited = overtimeConfigFromDraft({ ...draft, rules: replaceOvertimeRow(overtimeRows(draft.rules)[0], { days: weekRate([1, 2, 3, 4, 5, 6, 7]), start: 0, end: 1440, percent: 75 }, draft.rules) });
  expect(rateEdited.dailyThresholdHours).toBe(9);
  expect(rateEdited.rules.some((r) => r.percent === 75)).toBe(true);
});

test("changing the daily limit changes the config, and switching it off removes the key", () => {
  const draft = overtimeDraftFromConfig(config(ONE_RATE_RULES, { dailyThresholdHours: 9 }));
  expect(overtimeConfigFromDraft(withDailyThreshold(draft, 8)).dailyThresholdHours).toBe(8);
  const off = overtimeConfigFromDraft(withDailyThreshold(draft, undefined));
  expect("dailyThresholdHours" in off).toBe(false);
  expect(overtimeConfigFromDraft(overtimeDraftFromConfig(config(ONE_RATE_RULES)))).not.toHaveProperty("dailyThresholdHours");
});

test("a daily limit outside 1 to 24 hours blocks saving", () => {
  const valid = (hours: number) => isOvertimeValidForEditing(config(ONE_RATE_RULES, { dailyThresholdHours: hours }));
  expect(valid(1)).toBe(true);
  expect(valid(24)).toBe(true);
  expect(valid(0)).toBe(false);
  expect(valid(0.5)).toBe(false);
  expect(valid(24.5)).toBe(false);
  expect(valid(Number.NaN)).toBe(false);
  expect(isOvertimeValidForEditing(config([], { enabled: false, dailyThresholdHours: 0 }))).toBe(true);
});
