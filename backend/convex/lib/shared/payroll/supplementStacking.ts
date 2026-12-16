// Finds the user's own supplement rules that are paid on top of an agreement's rule for the same
// hours. Port of SupplementStackingConflicts.swift. The two return the same indexes, and
// backend/scripts/supplement-stacking-vectors.ts locks them together.
//
// Pay ignores origin. Overlapping supplements pay the highest rate within a stacking group and add
// the groups together, and a rule with no group shares the "" group. A local rule that overlaps an
// agreement rule in another group is therefore paid in addition to it. That is a conflict when the
// agreement started paying for the same hours after the user added their own rule.
//
// The check reads each rule's days and clock window, like buildWagePeriods does, and cannot know
// which shifts the user works. It reports an overlap only when both rules can apply on one weekday
// at one time:
//
// - `dates` and `excludedDates` narrow a rule to the weekdays of the dates left. A rule with no date
//   left never applies. `excludedDates` on a rule without `dates` is ignored.
// - `shiftStartDates` narrows a rule to the weekdays of those dates, the day before and the day
//   after, because a shift started on a date reaches the next day and a window from the day before
//   reaches into it. An empty list means the rule never applies. `excludedShiftStartDates` is ignored.
// - `shiftStartBefore` is ignored, except "00:00" and unreadable times, which no shift starts before.
// - Two rules limited to different dates on the same weekday count as overlapping.
// - A rule pays when its fixed `rate` is above 0, or when it has no valid `rate` and its `percent` or
//   `minimumRate` is above 0. A rule that pays nothing never conflicts.

import type { SupplementRule } from "./types";

export type SupplementStackingConflict = {
  /** Index in the rules of a local rule that adds to an agreement rule. */
  localIndex: number;
  /** Indexes of the agreement rules it overlaps in another stacking group, in rule order. */
  agreementIndexes: number[];
};

type Applicability = {
  weekdays: Set<number>;
  from: number;
  /** Minutes from `from` to the end of the window, at most a day. */
  length: number;
};

const MINUTES_PER_DAY = 24 * 60;

function clockMinutes(value: string): number | null {
  if (!/^\d{1,2}:\d{2}$/.test(value)) return null;
  const [hours, minutes] = value.split(":").map(Number);
  if (hours! > 24 || minutes! >= 60 || (hours === 24 && minutes !== 0)) return null;
  return hours! * 60 + minutes!;
}

/** Monday is 1. Null for text that is not a calendar date. */
function isoWeekday(date: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const daysInMonth = [31, year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth[month - 1]!) return null;
  // Days since 1970-01-01, a Thursday.
  const shiftedYear = month <= 2 ? year - 1 : year;
  const era = Math.floor(shiftedYear / 400);
  const yearOfEra = shiftedYear - era * 400;
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  const daysSinceEpoch = era * 146097 + dayOfEra - 719468;
  return ((((daysSinceEpoch + 3) % 7) + 7) % 7) + 1;
}

function weekdaysOf(dates: string[], spread: number): Set<number> {
  const weekdays = new Set<number>();
  for (const date of dates) {
    const weekday = isoWeekday(date);
    if (weekday == null) continue;
    for (let offset = -spread; offset <= spread; offset++) weekdays.add((((weekday - 1 + offset) % 7) + 7) % 7 + 1);
  }
  return weekdays;
}

function paysSomething(rule: SupplementRule): boolean {
  if (rule.rate != null && Number.isFinite(rule.rate) && rule.rate >= 0) return rule.rate > 0;
  if (rule.percent != null && Number.isFinite(rule.percent) && rule.percent >= 0) {
    return rule.percent > 0 || (rule.minimumRate != null && Number.isFinite(rule.minimumRate) && rule.minimumRate > 0);
  }
  return false;
}

function applicability(rule: SupplementRule): Applicability | null {
  if (!paysSomething(rule)) return null;
  const from = clockMinutes(rule.from);
  const to = clockMinutes(rule.to);
  if (from == null || to == null || from === to) return null;
  if (rule.shiftStartBefore != null) {
    const before = clockMinutes(rule.shiftStartBefore);
    if (before == null || before === 0) return null;
  }

  let weekdays = new Set(rule.days.filter((day) => Number.isInteger(day) && day >= 1 && day <= 7));
  const restrictTo = (allowed: Set<number>) => {
    weekdays = new Set([...weekdays].filter((day) => allowed.has(day)));
  };
  if (rule.dates != null) {
    const excluded = new Set(rule.excludedDates ?? []);
    restrictTo(weekdaysOf(rule.dates.filter((date) => !excluded.has(date)), 0));
  }
  if (rule.shiftStartDates != null) restrictTo(weekdaysOf(rule.shiftStartDates, 1));
  if (weekdays.size === 0) return null;
  return { weekdays, from, length: to < from ? to + MINUTES_PER_DAY - from : to - from };
}

/** True when some minute is in both windows. Weekdays name the day each window starts. */
function overlap(a: Applicability, b: Applicability): boolean {
  for (const dayA of a.weekdays) {
    for (const dayB of b.weekdays) {
      // A window reaches less than a day past its start, so only the nearest starts of B can meet it.
      const forward = (dayB - dayA + 7) % 7;
      for (const days of [forward, forward - 7]) {
        const startB = days * MINUTES_PER_DAY + b.from;
        if (a.from < startB + b.length && startB < a.from + a.length) return true;
      }
    }
  }
  return false;
}

const groupOf = (rule: SupplementRule): string => rule.stackingGroup ?? "";

/**
 * Local rules that overlap an agreement rule in time and sit in another stacking group, so pay
 * adds them together. Rules with origin "local" are the user's, every other rule is the agreement's.
 * Local rules come in rule order.
 */
export function supplementStackingConflicts(rules: SupplementRule[]): SupplementStackingConflict[] {
  const windows = rules.map(applicability);
  const conflicts: SupplementStackingConflict[] = [];
  rules.forEach((local, localIndex) => {
    const localWindow = windows[localIndex];
    if (local.origin !== "local" || !localWindow) return;
    const agreementIndexes: number[] = [];
    rules.forEach((agreement, agreementIndex) => {
      const agreementWindow = windows[agreementIndex];
      if (agreement.origin === "local" || !agreementWindow) return;
      if (groupOf(agreement) !== groupOf(local) && overlap(localWindow, agreementWindow)) {
        agreementIndexes.push(agreementIndex);
      }
    });
    if (agreementIndexes.length > 0) conflicts.push({ localIndex, agreementIndexes });
  });
  return conflicts;
}
