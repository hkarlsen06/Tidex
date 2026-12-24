// Writes ios/TidexAppTests/Fixtures/PayEngineVectors.json: synced rows and what the shared pay
// engine (convex/lib/shared/payroll) computes from them. PayEngineVectorTests.swift runs the app's
// own pay code on the same rows and expects the same numbers, and pay-engine.test.ts keeps the
// file current. Rewrite it with `bun backend/scripts/pay-engine-vectors.ts`.

import {
  analyzeShiftConflicts,
  breakDeductionBreakdown,
  classifiedWagePeriods,
  computeShiftsForMonth,
  groupedSupplementSegments,
  monthlyEarningsChange,
  monthStats,
  nextYearMonth,
  PAY_LIMITS,
  partitionConflicts,
  type PayAdjustmentRow,
  type PayJobRow,
  type PayoutCardVariant,
  payoutCardVariants,
  payoutSelections,
  type PayoutSelection,
  type PayRecurringRow,
  payrollAdjustmentTotals,
  type PayrollInput,
  type PayShiftRow,
  type PaySnapshotRow,
  type PricedShift,
  previousPassedSelections,
  previousPayoutStartDate,
  previousYearMonth,
  preBreakWagePeriods,
  resolveJobCurrencyAggregate,
  type SupplementSegment,
  shiftEffectiveTaxPercentage,
  shiftNetPay,
  shiftTaxAmount,
  sortedPayrollSelectionJobs,
  summarizeShiftTotals,
  type YearMonth,
  zonedISODate,
} from "../convex/lib/shared/payroll";
import type { HHMM, OvertimeConfig, SupplementRule } from "../convex/lib/shared/payroll/types";
import { tariffCatalogue } from "../convex/lib/tariffCatalogue";

/** A catalogue agreement's rules and overtime, so these vectors follow the agreement when it changes. */
function agreement(id: string) {
  const entry = tariffCatalogue.find((candidate) => candidate.type.id === id);
  if (entry === undefined) throw new Error(`No catalogue entry ${id}`);
  return { rules: entry.version.supplements.rules, overtime: entry.version.overtime };
}

export const PAY_ENGINE_VECTORS_PATH = new URL("../../ios/TidexAppTests/Fixtures/PayEngineVectors.json", import.meta.url);

const TIME_ZONE = "Europe/Oslo";
/** 12:00 in Oslo on Tuesday 15 December 2026. */
const NOW = "2026-12-15T11:00:00.000Z";
const USER_ID = "00000000-0000-4000-8000-000000000001";
const STORED_AT = "2026-09-01T12:00:00.000Z";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

type SettingsRow = { theme: string; payroll_day?: number; half_tax_month?: number; currency?: string };

type Scenario = {
  name: string;
  user_settings: SettingsRow;
  jobs: PayJobRow[];
  wage_snapshots: PaySnapshotRow[];
  user_shifts: PayShiftRow[];
  recurring_shifts: PayRecurringRow[];
  payroll_adjustments: PayAdjustmentRow[];
  /** Months to price, in order. Stats and payout cards read the months around theirs from here. */
  months: YearMonth[];
  /** Months whose Stats figures the vectors hold. The month before each must be in `months`. */
  statsMonths: YearMonth[];
  /** Months whose Home payout card the vectors hold. The two before and one after must be in `months`. */
  payoutMonths: YearMonth[];
  /** Direct adjustment totals with one tax rate for every adjustment. */
  adjustmentCases: { tax: { enabled: boolean; percentage: number }; halfTaxMonth: number | null; payoutMonth: number }[];
};

function stored<T extends object>(rows: T[]): (T & { user_id: string; created_at: string; updated_at: string; revision: number })[] {
  return rows.map((row, index) => ({ ...row, user_id: USER_ID, created_at: STORED_AT, updated_at: STORED_AT, revision: index + 1 }));
}

const overtimeLikeTariff: OvertimeConfig = {
  enabled: true,
  weeklyThresholdHours: 37.5,
  retainSupplements: true,
  rules: [
    { days: [1, 2, 3, 4, 5, 6], appliesOnHolidays: false, from: "00:00", to: "21:00", percent: 50 },
    { days: [1, 2, 3, 4, 5, 6], appliesOnHolidays: false, from: "21:00", to: "24:00", percent: 100 },
    { days: [7], appliesOnHolidays: true, from: "00:00", to: "24:00", percent: 100 },
    { days: [1, 2, 3, 4, 5, 6, 7], appliesOnHolidays: true, from: "00:00", to: "24:00", percent: 100 },
  ],
};

const shopRules: SupplementRule[] = [
  { days: [1, 2, 3, 4, 5], from: "18:00", to: "21:00", rate: 22, stackingGroup: "evening" },
  { days: [1, 2, 3, 4, 5], from: "21:00", to: "24:00", rate: 45, stackingGroup: "evening" },
  { days: [6], from: "13:00", to: "24:00", percent: 25, minimumRate: 40 },
  { days: [7], from: "00:00", to: "24:00", rate: 115 },
  { days: [1, 2, 3, 4, 5, 6, 7], from: "00:00", to: "06:00", rate: 30, stackingGroup: "add-on:night" },
];

