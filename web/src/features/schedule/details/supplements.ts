import type { CustomSupplementRuleSaved, CustomSupplementsData, SupplementRule } from "@payroll";
import { ADD_ON_STACKING_GROUP_PREFIX } from "@payroll";

// The shift supplements editor's rules: CustomSupplementsEditorSheet.swift (ApplicableSupplements),
// SupplementRuleCard.swift (CustomSupplementRuleWithId) and WagePeriodBuilder.ruleWindows.

/** A stored rule with plain-string times (the engine types them as `${number}:${number}`). */
type Rule = Omit<SupplementRule, "from" | "to" | "shiftStartBefore"> & { from: string; to: string; shiftStartBefore?: string };
type RuleSource = Omit<Rule, "days">;

/** A rule on screen. `source` keeps the stored fields the editor does not show (group, dates, limits). */
export type EditorRule = {
  key: string;
  from: string;
  to: string;
  rate?: number;
  percent?: number;
  isCustom: boolean;
  /** A copy of a job rule the user added on top of an agreement. It saves as custom and shows as "Added by you". */
  local?: true;
  source?: RuleSource;
};

const toMinutes = (time: string): number | null => {
  const match = /^(\d{2}):(\d{2})/.exec(time);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
};

/** The shift as minutes from its day's midnight; an end at or before the start is the next day. */
export function shiftMinutes(start: string, end: string): [number, number] | null {
  const from = toMinutes(start);
  const to = toMinutes(end);
  if (from === null || to === null) return null;
  return [from, to <= from ? to + 1440 : to];
}

const isoAddDays = (date: string, days: number) => {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
};

function ruleMatchesDate(rule: RuleSource, shiftDate: string | undefined, dayOffset: number): boolean {
  if (rule.shiftStartDates && !rule.shiftStartDates.includes(shiftDate ?? "")) return false;
  if (shiftDate && rule.excludedShiftStartDates?.includes(shiftDate)) return false;
  if (!shiftDate) return rule.dates == null;
  const iso = isoAddDays(shiftDate, dayOffset);
  if (rule.dates && !rule.dates.includes(iso)) return false;
  return !(rule.excludedDates?.includes(iso) ?? false);
}

type RuleWindow = { from: number; to: number; rule: Rule };

/** WagePeriodBuilder.ruleWindows: each rule's windows around the shift's day, overnight rules from yesterday included. */
export function ruleWindows(weekday: number, rules: readonly Rule[], shiftDate?: string, shiftStart?: string): RuleWindow[] {
  if (weekday < 1 || weekday > 7) return [];
  return rules.flatMap((rule) => {
    if (rule.shiftStartBefore) {
      const start = shiftStart ? toMinutes(shiftStart) : null;
      const before = toMinutes(rule.shiftStartBefore);
      if (start === null || before === null || start >= before) return [];
    }
    const from = toMinutes(rule.from);
    const to = toMinutes(rule.to);
    if (from === null || to === null) return [];
    // The same start and end is a whole day.
    const length = to > from ? to - from : to + 1440 - from;
    return [-1, 0, 1].flatMap((dayOffset) => {
      const ruleWeekday = ((weekday - 1 + dayOffset + 7) % 7) + 1;
      if (!rule.days.includes(ruleWeekday) || !ruleMatchesDate(rule, shiftDate, dayOffset)) return [];
      const offset = dayOffset * 1440;
      return [{ from: from + offset, to: from + offset + length, rule }];
    });
  });
}

