import { payPerPaidHour, type JobCurrencyAggregate, type JobCurrencyAggregateEntry } from "@payroll";
import type { DayStats, EmploymentData, EmploymentMonthly, FocusMonth, StatsData, Today } from "./types";

// The Stats screen for one month, padded to slots that never change in number: 31 days, 6 week
// rows of 7 days and 12 months. Port of StatsLattice.swift and StatsLattice+Building.swift. Every
// amount is in the hero's basis: after tax when `hero.isAfterTax`, before tax otherwise.

export const DAY_SLOTS = 31;
export const WEEK_ROWS = 6;
export const MONTH_SLOTS = 12;

export type Phase = { kind: "past" } | { kind: "current"; today: number } | { kind: "future" };

export type Qualifier =
  | { kind: "noShifts"; isAhead: boolean }
  | { kind: "taxed"; gross: number }
  | { kind: "untaxed" };

export type Change =
  | { kind: "percent"; value: number }
  /** The running year against the previous year on the same date. */
  | { kind: "percentSameTime"; value: number }
  | { kind: "noPreviousPay" };

export type HeroPeriod = { kind: "month"; month: FocusMonth; showsYear: boolean } | { kind: "year"; year: number };

export type OtherCurrencies =
  | { kind: "absent" }
  | { kind: "one"; amount: number; currency: string }
  | { kind: "several"; count: number };

export type Hero = {
  period: HeroPeriod;
  isAfterTax: boolean;
  amount: number;
  /** Set only for the running month when it also has shifts that are still scheduled. */
  earnedSoFar: number | null;
  qualifier: Qualifier;
  change: Change;
  otherCurrencies: OtherCurrencies;
  breakdown: JobCurrencyAggregateEntry[];
};

export type Metrics = {
  hours: number;
  shifts: number;
  /** Pay per paid hour in the primary currency and the hero's basis. */
  perHour: number | null;
};

export type PaceSeries = {
  /** The month's `monthIndex`, so a month keeps its line when it changes role. */
  id: number;
  role: "focus" | "previous";
  /** Cumulative pay for each of the 31 day slots. Slots after the last day repeat its value. */
  values: number[];
  dayCount: number;
  /** Solid through this day and fainter after it, where shifts are only scheduled. */
  solidThrough: number;
};

export type PaceReference = { kind: "today"; day: number } | { kind: "monthEnd"; day: number };

export type PaceHeadline = { kind: "versus"; previous: FocusMonth } | { kind: "alone" };

export type Pace = {
  month: FocusMonth;
  previousMonth: FocusMonth;
  showsYear: boolean;
  focus: PaceSeries;
  previous: PaceSeries;
  yMax: number;
  dayCount: number;
  reference: PaceReference;
  headline: PaceHeadline;
};

export type DayMark = { kind: "empty" } | { kind: "worked"; share: number } | { kind: "scheduled"; share: number };

export type DayCell = { kind: "outside" } | { kind: "day"; stats: DayStats; mark: DayMark; isToday: boolean };

export type WeekRow = {
  id: number;
  isoWeek: number;
  cells: DayCell[];
  /** Pay on the row's days inside the focus month, so the rows add up to the month. */
  total: number;
  shiftCount: number;
  isCurrent: boolean;
  isBest: boolean;
  /** The row has shifts and all of them are still scheduled. */
  isPlannedOnly: boolean;
};

export type WeeksHeadline =
  | { kind: "noShifts"; month: FocusMonth }
  | { kind: "noPay"; month: FocusMonth }
  | { kind: "soFar"; amount: number; week: number }
  | { kind: "best"; week: number; amount: number }
  | { kind: "busiestAhead"; week: number }
  | { kind: "total"; amount: number };

export type DayReadout =
  | { kind: "day"; day: DayStats }
  | { kind: "bestDay"; day: DayStats }
  | { kind: "biggestDay"; day: DayStats }
  | { kind: "hint" };

export type Weeks = {
  month: FocusMonth;
  showsYear: boolean;
  rows: WeekRow[];
  headline: WeeksHeadline;
  readout: DayReadout;
};

export type Employment =
  | { kind: "noShifts" }
  /** A completed month with shifts, part of the average. */
  | { kind: "counted"; value: number }
  /** The running month or a later one, left out of the average. */
  | { kind: "running"; value: number };