/** Two currencies, a calendar month, two 16th-15th periods with history, a two-weekly job and an archived old default. */
function shopScenario(): Scenario {
  const shop = uuid(101);
  const cafe = uuid(102);
  const warehouse = uuid(103);
  const temp = uuid(104);
  const oldDefault = uuid(105);
  const shift = (n: number, job: string, date: string, start: string, end: string, extra: Partial<PayShiftRow> = {}) => ({
    id: uuid(n),
    job_id: job,
    shift_date: date,
    start_time: start,
    end_time: end,
    ...extra,
  });
  return {
    name: "two currencies and three kinds of pay period",
    user_settings: { theme: "system", payroll_day: 20, half_tax_month: 12, currency: "kr" },
    jobs: stored([
      { id: shop, name: "Butikk", color: "#3B82F6", currency: "kr", is_default: true, sort_order: 0, half_tax_month: 12 },
      {
        id: cafe,
        name: "Kafé",
        color: "#F59E0B",
        currency: "$",
        is_default: false,
        sort_order: 1,
        payroll_day: 20,
        pay_period: { type: "monthly", startDay: 16, payoutMonthOffset: 0 },
      },
      {
        id: warehouse,
        name: "Lager",
        color: "#22C55E",
        currency: "kr",
        is_default: false,
        sort_order: 2,
        payroll_day: 25,
        pay_period: { type: "monthly", startDay: 16, payoutMonthOffset: 1 },
        pay_period_history: [{ until: "2026-10-31", pay_period: { type: "monthly", startDay: 1, payoutMonthOffset: 1 } }],
        payday_history: [{ until: "2026-11-15", payroll_day: 10 }],
      },
      {
        id: temp,
        name: "Vikar",
        color: "#A855F7",
        currency: "kr",
        is_default: false,
        sort_order: 3,
        pay_period: { type: "biweekly", anchorEnd: "2026-11-08", payoutDelayDays: 5 },
      },
      {
        id: oldDefault,
        name: "Gammel",
        currency: "kr",
        is_default: true,
        sort_order: 4,
        payroll_day: 5,
        archived_at: "2026-06-01T08:00:00.000Z",
      },
    ]),
    wage_snapshots: stored([
      {
        id: uuid(111),
        job_id: shop,
        hourly_wage: 200,
        supplements: { rules: shopRules },
        overtime: overtimeLikeTariff,
        tax_enabled: true,
        tax_percentage: 30,
        break_enabled: true,
        break_method: "proportional",
        break_threshold_hours: 5.5,
        break_deduction_minutes: 30,
      },
      { id: uuid(112), job_id: shop, from_date: "2026-11-01", hourly_wage: 205, supplements: { rules: shopRules }, overtime: overtimeLikeTariff, tax_enabled: true, tax_percentage: 32 },
      { id: uuid(113), job_id: shop, from_date: "2026-11-01", hourly_wage: 207, supplements: { rules: shopRules }, overtime: overtimeLikeTariff, tax_enabled: true, tax_percentage: 33 },
      { id: uuid(114), job_id: shop, from_date: "2026-12-10", hourly_wage: 210, supplements: { rules: shopRules }, overtime: overtimeLikeTariff, tax_enabled: true, tax_percentage: 35 },
      {
        id: uuid(115),
        job_id: cafe,
        hourly_wage: 15,
        supplements: { rules: [{ days: [6, 7], from: "00:00", to: "24:00", percent: 30 }] },
        tax_enabled: true,
        tax_percentage: 18,
        break_enabled: true,
        break_method: "base_only",
        break_threshold_hours: -1,
        break_deduction_minutes: 30,
      },
      { id: uuid(116), job_id: warehouse, hourly_wage: 180, supplements: { rules: [] }, tax_enabled: true, tax_percentage: 150, break_enabled: false },
      { id: uuid(117), job_id: oldDefault, hourly_wage: 150, supplements: { rules: [] }, tax_enabled: false },
    ]),
    user_shifts: stored([
      shift(121, shop, "2026-09-14", "09:00", "17:00"),
      shift(122, cafe, "2026-09-20", "10:00", "16:00"),
      shift(123, shop, "2026-10-05", "08:00", "16:00"),
      shift(124, cafe, "2026-10-17", "12:00", "20:00"),
      shift(125, warehouse, "2026-10-20", "07:00", "15:00"),
      shift(126, cafe, "2026-11-14", "10:00", "18:00"),
      shift(127, warehouse, "2026-11-10", "16:00", "24:00"),
      shift(128, shop, "2026-11-16", "08:00", "16:00", {
        custom_pause_windows: { windows: [{ start: "11:00", end: "11:30" }, { start: "14:00", end: "14:15" }] },
      }),
      shift(129, shop, "2026-11-17", "16:00", "22:00", {
        custom_supplements: { rules: [{ from: "18:00", to: "22:00", rate: 50, isCustom: true }] },
      }),
      shift(130, shop, "2026-11-18", "16:00", "22:00", { custom_supplements: { rules: [] } }),
      shift(131, warehouse, "2026-11-20", "08:00", "16:00"),
      shift(132, temp, "2026-11-20", "08:00", "14:00"),
      shift(133, cafe, "2026-11-21", "10:00", "18:00"),
      shift(134, shop, "2026-11-30", "07:00", "17:00"),
      shift(135, shop, "2026-12-01", "07:00", "17:00"),
      shift(136, shop, "2026-12-02", "09:00", "17:00"),
      shift(137, cafe, "2026-12-02", "12:00", "20:00"),
      shift(138, shop, "2026-12-03", "07:00", "17:00"),
      shift(139, temp, "2026-12-03", "08:00", "14:00"),
      shift(140, shop, "2026-12-04", "07:00", "17:00"),
      shift(141, shop, "2026-12-05", "22:00", "06:00"),
      shift(142, shop, "2026-12-10", "09:00", "15:00"),
      shift(143, shop, "2026-12-11", "10:00", "14:00"),
      shift(144, shop, "2026-12-11", "12:00", "18:00"),
      shift(145, warehouse, "2026-12-14", "08:00", "16:00"),
      shift(146, shop, "2026-12-15", "08:00", "16:00"),
      shift(147, shop, "2026-12-17", "08:00", "16:00"),
      shift(148, cafe, "2026-12-19", "10:00", "18:00"),
      shift(149, shop, "2026-12-25", "10:00", "16:00"),
    ]),
    recurring_shifts: stored([
      {
        id: uuid(151),
        job_id: shop,
        start_time: "17:00:00+00",
        end_time: "21:00:00+00",
        repeat_interval_weeks: 0,
        selected_days: { "1": "2026-11-02", "4": "2026-11-05" },
        end_condition: { type: "end_date", date: "2026-12-31" },
        exclusions: ["2026-12-24"],
        date_specific_supplements: { "2026-12-07": { rules: [{ from: "17:00", to: "21:00", percent: 50, isCustom: true }] } },
        date_specific_pause_windows: { "2026-12-10": { windows: [{ start: "19:00", end: "19:30" }] } },
      },
      {
        id: uuid(152),
        job_id: cafe,
        start_time: "10:00",
        end_time: "14:00",
        repeat_interval_weeks: 1,
        selected_days: { "0": "2026-11-01" },
        end_condition: { type: "months", value: 2 },
        exclusions: [],
      },
    ]),
    payroll_adjustments: stored([
      { id: uuid(161), job_id: shop, amount: 1000, currency: "kr", category: "bonus", tax_treatment: "gross_taxable", description: "Julebonus", payout_date: "2026-12-20" },
      { id: uuid(162), job_id: warehouse, amount: 500, currency: "kr", category: "other", tax_treatment: "net_manual", description: "Reise", payout_date: "2026-12-10" },
      { id: uuid(163), amount: 300, currency: "kr", category: "other", tax_treatment: "excluded_from_tax_estimate", description: "Utlegg", payout_date: "2026-12-18" },
      { id: uuid(164), job_id: uuid(199), amount: -200, currency: "kr", category: "correction", tax_treatment: "gross_taxable", description: "Retting", payout_date: "2026-12-20" },
      {
        id: uuid(165),
        job_id: shop,
        amount: 400,
        currency: "kr",
        category: "retro_pay",
        tax_treatment: "gross_taxable",
        description: "Etterbetaling",
        payout_date: "2026-12-20",
        deleted_at: "2026-12-01T10:00:00.000Z",
      },
      { id: uuid(166), job_id: cafe, amount: 50, currency: "$", category: "bonus", tax_treatment: "gross_taxable", description: "Tips", payout_date: "2026-12-20" },
      { id: uuid(167), job_id: warehouse, amount: 100, currency: "kr", category: "bonus", tax_treatment: "gross_taxable", description: "Bonus", payout_date: "2026-12-28" },
      { id: uuid(168), job_id: temp, amount: 80, currency: "kr", category: "bonus", tax_treatment: "gross_taxable", description: "Bonus", payout_date: "2026-12-15" },
      { id: uuid(169), job_id: shop, amount: 250, currency: "kr", category: "bonus", tax_treatment: "gross_taxable", description: "Bonus", payout_date: "2027-01-20" },
    ]),
    months: [
      { year: 2026, month: 9 },
      { year: 2026, month: 10 },
      { year: 2026, month: 11 },
      { year: 2026, month: 12 },
      { year: 2027, month: 1 },
      { year: 2027, month: 2 },
    ],
    statsMonths: [
      { year: 2026, month: 10 },
      { year: 2026, month: 11 },
      { year: 2026, month: 12 },
      { year: 2027, month: 1 },
    ],
    payoutMonths: [
      { year: 2026, month: 11 },
      { year: 2026, month: 12 },
      { year: 2027, month: 1 },
    ],
    adjustmentCases: [
      { tax: { enabled: true, percentage: 20 }, halfTaxMonth: 11, payoutMonth: 12 },
      { tax: { enabled: true, percentage: 140 }, halfTaxMonth: 12, payoutMonth: 12 },
      { tax: { enabled: false, percentage: 20 }, halfTaxMonth: 12, payoutMonth: 12 },
    ],
  };
}

/**
 * No payday or half-tax month on the account, an archived default job listed first, and only an
 * old wage snapshot saved before jobs existed.
 */
function archivedDefaultScenario(): Scenario {
  const archived = uuid(201);
  const kiosk = uuid(202);
  return {
    name: "account without payday, an archived default listed first and a snapshot without a job",
    user_settings: { theme: "system" },
    jobs: stored([
      { id: archived, name: "Arkiv", currency: "kr", is_default: true, sort_order: 0, archived_at: "2026-05-01T08:00:00.000Z" },
      { id: kiosk, name: "Kiosk", currency: "€", is_default: false, sort_order: 1 },
    ]),
    wage_snapshots: stored([
      { id: uuid(211), hourly_wage: 160, supplements: { rules: [] }, tax_enabled: true, tax_percentage: 25, break_threshold_hours: 4 },
    ]),
    user_shifts: stored([
      { id: uuid(221), job_id: kiosk, shift_date: "2026-11-12", start_time: "10:00", end_time: "18:00" },
      { id: uuid(222), job_id: kiosk, shift_date: "2026-12-02", start_time: "10:00", end_time: "18:00" },
      { id: uuid(223), job_id: kiosk, shift_date: "2026-12-16", start_time: "22:00", end_time: "02:00" },
      { id: uuid(224), shift_date: "2026-12-12", start_time: "09:00", end_time: "15:00" },
    ]),
    recurring_shifts: [],
    payroll_adjustments: stored([
      { id: uuid(231), amount: 75, currency: "€", category: "other", tax_treatment: "net_manual", description: "Uten jobb", payout_date: "2026-12-01" },
      { id: uuid(232), job_id: kiosk, amount: 120, currency: "€", category: "bonus", tax_treatment: "gross_taxable", description: "Nyttår", payout_date: "2027-01-01" },
      { id: uuid(233), job_id: kiosk, amount: 60, currency: "€", category: "bonus", tax_treatment: "gross_taxable", description: "Desember", payout_date: "2026-12-31" },
    ]),
    months: [
      { year: 2026, month: 10 },
      { year: 2026, month: 11 },
      { year: 2026, month: 12 },
      { year: 2027, month: 1 },
    ],
    statsMonths: [{ year: 2026, month: 12 }],
    payoutMonths: [{ year: 2026, month: 12 }],
    adjustmentCases: [{ tax: { enabled: true, percentage: 25 }, halfTaxMonth: 1, payoutMonth: 1 }],
  };
}

