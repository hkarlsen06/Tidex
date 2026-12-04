import type { JobCurrencyAggregate } from "@payroll";

// What the Stats screen draws, as the iOS StatsService hands it to the lattices (StatsData.swift).

export type FocusMonth = { year: number; month: number };
export type Today = { year: number; month: number; day: number };

export type TaxSettings = { enabled: boolean; percentage: number };

export type MonthTotals = {
  /** Before tax. */
  totalEarnings: number;
  totalEarningsNet: number;
  totalHours: number;
  shiftCount: number;
};

export type DailyCumulative = {
  day: number;
  currentMonth: number;
  lastMonth: number;
  isToday: boolean;
  isFuture: boolean;
};

/** Pay on one day. Earnings, hours and shifts count the primary currency. */
export type DayStats = {
  day: number;
  earnings: number;
  hours: number;
  shifts: number;
  otherCurrencyShifts: number;
};

export type EmploymentMonthly = {
  monthNumber: number;
  year: number;
  averagePercentage: number;
  hasShifts: boolean;
};

export type EmploymentData = {
  /** All 12 months of the focus year. */
  monthlyData: EmploymentMonthly[];
  yearlyAverage: number | null;
  /** 37.5 or 40. */
  fullTimeHoursPerWeek: number;
};

export type MonthlyIncome = {
  monthNumber: number;
  year: number;
  earnings: number;
  hours: number;
  shifts: number;
};

/** One month of Stats. When `tax.enabled`, day amounts, both pace lines and the yearly income are after tax. */
export type StatsData = {
  focusMonth: FocusMonth;
  tax: TaxSettings;
  currentMonth: MonthTotals;
  earnedSoFar: number | null;
  currencyAggregate: JobCurrencyAggregate | null;
  lastMonth: MonthTotals;
  percentageChange: number | null;
  thisMonthCumulative: DailyCumulative[];
  /** One entry per day of the focus month. */
  days: DayStats[];
  employment: EmploymentData | null;
  yearlyIncome: MonthlyIncome[] | null;
};

export type YearMonthStats = {
  month: number;
  earnings: number;
  earningsNet: number;
  /** The paid hours behind `earnings`, which per-hour pay divides by. */
  earningsHours: number;
  hours: number;
  shifts: number;
};

export type YearToDate = { focus: number; previous: number };

export type YearStatsData = {
  year: number;
  tax: TaxSettings;
  /** Exactly 12, January first. */
  months: YearMonthStats[];
  previousMonths: YearMonthStats[];
  currencyAggregate: JobCurrencyAggregate | null;
  /** Before-tax pay through today for the running year and through the same date a year earlier. */
  toDate: YearToDate | null;
  employment: EmploymentData | null;
};

export const emptyMonthTotals: MonthTotals = { totalEarnings: 0, totalEarningsNet: 0, totalHours: 0, shiftCount: 0 };

export function emptyStats(year: number, month: number): StatsData {
  return {
    focusMonth: { year, month },
    tax: { enabled: false, percentage: 0 },
    currentMonth: emptyMonthTotals,
    earnedSoFar: null,
    currencyAggregate: null,
    lastMonth: emptyMonthTotals,
    percentageChange: null,
    thisMonthCumulative: [],
    days: [],
    employment: null,
    yearlyIncome: null,
  };
}

export function emptyYearMonth(month: number): YearMonthStats {
  return { month, earnings: 0, earningsNet: 0, earningsHours: 0, hours: 0, shifts: 0 };
}

export function emptyYearStats(year: number): YearStatsData {
  const months = Array.from({ length: 12 }, (_, i) => emptyYearMonth(i + 1));
  return {
    year,
    tax: { enabled: false, percentage: 0 },
    months,
    previousMonths: months,
    currencyAggregate: null,
    toDate: null,
    employment: null,
  };
}