export type MonthSlot = { id: number; earnings: number; isAhead: boolean };

export type EmploymentAverage =
  | { kind: "noCompletedMonths" }
  | { kind: "average"; value: number; range: { first: number; last: number } | null };

export type EmploymentYear = {
  year: number;
  months: Employment[];
  average: EmploymentAverage;
  fullTimeHoursPerWeek: number;
};

/** False for a year with no shifts, which draws only its baseline. */
export const employmentHasShifts = (employment: EmploymentYear) => employment.months.some((m) => m.kind !== "noShifts");

export type Standing =
  | { kind: "noPayInYear" }
  | { kind: "noPayInMonth" }
  | { kind: "nothingPlanned" }
  | { kind: "best" }
  /** Pay minus the year's average paid month. Positive is above. */
  | { kind: "againstAverage"; difference: number };

export type YearSlots = {
  year: number;
  months: MonthSlot[];
  yMax: number;
  total: number;
  perPaidMonth: number | null;
  standing: Standing;
  focus: number;
  /** The real current month when the focus year is this year. */
  currentMonth: number | null;
  employment: EmploymentYear;
};

export type StatsLattice = {
  month: FocusMonth;
  phase: Phase;
  hero: Hero;
  metrics: Metrics;
  pace: Pace;
  weeks: Weeks;
  year: YearSlots;
};

/** Rounds up to 1, 1.5, 2, 2.5, 3, 4, 5, 6 or 8 times a power of ten, so scale labels stay short. */
export function niceCeiling(value: number): number {
  if (!(value > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const steps = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  return (steps.find((step) => step * power >= value) ?? 10) * power;
}

/** The index of the highest total, or null when every total is zero or two share the top. */
export function bestIndex(totals: number[]): number | null {
  const top = Math.max(...totals);
  if (!(top > 0)) return null;
  const leaders = totals.flatMap((total, index) => (Math.abs(total - top) < 0.005 ? [index] : []));
  return leaders.length === 1 ? leaders[0]! : null;
}

/** `year * 12 + month`, which orders months and gives each one a stable identity. */
export const monthIndex = ({ year, month }: FocusMonth) => year * 12 + month;

export const previousMonthOf = ({ year, month }: FocusMonth): FocusMonth =>
  month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };

export const daysInMonthOf = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

export function phaseOf(month: FocusMonth, today: Today): Phase {
  const todayIndex = today.year * 12 + today.month;
  if (monthIndex(month) < todayIndex) return { kind: "past" };
  if (monthIndex(month) > todayIndex) return { kind: "future" };
  return { kind: "current", today: today.day };
}

/** ISO 8601 week number of a calendar date. */
export function isoWeekOf(year: number, month: number, day: number): number {
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + 3 - ((date.getUTCDay() + 6) % 7));
  const week1 = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((date.getTime() - week1.getTime()) / 864e5 - 3 + ((week1.getUTCDay() + 6) % 7)) / 7);
}

export function buildStatsLattice(stats: StatsData, today: Today): StatsLattice {
  const month = stats.focusMonth;
  const phase = phaseOf(month, today);
  const dayCount = daysInMonthOf(month.year, month.month);
  const days = paddedDays(stats.days, dayCount);
  return {
    month,
    phase,
    hero: makeHero(stats, phase, today),
    metrics: makeMetrics(stats, days),
    pace: makePace(stats, phase, dayCount, today),
    weeks: makeWeeks(stats, days, phase, month.year !== today.year),
    year: makeYear(stats, today),
  };
}

function paddedDays(days: DayStats[], dayCount: number): DayStats[] {
  const byDay = new Map<number, DayStats>();
  for (const day of days) if (!byDay.has(day.day)) byDay.set(day.day, day);
  return Array.from(
    { length: dayCount },
    (_, i) => byDay.get(i + 1) ?? { day: i + 1, earnings: 0, hours: 0, shifts: 0, otherCurrencyShifts: 0 },
  );
}