/**
 * Weekly overtime across the spring-forward and fall-back Sundays, where the week ends. Overtime
 * follows the shift's own date and clock times, so these Sundays count like any other.
 */
function daylightSavingScenario(): Scenario {
  const job = uuid(301);
  const sundayEvening: OvertimeConfig["rules"] = [
    { days: [1, 2, 3, 4, 5, 6], appliesOnHolidays: false, from: "00:00", to: "24:00", percent: 50 },
    { days: [7], appliesOnHolidays: true, from: "00:00", to: "21:00", percent: 100 },
    { days: [7], appliesOnHolidays: true, from: "21:00", to: "24:00", percent: 150 },
    { days: [1, 2, 3, 4, 5, 6, 7], appliesOnHolidays: true, from: "00:00", to: "24:00", percent: 100 },
  ];
  const shift = (n: number, date: string, start: string, end: string) => ({
    id: uuid(n),
    job_id: job,
    shift_date: date,
    start_time: start,
    end_time: end,
  });
  return {
    name: "overtime weeks ending on the daylight saving Sundays",
    user_settings: { theme: "system", payroll_day: 25 },
    jobs: stored([{ id: job, name: "Sykehus", currency: "kr", is_default: true, sort_order: 0 }]),
    wage_snapshots: stored([
      {
        id: uuid(311),
        job_id: job,
        hourly_wage: 100,
        supplements: { rules: [] },
        overtime: { enabled: true, weeklyThresholdHours: 9, rules: sundayEvening },
        tax_enabled: true,
        tax_percentage: 20,
        break_enabled: false,
      },
    ]),
    user_shifts: stored([
      shift(321, "2026-03-28", "12:00", "20:00"),
      shift(322, "2026-03-29", "00:00", "06:00"),
      shift(323, "2026-03-29", "20:00", "02:00"),
      shift(324, "2026-03-30", "08:00", "16:00"),
      shift(325, "2026-10-24", "12:00", "20:00"),
      shift(326, "2026-10-25", "00:00", "06:00"),
      shift(327, "2026-10-25", "20:00", "02:00"),
      shift(328, "2026-10-26", "08:00", "16:00"),
    ]),
    recurring_shifts: [],
    payroll_adjustments: [],
    months: [
      { year: 2026, month: 3 },
      { year: 2026, month: 10 },
    ],
    statsMonths: [],
    payoutMonths: [],
    adjustmentCases: [],
  };
}

/**
 * Sunday 18:00-02:00 on the two days the clocks change in Norway, with a weekly limit of 4 hours.
 * Each is six hours of Sunday, with 22:00-24:00 as overtime at 100%, and two ordinary hours of
 * Monday's new week, and pays 2000. Monday 08:00-12:00 then reaches the limit at 10:00 and pays
 * 1200, which shows that Monday's week holds 00:00-02:00 and nothing else of the Sunday shift.
 */
function clockChangeSundayScenario(): Scenario {
  const job = uuid(1601);
  const always: OvertimeConfig["rules"] = [
    { days: [1, 2, 3, 4, 5, 6, 7], appliesOnHolidays: false, from: "00:00", to: "24:00", percent: 100 },
    { days: [1, 2, 3, 4, 5, 6, 7], appliesOnHolidays: true, from: "00:00", to: "24:00", percent: 100 },
  ];
  return {
    name: "the Sundays the clocks change count like any other Sunday",
    user_settings: { theme: "system", payroll_day: 25 },
    jobs: stored([{ id: job, name: "Kveldsvakt", currency: "kr", is_default: true, sort_order: 0 }]),
    wage_snapshots: stored([
      {
        id: uuid(1611),
        job_id: job,
        hourly_wage: 200,
        supplements: { rules: [] },
        overtime: { enabled: true, weeklyThresholdHours: 4, rules: always },
        tax_enabled: false,
        break_enabled: false,
      },
    ]),
    user_shifts: stored([
      { id: uuid(1621), job_id: job, shift_date: "2026-03-29", start_time: "18:00", end_time: "02:00" },
      { id: uuid(1622), job_id: job, shift_date: "2026-10-25", start_time: "18:00", end_time: "02:00" },
      { id: uuid(1623), job_id: job, shift_date: "2026-03-30", start_time: "08:00", end_time: "12:00" },
      { id: uuid(1624), job_id: job, shift_date: "2026-10-26", start_time: "08:00", end_time: "12:00" },
    ]),
    recurring_shifts: [],
    payroll_adjustments: [],
    months: [
      { year: 2026, month: 3 },
      { year: 2026, month: 10 },
    ],
    statsMonths: [],
    payoutMonths: [],
    adjustmentCases: [],
  };
}

/**
 * Clock times as older rows can hold them: with seconds, with a UTC offset, or with one hour digit.
 * Both engines read the hour and the two minute digits and ignore the rest. "7:5" and "24:30" are
 * no times, so those shifts pay nothing and such a pause is dropped.
 */
export function storedTimeFormatsScenario(): Scenario {
  const job = uuid(1701);
  const stored_ = (time: string) => time as HHMM;
  const shift = (n: number, date: string, start: string, end: string, extra: Partial<PayShiftRow> = {}) => ({
    id: uuid(n),
    job_id: job,
    shift_date: date,
    start_time: start,
    end_time: end,
    ...extra,
  });
  return {
    name: "stored times with seconds, an offset or one hour digit",
    user_settings: { theme: "system", payroll_day: 25 },
    jobs: stored([{ id: job, name: "Arkiv", currency: "kr", is_default: true, sort_order: 0 }]),
    wage_snapshots: stored([
      {
        id: uuid(1711),
        job_id: job,
        hourly_wage: 200,
        // 50 kr from 18:00 to 06:00.
        supplements: { rules: [{ days: [1, 2, 3, 4, 5, 6, 7], from: stored_("18:00:00"), to: stored_("6:00"), rate: 50 }] },
        overtime: {
          enabled: true,
          weeklyThresholdHours: 30,
          rules: [
            { days: [1, 2, 3, 4, 5, 6, 7], appliesOnHolidays: false, from: stored_("0:00"), to: stored_("24:00:00"), percent: 50 },
            { days: [1, 2, 3, 4, 5, 6, 7], appliesOnHolidays: true, from: stored_("00:00:00+01"), to: stored_("24:00"), percent: 100 },
          ],
        },
        tax_enabled: false,
        break_enabled: false,
      },
    ]),
    user_shifts: stored([
      // Three 8-hour days.
      shift(1721, "2026-09-07", "08:00:00", "16:00:00"),
      shift(1722, "2026-09-08", "08:00:00+02", "16:00:00+02"),
      shift(1723, "2026-09-09", "9:00", "17:00:00-05"),
      // No time, so no hours.
      shift(1724, "2026-09-10", "7:5", "15:00"),
      // 16:00 to midnight. The week reaches 30 hours at 22:00, so the last two hours are overtime.
      shift(1725, "2026-09-10", "16:00", "24:00:00"),
      // Two pauses of 30 minutes. The third is no time and is dropped.
      shift(1726, "2026-09-14", "08:00", "16:00", {
        custom_pause_windows: {
          windows: [
            { start: stored_("9:00"), end: stored_("9:30") },
            { start: stored_("12:00:00"), end: stored_("12:30:00+02") },
            { start: stored_("7:5"), end: stored_("8:30") },
          ],
        },
      }),
      // The only pause is no time, so nothing is deducted.
      shift(1727, "2026-09-15", "08:00", "16:00", {
        custom_pause_windows: { windows: [{ start: stored_("8:5"), end: stored_("9:00") }] },
      }),
      // Past 24:00 is no time.
      shift(1728, "2026-09-16", "16:00", "24:30"),
    ]),
    recurring_shifts: stored([
      {
        id: uuid(1741),
        job_id: job,
        start_time: "9:00:00",
        end_time: "13:00:00+02",
        repeat_interval_weeks: 0,
        selected_days: { "4": "2026-09-17" },
        end_condition: { type: "end_date" as const, date: "2026-09-24" },
        exclusions: [],
        // 17 September loses half an hour. 24 September has 25 kr an hour of its own.
        date_specific_pause_windows: { "2026-09-17": { windows: [{ start: stored_("10:00:00"), end: stored_("10:30") }] } },
        date_specific_supplements: {
          "2026-09-24": { rules: [{ from: stored_("9:00"), to: stored_("13:00:00"), rate: 25, isCustom: true }] },
        },
      },
    ]),
    payroll_adjustments: [],
    months: [{ year: 2026, month: 9 }],
    statsMonths: [],
    payoutMonths: [],
    adjustmentCases: [],
  };
}

