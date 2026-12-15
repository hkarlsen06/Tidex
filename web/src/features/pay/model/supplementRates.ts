import { addDays, getNorwegianHolidays, isValidISODate, type SupplementRule } from "@payroll";

export type SupplementRate = { kind: "holidayShift" | "holidayEve" | "other"; rule: SupplementRule };

const sameSet = <T>(a: readonly T[] | undefined, b: readonly T[]) => {
  const left = new Set(a);
  return left.size === new Set(b).size && b.every((value) => left.has(value));
};

export const allWeekdays = (days: number[]) => sameSet(days, [1, 2, 3, 4, 5, 6, 7]);

function matchesCalendar(dates: string[], calendar: (year: number) => string[]) {
  if (!dates.length || !dates.every(isValidISODate)) return false;
  const years = new Set(dates.map((date) => Number(date.slice(0, 4))));
  return sameSet(dates, [...years].flatMap(calendar));
}

export const isHolidayCalendar = (dates: string[]) => matchesCalendar(dates, (year) => getNorwegianHolidays(year).map((h) => h.date));

function holidayEves(year: number): string[] {
  const easter = getNorwegianHolidays(year).find((h) => h.nameEN === "Easter Sunday")?.date;
  return easter ? [addDays(easter, -1), addDays(easter, 48), `${year}-12-24`, `${year}-12-31`] : [];
}

const coversEveryDayUntilMidnight = (rule: SupplementRule) =>
  allWeekdays(rule.days) && rule.to === "24:00" && !rule.shiftStartBefore && !rule.excludedDates && !rule.excludedShiftStartDates;

export function singleSupplementRate(rule: SupplementRule): SupplementRate {
  const wholeHolidayShift = rule.shiftStartDates && !rule.dates && rule.from === "00:00" && coversEveryDayUntilMidnight(rule) && isHolidayCalendar(rule.shiftStartDates);
  return { kind: wholeHolidayShift ? "holidayShift" : "other", rule };
}

function samePay(a: SupplementRule, b: SupplementRule) {
  return a.rate === b.rate && a.percent === b.percent && a.stackingGroup === b.stackingGroup &&
    a.minimumRate === b.minimumRate && a.percentageBaseRate === b.percentageBaseRate;
}

/** A holiday eve and its continuation form one read-only row. The editor still owns each saved rule separately. */
export function supplementRates(rules: readonly SupplementRule[]): SupplementRate[] {
  const rows = rules.map(singleSupplementRate);
  const continuations = new Set<number>();
  for (const row of rows) {
    const { rule } = row;
    const starts = rule.shiftStartDates;
    if (!starts || rule.from === "00:00" || !coversEveryDayUntilMidnight(rule) || !sameSet(rule.dates, starts) || !matchesCalendar(starts, holidayEves)) continue;
    const following = starts.map((date) => addDays(date, 1));
    const index = rules.findIndex((next, i) =>
      !continuations.has(i) && next.from === "00:00" && coversEveryDayUntilMidnight(next) && samePay(rule, next) &&
      sameSet(next.shiftStartDates, starts) && sameSet(next.dates, following),
    );
    if (index === -1) continue;
    row.kind = "holidayEve";
    continuations.add(index);
  }
  return rows.filter((_, i) => !continuations.has(i));
}