const clockTime = (minutes: number, isEnd: boolean) => {
  const normalized = ((minutes % 1440) + 1440) % 1440;
  if (isEnd && normalized === 0) return "24:00";
  return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(normalized % 60).padStart(2, "0")}`;
};

/** 1 = Monday ... 7 = Sunday. */
export const isoWeekdayOf = (date: string) => {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
};

const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];

const stored = (rule: EditorRule): CustomSupplementRuleSaved => {
  const { rate: _r, percent: _p, ...source } = rule.source ?? ({} as RuleSource);
  const saved = {
    ...source,
    from: rule.from,
    to: rule.to,
    ...(rule.rate !== undefined ? { rate: rule.rate } : {}),
    ...(rule.percent !== undefined ? { percent: rule.percent } : {}),
    isCustom: rule.isCustom,
  };
  return Object.fromEntries(Object.entries(saved).filter(([, value]) => value !== undefined)) as CustomSupplementRuleSaved;
};

/** ApplicableSupplements.getApplicableSupplements: the job's rules clipped to this shift, deduplicated. */
export function applicableTariffRules(
  shift: { date: string; start: string; end: string },
  tariff: readonly SupplementRule[] | readonly Rule[],
  key: () => string,
): EditorRule[] {
  const window = shiftMinutes(shift.start, shift.end);
  if (!window) return [];
  const [start, end] = window;
  const rules = ruleWindows(isoWeekdayOf(shift.date), tariff as readonly Rule[], shift.date, shift.start)
    .filter((w) => w.to > start && w.from < end)
    .map((w): EditorRule => {
      // `origin` never reaches a shift's own rules: the server would treat the shift as needing the newest app.
      const { days: _, rate, percent, dates: _d, excludedDates: _e, shiftStartDates: _s, excludedShiftStartDates: _x, origin, ...kept } = w.rule;
      const local = origin === "local";
      return {
        key: key(),
        from: clockTime(Math.max(start, w.from), false),
        to: clockTime(Math.min(end, w.to), true),
        ...(rate !== undefined ? { rate } : {}),
        ...(percent !== undefined ? { percent } : {}),
        isCustom: local,
        ...(local ? { local: true as const } : {}),
        source: { ...kept, from: w.rule.from, to: w.rule.to },
      };
    });
  const seen = new Set<string>();
  return rules.filter((rule) => {
    const id = JSON.stringify(stored(rule));
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/** Saved custom rules split into the ones that touch the shift's hours and the ones kept for later. */
export function splitSavedRules(saved: CustomSupplementsData, shift: { start: string; end: string }, key: () => string) {
  const all: EditorRule[] = saved.rules.map(({ from, to, rate, percent, isCustom, ...source }) => ({
    key: key(),
    from,
    to,
    ...(rate != null ? { rate } : {}),
    ...(percent != null ? { percent } : {}),
    isCustom: isCustom ?? false,
    source: { ...source, from, to, rate: rate ?? undefined, percent: percent ?? undefined },
  }));
  const window = shiftMinutes(shift.start, shift.end);
  const applies = (rule: EditorRule) =>
    window !== null &&
    ruleWindows(1, [{ days: ALL_DAYS, from: rule.from, to: rule.to }]).some((w) => w.to > window[0] && w.from < window[1]);
  return { visible: all.filter(applies), hidden: all.filter((rule) => !applies(rule)) };
}

const sameRules = (a: readonly EditorRule[], b: readonly EditorRule[]) => {
  if (a.length !== b.length) return false;
  const sort = (rules: readonly EditorRule[]) => [...rules].sort((x, y) => `${x.from}-${x.to}`.localeCompare(`${y.from}-${y.to}`));
  const left = sort(a);
  const right = sort(b);
  return left.every(
    (rule, i) =>
      rule.from === right[i]!.from &&
      rule.to === right[i]!.to &&
      rule.rate === right[i]!.rate &&
      rule.percent === right[i]!.percent &&
      JSON.stringify(rule.source ?? null) === JSON.stringify(right[i]!.source ?? null),
  );
};

/**
 * CustomSupplementsEditorSheet.saveChanges. Null keeps the job's supplements (and, from a shift
 * that had its own, means "reset to standard"); an empty rule list means no supplements.
 */
export function supplementsToSave(state: {
  visible: readonly EditorRule[];
  hidden: readonly EditorRule[];
  hadCustom: boolean;
  modified: boolean;
  tariffApplicable: readonly EditorRule[];
}): CustomSupplementsData | null {
  const { visible, hidden, hadCustom, modified } = state;
  if (visible.length === 0 && hidden.length === 0 && (hadCustom || modified)) return { rules: [] };
  if (visible.length === 0 && !hadCustom) return null;
  if (!hadCustom && visible.every((rule) => !rule.isCustom || rule.local) && sameRules(visible, state.tariffApplicable)) return null;
  return { rules: [...visible, ...hidden].map(stored) };
}

/** SupplementCombination: no group, the person's own "add on top", or a collective agreement's group. */
export function combinationOf(rule: EditorRule): "highestWins" | "addsOnTop" | "agreement" {
  const group = rule.source?.stackingGroup;
  if (!group) return "highestWins";
  return group.startsWith(ADD_ON_STACKING_GROUP_PREFIX) ? "addsOnTop" : "agreement";
}

/** settingAddsOnTop: an agreement group never changes; an add-on that stays on keeps its group. */
export function withAddsOnTop(rule: EditorRule, on: boolean, newGroupId: () => string): EditorRule {
  const combination = combinationOf(rule);
  if (combination === "agreement") return rule;
  if (combination === "addsOnTop" && on) return rule;
  if (combination === "highestWins" && !on) return rule;
  const source: RuleSource = { ...(rule.source ?? { from: rule.from, to: rule.to, rate: rule.rate, percent: rule.percent }) };
  if (on) source.stackingGroup = ADD_ON_STACKING_GROUP_PREFIX + newGroupId();
  else delete source.stackingGroup;
  return { ...rule, source };
}