/** A default job without snapshots of its own takes the first snapshot of any job. */
function otherJobSnapshotScenario(): Scenario {
  const fresh = uuid(401);
  const other = uuid(402);
  return {
    name: "a default job without snapshots borrows another job's",
    user_settings: { theme: "system", payroll_day: 10, currency: "kr" },
    jobs: stored([
      { id: fresh, name: "Ny", currency: "kr", is_default: true, sort_order: 0 },
      { id: other, name: "Annen", currency: "kr", is_default: false, sort_order: 1 },
    ]),
    wage_snapshots: stored([
      { id: uuid(411), job_id: other, hourly_wage: 250, supplements: { rules: [] }, tax_enabled: true, tax_percentage: 20, break_enabled: false },
    ]),
    user_shifts: stored([
      { id: uuid(421), job_id: fresh, shift_date: "2026-11-24", start_time: "09:00", end_time: "17:00" },
      { id: uuid(422), job_id: fresh, shift_date: "2026-12-08", start_time: "09:00", end_time: "17:00" },
    ]),
    recurring_shifts: [],
    payroll_adjustments: [],
    months: [
      { year: 2026, month: 11 },
      { year: 2026, month: 12 },
    ],
    statsMonths: [{ year: 2026, month: 12 }],
    payoutMonths: [],
    adjustmentCases: [],
  };
}

/** A proportional break moves supplement edges off whole minutes, here next to the overtime threshold. */
function fractionalMinuteScenario(): Scenario {
  const warehouse = uuid(601);
  const office = uuid(602);
  const breakRules = { break_enabled: true, break_method: "proportional" };
  return {
    name: "a proportional break leaves fractional minutes",
    user_settings: { theme: "system", payroll_day: 20 },
    jobs: stored([
      { id: warehouse, name: "Lager", currency: "kr", is_default: true, sort_order: 0 },
      { id: office, name: "Kontor", currency: "kr", is_default: false, sort_order: 1 },
    ]),
    wage_snapshots: stored([
      {
        id: uuid(611),
        job_id: warehouse,
        hourly_wage: 150,
        supplements: {
          rules: [
            { days: [1, 2, 3, 4, 5], from: "18:00", to: "22:00", rate: 30 },
            { days: [6, 7], from: "00:00", to: "24:00", rate: 60 },
          ],
        },
        overtime: { ...overtimeLikeTariff, weeklyThresholdHours: 8, retainSupplements: false, baseRate: 300 },
        tax_enabled: false,
        ...breakRules,
        break_threshold_hours: 4,
        break_deduction_minutes: 45,
      },
      {
        id: uuid(612),
        job_id: office,
        hourly_wage: 200.5,
        supplements: { rules: [{ days: [1, 2, 3, 4, 5], from: "18:00", to: "22:00", rate: 30 }] },
        tax_enabled: false,
        ...breakRules,
        break_threshold_hours: 5.5,
        break_deduction_minutes: 30,
      },
    ]),
    user_shifts: stored([
      { id: uuid(621), job_id: office, shift_date: "2026-12-25", start_time: "09:15", end_time: "19:00" },
      { id: uuid(622), job_id: warehouse, shift_date: "2027-01-04", start_time: "14:30", end_time: "21:00" },
      { id: uuid(623), job_id: warehouse, shift_date: "2027-01-07", start_time: "07:15", end_time: "12:00" },
    ]),
    recurring_shifts: [],
    payroll_adjustments: [],
    months: [
      { year: 2026, month: 12 },
      { year: 2027, month: 1 },
    ],
    statsMonths: [],
    payoutMonths: [],
    adjustmentCases: [],
  };
}

/**
 * A retail agreement with the employer's own night pay on top, and breaks at a fixed time after
 * the shift starts: across supplement edges, midnight, the overtime threshold, a manual break,
 * a shift too short for the offset and a snapshot without an offset.
 */
function fixedBreakScenario(): Scenario {
  const shop = uuid(701);
  const warehouse = uuid(702);
  const retail: SupplementRule[] = [
    { days: [1, 2, 3, 4, 5], from: "18:00", to: "21:00", rate: 22 },
    { days: [1, 2, 3, 4, 5], from: "21:00", to: "24:00", rate: 45 },
    { days: [6], from: "13:00", to: "15:00", rate: 45 },
    { days: [6], from: "15:00", to: "18:00", rate: 55 },
    { days: [6], from: "18:00", to: "24:00", rate: 110 },
    { days: [7], from: "00:00", to: "24:00", rate: 115 },
  ];
  const localNight: SupplementRule = { days: [1, 2, 3, 4, 5, 6, 7], from: "00:00", to: "06:00", rate: 110, origin: "local" };
  const localOnTop: SupplementRule = { ...localNight, stackingGroup: `add-on:${uuid(703)}` };
  const retailOvertime: OvertimeConfig = {
    enabled: true,
    weeklyThresholdHours: 37.5,
    retainSupplements: false,
    rules: [
      { days: [1, 2, 3, 4, 5, 6], appliesOnHolidays: false, from: "00:00", to: "08:00", percent: 100 },
      { days: [1, 2, 3, 4, 5, 6], appliesOnHolidays: false, from: "08:00", to: "21:00", percent: 50 },
      { days: [1, 2, 3, 4, 5, 6], appliesOnHolidays: false, from: "21:00", to: "24:00", percent: 100 },
      { days: [7], appliesOnHolidays: false, from: "00:00", to: "24:00", percent: 100 },
      { days: [1, 2, 3, 4, 5, 6, 7], appliesOnHolidays: true, from: "00:00", to: "24:00", percent: 100 },
    ],
  };
  const fixed = (offset: number | null, threshold: number) => ({
    break_enabled: true,
    break_method: "fixed_offset" as const,
    break_offset_minutes: offset,
    break_threshold_hours: threshold,
    break_deduction_minutes: 30,
  });
  const shift = (n: number, job: string, date: string, start: string, end: string, extra: Partial<PayShiftRow> = {}) => ({
    id: uuid(n),
    job_id: job,
    shift_date: date,
    start_time: start,
    end_time: end,
    ...extra,
  });
  return {
    name: "local supplements and breaks at a fixed time",
    user_settings: { theme: "system", payroll_day: 20 },
    jobs: stored([
      { id: shop, name: "Butikk", currency: "kr", is_default: true, sort_order: 0 },
      { id: warehouse, name: "Lager", currency: "kr", is_default: false, sort_order: 1 },
    ]),
    wage_snapshots: stored([
      {
        id: uuid(711),
        job_id: shop,
        hourly_wage: 195.04,
        tariff_type_id: "hk_retail",
        wage_level: 1,
        supplements: { rules: [...retail, localNight] },
        overtime: retailOvertime,
        tax_enabled: true,
        tax_percentage: 30,
        ...fixed(120, 5.5),
      },
      {
        id: uuid(712),
        job_id: shop,
        from_date: "2027-01-01",
        hourly_wage: 195.04,
        tariff_type_id: "hk_retail",
        wage_level: 1,
        supplements: { rules: [...retail, localOnTop] },
        overtime: retailOvertime,
        tax_enabled: true,
        tax_percentage: 30,
        ...fixed(210, 5.5),
      },
      {
        id: uuid(713),
        job_id: warehouse,
        hourly_wage: 180,
        supplements: { rules: [{ days: [1, 2, 3, 4, 5], from: "18:00", to: "22:00", rate: 30 }] },
        tax_enabled: false,
        ...fixed(210, 3),
      },
      {
        id: uuid(714),
        job_id: warehouse,
        from_date: "2026-12-20",
        hourly_wage: 180,
        supplements: { rules: [] },
        tax_enabled: false,
        ...fixed(null, 3),
      },
    ]),
    user_shifts: stored([
      // Break 17:00-17:30, before the evening supplement starts.
      shift(721, shop, "2026-12-07", "15:00", "23:00"),
      // Break 18:30-19:00 removes 22 kr minutes, not the 45 kr ones at the end.
      shift(722, shop, "2026-12-08", "16:30", "00:30"),
      // A manual break replaces the fixed one.
      shift(723, shop, "2026-12-09", "09:00", "17:00", { custom_pause_windows: { windows: [{ start: "12:00", end: "12:30" }] } }),
      // Break 00:00-00:30 on Saturday, inside the local night rule.
      shift(724, shop, "2026-12-11", "22:00", "06:00"),
      // Four hours, under the threshold, so no break.
      shift(725, shop, "2026-12-12", "10:00", "14:00"),
      // Break 14:00-14:30 on Sunday, after the week passes 37.5 hours.
      shift(726, shop, "2026-12-13", "12:00", "18:00"),
      // From 2027 the night rule adds on top on Sunday, and the break starts after 3.5 hours.
      shift(727, shop, "2027-01-02", "23:00", "07:00"),
      // 3.5 hours: the break would end after the shift, so it ends with the shift at 19:30.
      shift(731, warehouse, "2026-12-15", "16:00", "19:30"),
      // Break 19:30-20:00 inside the evening supplement.
      shift(732, warehouse, "2026-12-16", "16:00", "22:00"),
      // No offset saved: the break ends with the shift.
      shift(733, warehouse, "2026-12-21", "08:00", "14:00"),
    ]),
    recurring_shifts: [],
    payroll_adjustments: [],
    months: [
      { year: 2026, month: 12 },
      { year: 2027, month: 1 },
    ],
    statsMonths: [],
    payoutMonths: [],
    adjustmentCases: [],
  };
}