function makeHero(stats: StatsData, phase: Phase, today: Today): Hero {
  const gross = stats.currentMonth.totalEarnings;
  let qualifier: Qualifier;
  if (stats.currentMonth.shiftCount === 0) qualifier = { kind: "noShifts", isAhead: phase.kind === "future" };
  else if (stats.tax.enabled) qualifier = { kind: "taxed", gross };
  else qualifier = { kind: "untaxed" };
  const secondary = otherCurrencyEntries(stats.currencyAggregate);
  return {
    period: { kind: "month", month: stats.focusMonth, showsYear: stats.focusMonth.year !== today.year },
    isAfterTax: stats.tax.enabled,
    amount: stats.tax.enabled ? stats.currentMonth.totalEarningsNet : gross,
    earnedSoFar: stats.earnedSoFar,
    qualifier,
    change: stats.percentageChange === null ? { kind: "noPreviousPay" } : { kind: "percent", value: stats.percentageChange },
    otherCurrencies: otherCurrencies(secondary),
    breakdown: secondary,
  };
}

export function otherCurrencyEntries(aggregate: JobCurrencyAggregate | null): JobCurrencyAggregateEntry[] {
  return aggregate?.hasMixedCurrency ? aggregate.secondary : [];
}

export function otherCurrencies(entries: JobCurrencyAggregateEntry[]): OtherCurrencies {
  const byCurrency = new Map<string, JobCurrencyAggregateEntry[]>();
  for (const entry of entries) byCurrency.set(entry.currency, [...(byCurrency.get(entry.currency) ?? []), entry]);
  if (byCurrency.size === 0) return { kind: "absent" };
  if (byCurrency.size > 1) return { kind: "several", count: byCurrency.size };
  const [currency, list] = [...byCurrency][0]!;
  return { kind: "one", amount: list.reduce((sum, entry) => sum + entry.displayAmount, 0), currency };
}

function makeMetrics(stats: StatsData, days: DayStats[]): Metrics {
  const pay = days.reduce((sum, day) => sum + day.earnings, 0);
  const paidHours = days.reduce((sum, day) => sum + day.hours, 0);
  return {
    hours: stats.currentMonth.totalHours,
    shifts: stats.currentMonth.shiftCount,
    perHour: payPerPaidHour(pay, paidHours),
  };
}

// MARK: Pace

function makePace(stats: StatsData, phase: Phase, dayCount: number, today: Today): Pace {
  const month = stats.focusMonth;
  const focusValues = slotValues(stats.thisMonthCumulative.map((d) => d.currentMonth), dayCount);
  const previousValues = slotValues(stats.thisMonthCumulative.map((d) => d.lastMonth), dayCount);
  const reference: PaceReference =
    phase.kind === "current"
      ? { kind: "today", day: Math.min(phase.today, dayCount) }
      : { kind: "monthEnd", day: dayCount };
  const peak = Math.max(Math.max(...focusValues), Math.max(...previousValues));
  const previous = previousMonthOf(month);
  return {
    month,
    previousMonth: previous,
    showsYear: month.year !== today.year,
    focus: makeSeries(month, "focus", focusValues, dayCount, today),
    previous: makeSeries(previous, "previous", previousValues, dayCount, today),
    yMax: niceCeiling(Math.max(peak, 1000)),
    dayCount,
    reference,
    headline: stats.lastMonth.totalEarnings > 0 ? { kind: "versus", previous } : { kind: "alone" },
  };
}

function slotValues(values: number[], dayCount: number): number[] {
  const days = values.slice(0, dayCount);
  return [...days, ...Array<number>(DAY_SLOTS - days.length).fill(days.at(-1) ?? 0)];
}

/** Each line keeps the solid part its own month has, so it does not change shape when the month moves from focus to previous. */
function makeSeries(month: FocusMonth, role: PaceSeries["role"], values: number[], dayCount: number, today: Today): PaceSeries {
  const phase = phaseOf(month, today);
  const solidThrough = phase.kind === "past" ? dayCount : phase.kind === "current" ? Math.min(phase.today, dayCount) : 0;
  return { id: monthIndex(month), role, values, dayCount, solidThrough };
}

// MARK: Weeks

function makeWeeks(stats: StatsData, days: DayStats[], phase: Phase, showsYear: boolean): Weeks {
  const month = stats.focusMonth;
  const rows = makeWeekRows(month, days, phase);
  return { month, showsYear, rows, headline: weeksHeadline(stats, rows, phase), readout: readout(days, phase) };
}