/**
 * Four shifts from a reconciled payslip on the HK-Virke retail agreement, with the employer's own
 * 110 kr from 00:00 to 06:00. Every break starts 3.5 hours into the shift. One job places it with
 * a fixed-time break and the other with a manual break, and both must price the same.
 * pay-engine.test.ts checks the supplements against the payslip.
 */
export function payslipScenario(): Scenario {
  const fixedJob = uuid(801);
  const manualJob = uuid(802);
  const retail = agreement("hk_retail");
  const localNight: SupplementRule = { days: [1, 2, 3, 4, 5, 6, 7], from: "00:00", to: "06:00", rate: 110, origin: "local" };
  const snapshot = (id: number, job: string, method: "fixed_offset" | "proportional") => ({
    id: uuid(id),
    job_id: job,
    hourly_wage: 195.04,
    tariff_type_id: "hk_retail",
    wage_level: 1,
    supplements: { rules: [...retail.rules, localNight] },
    overtime: retail.overtime,
    tax_enabled: false,
    break_enabled: true,
    break_method: method,
    break_threshold_hours: 5.5,
    break_deduction_minutes: 30,
    ...(method === "fixed_offset" ? { break_offset_minutes: 210 } : {}),
  });
  const shifts = [
    { date: "2026-11-06", start: "16:00", end: "00:30", pause: ["19:30", "20:00"] },
    { date: "2026-11-13", start: "12:00", end: "20:00", pause: ["15:30", "16:00"] },
    { date: "2026-11-14", start: "16:00", end: "24:00", pause: ["19:30", "20:00"] },
    { date: "2026-11-15", start: "14:00", end: "20:00", pause: ["17:30", "18:00"] },
  ] as const;
  return {
    name: "payslip shifts with a break 3.5 hours in",
    user_settings: { theme: "system", payroll_day: 20 },
    jobs: stored([
      { id: fixedJob, name: "Butikk", currency: "kr", is_default: true, sort_order: 0 },
      { id: manualJob, name: "Butikk 2", currency: "kr", is_default: false, sort_order: 1 },
    ]),
    wage_snapshots: stored([snapshot(811, fixedJob, "fixed_offset"), snapshot(812, manualJob, "proportional")]),
    user_shifts: stored(
      shifts.flatMap((shift, index) => [
        { id: uuid(821 + index), job_id: fixedJob, shift_date: shift.date, start_time: shift.start, end_time: shift.end },
        {
          id: uuid(831 + index),
          job_id: manualJob,
          shift_date: shift.date,
          start_time: shift.start,
          end_time: shift.end,
          custom_pause_windows: { windows: [{ start: shift.pause[0], end: shift.pause[1] }] },
        },
      ]),
    ),
    recurring_shifts: [],
    payroll_adjustments: [],
    months: [{ year: 2026, month: 11 }],
    statsMonths: [],
    payoutMonths: [],
    adjustmentCases: [],
  };
}

/**
 * HK-Virke retail overtime after 9 hours in a calendar day or 37.5 hours in a week, with no minute
 * counted twice: two shifts on one day, a shift across midnight, a manual break and a week that
 * passes 37.5 ordinary hours. A second job's hours on the same day count only for that job.
 */
export function dailyOvertimeScenario(): Scenario {
  const shop = uuid(901);
  const cafe = uuid(902);
  const breakShop = uuid(903);
  const recurringOnly = uuid(904);
  const mixed = uuid(905);
  const retail = agreement("hk_retail");
  // An agreement whose daily rule is confirmed only from Wednesday 25 November.
  const fromWednesday = { ...retail.overtime, dailyThresholdHours: 9, dailyThresholdFrom: "2026-11-25" };
  const series = (n: number, job: string, anchors: Record<string, string>, end: string, exclusions: string[] = []) => ({
    id: uuid(n),
    job_id: job,
    start_time: "08:00:00+00",
    end_time: "18:00:00+00",
    repeat_interval_weeks: 0,
    selected_days: anchors,
    end_condition: { type: "end_date" as const, date: end },
    exclusions,
  });
  const shift = (n: number, job: string, date: string, start: string, end: string, extra: Partial<PayShiftRow> = {}) => ({
    id: uuid(n),
    job_id: job,
    shift_date: date,
    start_time: start,
    end_time: end,
    ...extra,
  });
  return {
    name: "overtime after 9 hours in a day",
    user_settings: { theme: "system", payroll_day: 20 },
    jobs: stored([
      { id: shop, name: "Butikk", currency: "kr", is_default: true, sort_order: 0 },
      { id: cafe, name: "Kafé", currency: "kr", is_default: false, sort_order: 1 },
      { id: breakShop, name: "Butikk med pause", currency: "kr", is_default: false, sort_order: 2 },
      { id: recurringOnly, name: "Renhold fast", currency: "kr", is_default: false, sort_order: 3 },
      { id: mixed, name: "Renhold", currency: "kr", is_default: false, sort_order: 4 },
    ]),
    wage_snapshots: stored([
      {
        id: uuid(911),
        job_id: shop,
        hourly_wage: 195.04,
        tariff_type_id: "hk_retail",
        wage_level: 1,
        supplements: { rules: retail.rules },
        overtime: retail.overtime,
        tax_enabled: false,
        break_enabled: false,
      },
      {
        id: uuid(912),
        job_id: cafe,
        hourly_wage: 180,
        supplements: { rules: [] },
        overtime: { ...retail.overtime, weeklyThresholdHours: 37.5 },
        tax_enabled: false,
        break_enabled: false,
      },
      {
        id: uuid(913),
        job_id: breakShop,
        hourly_wage: 195.04,
        tariff_type_id: "hk_retail",
        wage_level: 1,
        supplements: { rules: retail.rules },
        overtime: retail.overtime,
        tax_enabled: false,
        break_enabled: true,
        break_method: "proportional",
        break_threshold_hours: 5.5,
        break_deduction_minutes: 30,
      },
      ...[uuid(914), uuid(915)].map((id, index) => ({
        id,
        job_id: [recurringOnly, mixed][index]!,
        hourly_wage: 210,
        supplements: { rules: [] },
        overtime: fromWednesday,
        tax_enabled: false,
        break_enabled: false,
      })),
    ]),
    user_shifts: stored([
      // Mixed job, 10 hours a day: Monday before the daily rule's first day, Wednesday on it.
      shift(931, mixed, "2026-11-23", "08:00", "18:00"),
      shift(932, mixed, "2026-11-25", "08:00", "18:00"),
      // Monday: 10 hours, so 17:00-18:00 is overtime.
      shift(921, shop, "2026-11-09", "08:00", "18:00"),
      // The café's hours that day don't add to the shop's.
      shift(922, cafe, "2026-11-09", "19:00", "22:00"),
      // Tuesday: two shifts, 11 hours, so 18:00-20:00 is overtime.
      shift(923, shop, "2026-11-10", "06:00", "11:00"),
      shift(924, shop, "2026-11-10", "14:00", "20:00"),
      // Wednesday 18:00 to Thursday 04:00: 6 hours on Wednesday and 4 on Thursday.
      shift(925, shop, "2026-11-11", "18:00", "04:00"),
      // Thursday reaches 9 hours at 13:00.
      shift(926, shop, "2026-11-12", "08:00", "16:00"),
      // Friday: 9.5 hours after the break. The week reaches 37.5 ordinary hours at 13:00.
      shift(927, shop, "2026-11-13", "08:00", "18:00", { custom_pause_windows: { windows: [{ start: "11:00", end: "11:30" }] } }),
      // 10 paid hours after a proportional break. Float residue leaves the day just under 9 hours.
      shift(928, breakShop, "2026-11-18", "11:40", "22:10"),
    ]),
    recurring_shifts: stored([
      // Tuesdays until 8 December, without 24 November.
      series(941, recurringOnly, { "2": "2026-11-17" }, "2026-12-08", ["2026-11-24"]),
      // Fridays 20 and 27 November.
      series(942, mixed, { "5": "2026-11-20" }, "2026-11-27"),
    ]),
    payroll_adjustments: [],
    months: [{ year: 2026, month: 11 }, { year: 2026, month: 12 }],
    statsMonths: [],
    payoutMonths: [],
    adjustmentCases: [],
  };
}

/** No wage snapshots at all: the built-in hourly rate and supplements, no tax. */
function noSnapshotScenario(): Scenario {
  const job = uuid(501);
  const shift = (n: number, date: string, start: string, end: string, extra: Partial<PayShiftRow> = {}) => ({
    id: uuid(n),
    job_id: job,
    shift_date: date,
    start_time: start,
    end_time: end,
    ...extra,
  });
  return {
    name: "no wage snapshots",
    user_settings: { theme: "system", payroll_day: 12 },
    jobs: stored([{ id: job, name: "Første", currency: "kr", is_default: true, sort_order: 0 }]),
    wage_snapshots: [],
    user_shifts: stored([
      shift(521, "2026-11-23", "08:00", "16:00"),
      shift(522, "2026-11-24", "17:00", "23:00"),
      shift(523, "2026-11-28", "12:00", "20:00"),
      shift(524, "2026-11-29", "10:00", "16:00"),
      shift(525, "2026-12-01", "16:00", "20:00", { job_id: null }),
      shift(526, "2026-12-25", "10:00", "16:00"),
      shift(527, "2026-12-26", "20:00", "04:00"),
    ]),
    recurring_shifts: [],
    payroll_adjustments: stored([
      { id: uuid(531), amount: 500, currency: "kr", category: "bonus", tax_treatment: "gross_taxable", description: "Bonus", payout_date: "2026-12-11" },
    ]),
    months: [
      { year: 2026, month: 10 },
      { year: 2026, month: 11 },
      { year: 2026, month: 12 },
      { year: 2027, month: 1 },
    ],
    statsMonths: [{ year: 2026, month: 12 }],
    payoutMonths: [{ year: 2026, month: 12 }],
    adjustmentCases: [],
  };
}

/** Shifts whose rows or total come out a cent off when half-cents or an own-wage addition are rounded apart. */
export function roundingScenario(): Scenario {
  const halfCent = uuid(1301);
  const addition = uuid(1302);
  const overtime = uuid(1303);
  const allDay = (percent: number) =>
    [false, true].map((appliesOnHolidays) => ({ days: [1, 2, 3, 4, 5, 6, 7], appliesOnHolidays, from: "00:00", to: "24:00", percent }));
  const evening: SupplementRule[] = [
    { days: [1, 2, 3, 4, 5], from: "18:00", to: "21:00", rate: 22 },
    { days: [1, 2, 3, 4, 5], from: "21:00", to: "24:00", rate: 45 },
  ];
  const breaks = { break_enabled: true, break_threshold_hours: 5.5, break_deduction_minutes: 30 };
  return {
    name: "totals on half a cent and rows that add up",
    user_settings: { theme: "system", payroll_day: 20 },
    jobs: stored([
      { id: halfCent, name: "Halvøre", currency: "kr", is_default: true, sort_order: 0 },
      { id: addition, name: "Tillegg", currency: "kr", is_default: false, sort_order: 1 },
      { id: overtime, name: "Overtid", currency: "kr", is_default: false, sort_order: 2 },
    ]),
    wage_snapshots: stored([
      {
        id: uuid(1311),
        job_id: halfCent,
        hourly_wage: 219.26,
        supplements: { rules: [] },
        overtime: { enabled: true, weeklyThresholdHours: 37.5, rules: allDay(50) },
        tax_enabled: false,
        ...breaks,
        break_method: "end_of_shift",
      },
      {
        id: uuid(1312),
        job_id: addition,
        hourly_wage: 213.55,
        wage_addition: 18.51,
        supplements: { rules: evening },
        tax_enabled: false,
        ...breaks,
        break_method: "proportional",
      },
      {
        id: uuid(1313),
        job_id: overtime,
        hourly_wage: 200,
        supplements: { rules: evening },
        overtime: { enabled: true, weeklyThresholdHours: 4, rules: allDay(50) },
        tax_enabled: false,
        ...breaks,
        break_method: "fixed_offset",
        break_offset_minutes: 120,
      },
    ]),
    user_shifts: stored([
      // 17.25 paid hours at 219.26 is 3782.235.
      { id: uuid(1321), job_id: halfCent, shift_date: "2026-12-22", start_time: "06:15", end_time: "24:00" },
      { id: uuid(1322), job_id: addition, shift_date: "2026-12-16", start_time: "09:30", end_time: "18:15" },
      // Break 18:00-18:30, then overtime from 20:30.
      { id: uuid(1323), job_id: overtime, shift_date: "2026-12-17", start_time: "16:00", end_time: "24:00" },
    ]),
    recurring_shifts: [],
    payroll_adjustments: [],
    months: [{ year: 2026, month: 12 }],
    statsMonths: [],
    payoutMonths: [],
    adjustmentCases: [],
  };
}

const sameMonth = (a: YearMonth, b: YearMonth) => a.year === b.year && a.month === b.month;

function shiftVector(shift: PricedShift, excluded: Set<string>) {
  return {
    id: shift.shift.id,
    jobId: shift.shift.job_id ?? null,
    shiftDate: shift.shift.shift_date,
    startTime: shift.shift.start_time,
    endTime: shift.shift.end_time,
    recurringId: shift.shift.recurring_id ?? null,
    durationHours: shift.computed.durationHours,
    paidHours: shift.computed.paidHours,
    basePay: shift.computed.basePay,
    supplementPay: shift.computed.supplementPay,
    gross: shift.computed.gross,
    overtimeMinutes: shift.computed.overtimeMinutes,
    preOvertimeGross: shift.computed.preOvertimeGross ?? null,
    excluded: excluded.has(shift.shift.id),
    taxEnabled: shift.taxEnabled,
    taxPercentage: shift.taxPercentage,
    effectiveTaxPercentage: shiftEffectiveTaxPercentage(shift),
    halfTaxApplied: shift.calculationContext?.halfTaxApplied ?? false,
    scheduledPayoutDate: shift.calculationContext?.scheduledPayoutDate ?? null,
    wageSnapshotId: shift.calculationContext?.wageSnapshotId ?? null,
    taxSnapshotId: shift.calculationContext?.taxSnapshotId ?? null,
    netPay: shiftNetPay(shift),
    taxAmount: shiftTaxAmount(shift),
    ...displayRowsVector(shift),
  };
}

const rowVector = (row: SupplementSegment) =>
  ({ fromMin: row.fromMin, toMin: row.toMin, rate: row.rate, hours: row.hours, isOvertime: row.isOvertime, group: row.group });