/** Six rows of Monday to Sunday, starting with the ISO week that holds day 1. */
function makeWeekRows(month: FocusMonth, days: DayStats[], phase: Phase): WeekRow[] {
  const firstWeekday = new Date(Date.UTC(month.year, month.month - 1, 1)).getUTCDay();
  // getUTCDay runs from 0 for Sunday, so this counts the days back to Monday.
  const lead = (firstWeekday + 6) % 7;
  const biggest = Math.max(0, ...days.map((day) => day.earnings));
  const cellRows = Array.from({ length: WEEK_ROWS }, (_, row) =>
    Array.from({ length: 7 }, (_, column) => cell(row * 7 + column - lead + 1, days, biggest, phase)),
  );
  const totals = cellRows.map((cells) => cells.reduce((sum, c) => sum + (c.kind === "day" ? c.stats.earnings : 0), 0));
  // One paid week is not a best week, so the headline does not praise a month with little work.
  const best = totals.filter((total) => total > 0).length >= 2 ? bestIndex(totals) : null;
  return cellRows.map((cells, index) => {
    const monday = new Date(Date.UTC(month.year, month.month - 1, 1 + index * 7 - lead));
    return {
      id: index,
      isoWeek: isoWeekOf(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate()),
      cells,
      total: totals[index]!,
      shiftCount: cells.reduce((sum, c) => sum + (c.kind === "day" ? c.stats.shifts + c.stats.otherCurrencyShifts : 0), 0),
      isCurrent: cells.some((c) => c.kind === "day" && c.isToday),
      isBest: index === best,
      isPlannedOnly: isPlannedOnly(cells),
    };
  });
}

function isPlannedOnly(cells: DayCell[]): boolean {
  const marks = cells.flatMap((c) => (c.kind === "day" && c.mark.kind !== "empty" ? [c.mark] : []));
  return marks.length > 0 && marks.every((mark) => mark.kind === "scheduled");
}

function cell(day: number, days: DayStats[], biggest: number, phase: Phase): DayCell {
  const stats = days[day - 1];
  if (day < 1 || stats === undefined) return { kind: "outside" };
  return {
    kind: "day",
    stats,
    mark: markFor(stats, biggest, phase),
    isToday: phase.kind === "current" && phase.today === day,
  };
}

function markFor(day: DayStats, biggest: number, phase: Phase): DayMark {
  if (!(day.shifts > 0 || day.earnings > 0)) return { kind: "empty" };
  const share = biggest > 0 ? day.earnings / biggest : 0;
  if (phase.kind === "past") return { kind: "worked", share };
  if (phase.kind === "future") return { kind: "scheduled", share };
  return day.day > phase.today ? { kind: "scheduled", share } : { kind: "worked", share };
}

function weeksHeadline(stats: StatsData, rows: WeekRow[], phase: Phase): WeeksHeadline {
  const month = stats.focusMonth;
  if (stats.currentMonth.shiftCount === 0) return { kind: "noShifts", month };
  if (phase.kind === "current") {
    const row = rows.find((r) => r.isCurrent);
    if (row) {
      const soFar = row.cells.reduce((sum, c) => (c.kind === "day" && c.stats.day <= phase.today ? sum + c.stats.earnings : sum), 0);
      return { kind: "soFar", amount: soFar, week: row.isoWeek };
    }
  }
  const best = rows.find((r) => r.isBest);
  if (best) {
    return phase.kind === "future"
      ? { kind: "busiestAhead", week: best.isoWeek }
      : { kind: "best", week: best.isoWeek, amount: best.total };
  }
  const total = rows.reduce((sum, r) => sum + r.total, 0);
  return total > 0 ? { kind: "total", amount: total } : { kind: "noPay", month };
}

function readout(days: DayStats[], phase: Phase): DayReadout {
  if (phase.kind === "current" && days[phase.today - 1]) return { kind: "day", day: days[phase.today - 1]! };
  const biggest = bestIndex(days.map((day) => day.earnings));
  if (biggest === null) return { kind: "hint" };
  return phase.kind === "future" ? { kind: "biggestDay", day: days[biggest]! } : { kind: "bestDay", day: days[biggest]! };
}

// MARK: Year