/** The rows the shift details and payout sheets list: one per supplement, and what a break took from each. */
function displayRowsVector(shift: PricedShift) {
  const deducted = shift.computed.breakAudit.deductedHours > 0;
  const parts = breakDeductionBreakdown(shift)?.parts ?? [];
  return {
    supplementRows: groupedSupplementSegments(deducted ? preBreakWagePeriods(shift) : classifiedWagePeriods(shift)).map(rowVector),
    breakRows: parts.map((part) => ({ kind: part.kind, hours: part.hours, amount: part.amount, row: part.segment ? rowVector(part.segment) : null })),
  };
}

function selectionVector(selection: PayoutSelection) {
  return {
    payoutYear: selection.payoutYear,
    payoutMonth: selection.payoutMonth,
    payoutDate: selection.payoutDate,
    jobIds: selection.jobIds,
    windows: Object.fromEntries(
      Object.entries(selection.windowsByJobId).map(([jobId, window]) => [
        jobId,
        { start: window.start, end: window.end, payoutDate: window.payoutDate },
      ]),
    ),
  };
}

function variantVector(variant: PayoutCardVariant) {
  return {
    id: variant.id,
    jobName: variant.jobName,
    jobIds: variant.jobIds,
    currency: variant.currency,
    payoutDate: variant.payoutDate,
    gross: variant.gross,
    net: variant.net,
    tax: variant.tax,
    taxEnabled: variant.taxEnabled,
    hasPayrollAdjustments: variant.hasPayrollAdjustments,
    breakdowns: variant.breakdowns.map((breakdown) => ({
      jobId: breakdown.jobId,
      gross: breakdown.gross,
      net: breakdown.net,
      tax: breakdown.tax,
      taxEnabled: breakdown.taxEnabled,
      shiftTotals: breakdown.shiftTotals,
      adjustmentTotals: breakdown.adjustmentTotals,
      adjustmentIds: breakdown.adjustments.map((adjustment) => adjustment.id),
      earningsPeriodStart: breakdown.earningsPeriodStart,
      earningsPeriodEnd: breakdown.earningsPeriodEnd,
      payoutTax: breakdown.payoutTaxSettings,
    })),
  };
}

function scenarioVector(scenario: Scenario, now: Date) {
  const input: PayrollInput = {
    settings: scenario.user_settings,
    jobs: scenario.jobs,
    snapshots: scenario.wage_snapshots,
    shifts: scenario.user_shifts,
    recurring: scenario.recurring_shifts,
  };
  const settings = scenario.user_settings;
  const halfTaxMonth = settings.half_tax_month ?? null;
  const fallbackCurrency = settings.currency ?? "kr";
  const liveJobs = scenario.jobs.filter((job) => job.deleted_at == null);
  const priced = scenario.months.map((ym) => ({ ym, shifts: computeShiftsForMonth(input, ym.year, ym.month, TIME_ZONE) }));
  const shiftsIn = (ym: YearMonth) => {
    const found = priced.find((month) => sameMonth(month.ym, ym));
    if (found === undefined) throw new Error(`${scenario.name}: ${ym.year}-${ym.month} is not priced`);
    return found.shifts;
  };

  return {
    name: scenario.name,
    // Rows in the shape the app pulls them from sync.
    settings: { user_id: USER_ID, ...settings, updated_at: STORED_AT, revision: 1 },
    jobs: scenario.jobs,
    snapshots: scenario.wage_snapshots,
    shifts: scenario.user_shifts,
    recurring: scenario.recurring_shifts,
    adjustments: scenario.payroll_adjustments,
    months: priced.map(({ ym, shifts }) => {
      const excluded = analyzeShiftConflicts(shifts).excludedIds;
      const aggregate = resolveJobCurrencyAggregate(shifts, liveJobs, fallbackCurrency, now, TIME_ZONE);
      return {
        year: ym.year,
        month: ym.month,
        shifts: shifts.map((shift) => shiftVector(shift, excluded)),
        totals: summarizeShiftTotals(shifts, { halfTaxMonth, earningsMonth: ym.month, now, timeZone: TIME_ZONE }),
        aggregate: {
          primary: aggregate.primary,
          secondaryKeys: aggregate.secondary.map((entry) => entry.key),
          hasMixedCurrency: aggregate.hasMixedCurrency,
        },
      };
    }),
    stats: scenario.statsMonths.map((ym) => {
      const previous = previousYearMonth(ym);
      const yearShifts = priced
        .filter((month) => month.ym.year === ym.year)
        .flatMap((month) => partitionConflicts(month.shifts).includedShifts);
      const options = { halfTaxMonth, currentMonth: ym.month, previousMonth: previous.month, now, timeZone: TIME_ZONE };
      const stats = monthStats({
        monthShifts: shiftsIn(ym),
        previousMonthShifts: shiftsIn(previous),
        yearShifts,
        snapshots: scenario.wage_snapshots,
        settings,
        jobs: liveJobs,
        year: ym.year,
        month: ym.month,
        now,
        timeZone: TIME_ZONE,
      });
      return {
        year: ym.year,
        month: ym.month,
        primaryCurrency: stats.aggregate.primary.currency,
        primaryJobId: stats.aggregate.primary.jobId,
        plannedShiftCount: stats.aggregate.primary.plannedShiftCount,
        totals: stats.totals,
        totalHours: stats.totalHours,
        shiftCount: stats.shiftCount,
        tax: stats.tax,
        earnedSoFar: stats.earnedSoFar,
        percentageChange: stats.percentageChange,
        homePercentageChange: monthlyEarningsChange(shiftsIn(ym), shiftsIn(previous), liveJobs, fallbackCurrency, options),
      };
    }),
    payoutCards: scenario.payoutMonths.map((displayYM) => {
      const pool = [
        previousYearMonth(previousYearMonth(displayYM)),
        previousYearMonth(displayYM),
        displayYM,
        nextYearMonth(displayYM),
      ].flatMap(shiftsIn);
      const fallbackPayrollDay = settings.payroll_day ?? 1;
      const today = zonedISODate(now, TIME_ZONE);
      const isViewingCurrentMonth = today.slice(0, 7) === `${displayYM.year}-${String(displayYM.month).padStart(2, "0")}`;
      const sortedJobs = sortedPayrollSelectionJobs(liveJobs, displayYM, fallbackPayrollDay);
      const selections = payoutSelections({ displayYM, jobs: sortedJobs, fallbackPayrollDay, today, isViewingCurrentMonth });
      const cardInput = {
        shifts: pool,
        adjustments: scenario.payroll_adjustments,
        snapshots: scenario.wage_snapshots,
        settings,
        jobs: liveJobs,
        displayYM,
        now,
        timeZone: TIME_ZONE,
      };
      return {
        displayYear: displayYM.year,
        displayMonth: displayYM.month,
        sortedJobIds: sortedJobs.map((job) => job.id),
        selections: selections.map(selectionVector),
        previousPassedSelections: previousPassedSelections({ displayYM, jobs: sortedJobs, fallbackPayrollDay, today }).map(
          selectionVector,
        ),
        previousPayoutStartDate:
          selections[0] === undefined ? null : previousPayoutStartDate(selections[0], sortedJobs, fallbackPayrollDay),
        variants: payoutCardVariants(cardInput).map(variantVector),
        previousVariants: payoutCardVariants(cardInput, "previousPassed").map(variantVector),
      };
    }),
    adjustmentTotals: scenario.adjustmentCases.map((adjustmentCase) => ({
      ...adjustmentCase,
      totals: payrollAdjustmentTotals(
        scenario.payroll_adjustments,
        () => adjustmentCase.tax,
        adjustmentCase.halfTaxMonth,
        adjustmentCase.payoutMonth,
        liveJobs,
      ),
    })),
  };
}

/** A rule with the same start and end covers a whole day, the way people saved all-day supplements. */
function wholeDayRuleScenario(): Scenario {
  const job = uuid(1001);
  return {
    name: "a rule that starts and ends at the same time covers the whole day",
    user_settings: { theme: "system", payroll_day: 20 },
    jobs: stored([{ id: job, name: "Bemanning", currency: "kr", is_default: true, sort_order: 0 }]),
    wage_snapshots: stored([
      {
        id: uuid(1011),
        job_id: job,
        hourly_wage: 220,
        supplements: {
          rules: [
            { days: [1, 2, 3, 4, 5, 6, 7], from: "17:00", to: "21:00", rate: 60 },
            { days: [6, 7], from: "00:00", to: "00:00", rate: 70 },
            { days: [1, 2, 3, 4, 5], from: "06:00", to: "06:00", rate: 10, stackingGroup: "add-on:day" },
          ],
        },
        tax_enabled: false,
        break_enabled: false,
      },
    ]),
    user_shifts: stored([
      // Friday night into Saturday: the weekend rule starts at midnight.
      { id: uuid(1021), job_id: job, shift_date: "2026-12-04", start_time: "22:00", end_time: "02:00" },
      { id: uuid(1022), job_id: job, shift_date: "2026-12-05", start_time: "10:00", end_time: "20:00" },
      // Monday from 05:00: the 06:00-06:00 add-on starts at 06:00 and Sunday's carries none.
      { id: uuid(1023), job_id: job, shift_date: "2026-12-07", start_time: "05:00", end_time: "09:00" },
    ]),
    recurring_shifts: [],
    payroll_adjustments: [],
    months: [{ year: 2026, month: 12 }],
    statsMonths: [],
    payoutMonths: [],
    adjustmentCases: [],
  };
}

/**
 * Supplements that overlap: an all-day top-up on top of HK retail's evening rates, with a fixed
 * break and a week that runs into overtime that keeps the supplements, and a KS shift where the
 * weekend and evening groups add up. Each supplement keeps its own row.
 */
function stackedSupplementsScenario(): Scenario {
  const shop = uuid(1101);
  const ward = uuid(1102);
  const retail = agreement("hk_retail");
  const ks = agreement("ks_ch4_355");
  const topUp: SupplementRule = {
    days: [1, 2, 3, 4, 5, 6, 7], from: "00:00", to: "24:00", rate: 18.5, stackingGroup: "add-on:top-up", origin: "local",
  };
  const week = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];
  return {
    name: "each supplement keeps its own row when supplements overlap",
    user_settings: { theme: "system", payroll_day: 20 },
    jobs: stored([
      { id: shop, name: "Butikk", currency: "kr", is_default: true, sort_order: 0 },
      { id: ward, name: "Avdeling", currency: "kr", is_default: false, sort_order: 1 },
    ]),
    wage_snapshots: stored([
      {
        id: uuid(1111),
        job_id: shop,
        hourly_wage: 271.64,
        wage_level: 6,
        tariff_type_id: "hk_retail",
        supplements: { rules: [...retail.rules, topUp] },
        overtime: { ...retail.overtime, retainSupplements: true },
        tax_enabled: false,
        break_enabled: true,
        break_method: "fixed_offset",
        break_threshold_hours: 5.5,
        break_deduction_minutes: 30,
        break_offset_minutes: 150,
      },
      {
        id: uuid(1112),
        job_id: ward,
        hourly_wage: 250,
        tariff_type_id: "ks_ch4_355",
        supplements: { rules: ks.rules },
        overtime: ks.overtime,
        tax_enabled: false,
        break_enabled: false,
      },
    ]),
    user_shifts: stored([
      ...week.map((date, index) => ({ id: uuid(1121 + index), job_id: shop, shift_date: date, start_time: "15:00", end_time: "24:00" })),
      { id: uuid(1131), job_id: shop, shift_date: "2026-12-12", start_time: "12:00", end_time: "20:00" },
      { id: uuid(1132), job_id: ward, shift_date: "2026-12-12", start_time: "14:00", end_time: "23:00" },
    ]),
    recurring_shifts: [],
    payroll_adjustments: [],
    months: [{ year: 2026, month: 12 }],
    statsMonths: [],
    payoutMonths: [],
    adjustmentCases: [],
  };
}

function wageAdditionScenario(): Scenario {
  const shop = uuid(1201);
  const ward = uuid(1202);
  const retail = agreement("hk_retail");
  const ks = agreement("ks_ch4_355");
  const week = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];
  return {
    name: "an own-wage addition shows as its own supplement and keeps gross",
    user_settings: { theme: "system", payroll_day: 20 },
    jobs: stored([
      { id: shop, name: "Butikk", currency: "kr", is_default: true, sort_order: 0 },
      { id: ward, name: "Avdeling", currency: "kr", is_default: false, sort_order: 1 },
    ]),
    wage_snapshots: stored([
      {
        id: uuid(1211),
        job_id: shop,
        hourly_wage: 290.14,
        wage_addition: 18.5,
        wage_level: 6,
        tariff_type_id: "hk_retail",
        supplements: { rules: retail.rules },
        overtime: { ...retail.overtime, retainSupplements: true },
        tax_enabled: false,
        break_enabled: true,
        break_method: "fixed_offset",
        break_threshold_hours: 5.5,
        break_deduction_minutes: 30,
        break_offset_minutes: 150,
      },
      {
        id: uuid(1212),
        job_id: ward,
        hourly_wage: 240,
        wage_addition: -10,
        tariff_type_id: "ks_ch4_355",
        supplements: { rules: ks.rules },
        overtime: ks.overtime,
        tax_enabled: false,
        break_enabled: false,
      },
    ]),
    user_shifts: stored([
      ...week.map((date, index) => ({ id: uuid(1221 + index), job_id: shop, shift_date: date, start_time: "15:00", end_time: "24:00" })),
      { id: uuid(1231), job_id: shop, shift_date: "2026-12-12", start_time: "12:00", end_time: "20:00" },
      { id: uuid(1232), job_id: ward, shift_date: "2026-12-12", start_time: "14:00", end_time: "23:00" },
    ]),
    recurring_shifts: [],
    payroll_adjustments: [],
    months: [{ year: 2026, month: 12 }],
    statsMonths: [],
    payoutMonths: [],
    adjustmentCases: [],
  };
}

/** Retail over Christmas: eves after 13:15, red days on a weekday and a Saturday, and overtime on both. */
function retailHolidayScenario(): Scenario {
  const shop = uuid(1301);
  const retail = agreement("hk_retail");
  return {
    name: "retail pays 100% after 13:15 on the eves and the Sunday rate on red days",
    user_settings: { theme: "system", payroll_day: 20 },
    jobs: stored([{ id: shop, name: "Butikk", currency: "kr", is_default: true, sort_order: 0 }]),
    wage_snapshots: stored([
      {
        id: uuid(1311),
        job_id: shop,
        hourly_wage: 195.04,
        wage_level: 1,
        tariff_type_id: "hk_retail",
        supplements: { rules: retail.rules },
        overtime: { ...retail.overtime, followsAgreement: true },
        tax_enabled: false,
        break_enabled: false,
      },
    ]),
    user_shifts: stored([
      // The tenth hour is overtime at 100%, like the ordinary hours after 13:15.
      { id: uuid(1321), job_id: shop, shift_date: "2026-12-24", start_time: "06:00", end_time: "16:00" },
      { id: uuid(1322), job_id: shop, shift_date: "2026-12-25", start_time: "08:00", end_time: "20:00" },
      { id: uuid(1323), job_id: shop, shift_date: "2026-12-26", start_time: "10:00", end_time: "18:00" },
      // New Year's Eve into New Year's Day.
      { id: uuid(1324), job_id: shop, shift_date: "2026-12-31", start_time: "20:00", end_time: "03:00" },
    ]),
    recurring_shifts: [],
    payroll_adjustments: [],
    months: [{ year: 2026, month: 12 }],
    statsMonths: [],
    payoutMonths: [],
    adjustmentCases: [],
  };
}

export function buildPayEngineVectors() {
  const now = new Date(NOW);
  return {
    timeZone: TIME_ZONE,
    now: NOW,
    limits: PAY_LIMITS,
    scenarios: [
      shopScenario(),
      archivedDefaultScenario(),
      daylightSavingScenario(),
      clockChangeSundayScenario(),
      storedTimeFormatsScenario(),
      otherJobSnapshotScenario(),
      noSnapshotScenario(),
      fractionalMinuteScenario(),
      fixedBreakScenario(),
      payslipScenario(),
      dailyOvertimeScenario(),
      wholeDayRuleScenario(),
      stackedSupplementsScenario(),
      wageAdditionScenario(),
      retailHolidayScenario(),
      roundingScenario(),
    ].map((scenario) => scenarioVector(scenario, now)),
  };
}

if (import.meta.main) {
  await Bun.write(PAY_ENGINE_VECTORS_PATH, `${JSON.stringify(buildPayEngineVectors(), null, 2)}\n`);
  console.log(`Wrote ${PAY_ENGINE_VECTORS_PATH.pathname}`);
}