function makeYear(stats: StatsData, today: Today): YearSlots {
  const focus = stats.focusMonth;
  const income = new Map<number, number>();
  for (const item of stats.yearlyIncome ?? []) income.set(item.monthNumber, (income.get(item.monthNumber) ?? 0) + item.earnings);
  const months: MonthSlot[] = Array.from({ length: MONTH_SLOTS }, (_, i) => ({
    id: i + 1,
    earnings: income.get(i + 1) ?? 0,
    isAhead: monthIndex({ year: focus.year, month: i + 1 }) > today.year * 12 + today.month,
  }));
  const total = months.reduce((sum, m) => sum + m.earnings, 0);
  const paidMonths = months.filter((m) => m.earnings > 0).length;
  const peak = Math.max(...months.map((m) => m.earnings));
  const perPaidMonth = paidMonths > 0 ? total / paidMonths : null;
  return {
    year: focus.year,
    months,
    yMax: niceCeiling(Math.max(peak, 1000)),
    total,
    perPaidMonth,
    standing: standing(months[focus.month - 1]!, peak, perPaidMonth),
    focus: focus.month,
    currentMonth: focus.year === today.year ? today.month : null,
    employment: makeEmploymentYear(focus.year, stats.employment, today),
  };
}

/** A month that is only scheduled is never the best, because nothing in it is earned yet. */
function standing(month: MonthSlot, peak: number, perPaidMonth: number | null): Standing {
  if (month.isAhead && month.earnings <= 0) return { kind: "nothingPlanned" };
  if (perPaidMonth === null) return { kind: "noPayInYear" };
  if (month.earnings <= 0) return { kind: "noPayInMonth" };
  if (month.earnings >= peak && !month.isAhead) return { kind: "best" };
  return { kind: "againstAverage", difference: month.earnings - perPaidMonth };
}

export function makeEmploymentYear(year: number, data: EmploymentData | null, today: Today): EmploymentYear {
  return {
    year,
    months: Array.from({ length: MONTH_SLOTS }, (_, i) => monthEmployment(i + 1, data, today)),
    average: employmentAverage(data, today),
    fullTimeHoursPerWeek: data?.fullTimeHoursPerWeek ?? 37.5,
  };
}

function monthEmployment(month: number, data: EmploymentData | null, today: Today): Employment {
  const entry = data?.monthlyData.find((m) => m.monthNumber === month);
  if (!data || !entry || !entry.hasShifts) return { kind: "noShifts" };
  return completedAverageMonths(data, today).has(month)
    ? { kind: "counted", value: entry.averagePercentage }
    : { kind: "running", value: entry.averagePercentage };
}

function employmentAverage(data: EmploymentData | null, today: Today): EmploymentAverage {
  const average = data ? completedMonthsAverage(data, today) : null;
  if (!data || average === null) return { kind: "noCompletedMonths" };
  return { kind: "average", value: average, range: completedAverageRange(data, today) };
}

/** The months that count toward the average: completed ones with shifts. */
function completedAverageMonths(data: EmploymentData, today: Today): Set<number> {
  const focusYear = data.monthlyData[0]?.year;
  if (focusYear === undefined) return new Set();
  const completedThrough = focusYear < today.year ? 12 : focusYear === today.year ? Math.max(today.month - 1, 0) : 0;
  if (completedThrough <= 0) return new Set();
  return new Set(data.monthlyData.filter((m: EmploymentMonthly) => m.monthNumber <= completedThrough && m.hasShifts).map((m) => m.monthNumber));
}

/** The mean of the completed months, to one decimal. */
export function completedMonthsAverage(data: EmploymentData, today: Today): number | null {
  const included = completedAverageMonths(data, today);
  if (included.size === 0) return null;
  const values = data.monthlyData.filter((m) => included.has(m.monthNumber)).map((m) => m.averagePercentage);
  if (values.length === 0) return null;
  return Math.round((values.reduce((sum, v) => sum + v, 0) / values.length) * 10) / 10;
}

/** The first and last month of the average, only when the months are contiguous. */
export function completedAverageRange(data: EmploymentData, today: Today): { first: number; last: number } | null {
  const months = [...completedAverageMonths(data, today)].sort((a, b) => a - b);
  const first = months[0];
  const last = months.at(-1);
  if (first === undefined || last === undefined) return null;
  return months.length === last - first + 1 ? { first, last } : null;
}
