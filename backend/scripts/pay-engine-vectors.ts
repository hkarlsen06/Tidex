// Writes ios/TidexAppTests/Fixtures/PayEngineVectors.json: synced rows and what the shared pay
// engine (convex/lib/shared/payroll) computes from them. PayEngineVectorTests.swift runs the app's
// own pay code on the same rows and expects the same numbers, and pay-engine.test.ts keeps the
// file current. Rewrite it with `bun backend/scripts/pay-engine-vectors.ts`.

import {
  analyzeShiftConflicts,
  computeShiftsForMonth,
  monthlyEarningsChange,
  monthStats,
  nextYearMonth,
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
  resolveJobCurrencyAggregate,
  shiftEffectiveTaxPercentage,
  shiftNetPay,
  shiftTaxAmount,
  sortedPayrollSelectionJobs,
  summarizeShiftTotals,
  type YearMonth,
  zonedISODate,
} from "../convex/lib/shared/payroll";
import type { OvertimeConfig, SupplementRule } from "../convex/lib/shared/payroll/types";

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
  adjustmentCases: { tax: { enabled: boolean; percentage: number }; half_tax_month: number | null; payout_month: number }[];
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
      { tax: { enabled: true, percentage: 20 }, half_tax_month: 11, payout_month: 12 },
      { tax: { enabled: true, percentage: 140 }, half_tax_month: 12, payout_month: 12 },
      { tax: { enabled: false, percentage: 20 }, half_tax_month: 12, payout_month: 12 },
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
    adjustmentCases: [{ tax: { enabled: true, percentage: 25 }, half_tax_month: 1, payout_month: 1 }],
  };
}

/** Weekly overtime across the spring-forward and fall-back Sundays, where the week ends. */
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

const sameMonth = (a: YearMonth, b: YearMonth) => a.year === b.year && a.month === b.month;

function shiftVector(shift: PricedShift, excluded: Set<string>) {
  return {
    id: shift.shift.id,
    job_id: shift.shift.job_id ?? null,
    shift_date: shift.shift.shift_date,
    start_time: shift.shift.start_time,
    end_time: shift.shift.end_time,
    recurring_id: shift.shift.recurring_id ?? null,
    duration_hours: shift.computed.durationHours,
    paid_hours: shift.computed.paidHours,
    base_pay: shift.computed.basePay,
    supplement_pay: shift.computed.supplementPay,
    gross: shift.computed.gross,
    overtime_minutes: shift.computed.overtimeMinutes,
    pre_overtime_gross: shift.computed.preOvertimeGross ?? null,
    excluded: excluded.has(shift.shift.id),
    tax_enabled: shift.taxEnabled,
    tax_percentage: shift.taxPercentage,
    effective_tax_percentage: shiftEffectiveTaxPercentage(shift),
    half_tax_applied: shift.calculationContext?.halfTaxApplied ?? false,
    scheduled_payout_date: shift.calculationContext?.scheduledPayoutDate ?? null,
    wage_snapshot_id: shift.calculationContext?.wageSnapshotId ?? null,
    tax_snapshot_id: shift.calculationContext?.taxSnapshotId ?? null,
    net_pay: shiftNetPay(shift),
    tax_amount: shiftTaxAmount(shift),
  };
}

function selectionVector(selection: PayoutSelection) {
  return {
    payout_year: selection.payoutYear,
    payout_month: selection.payoutMonth,
    payout_date: selection.payoutDate,
    job_ids: selection.jobIds,
    windows: Object.fromEntries(
      Object.entries(selection.windowsByJobId).map(([jobId, window]) => [
        jobId,
        { start: window.start, end: window.end, payout_date: window.payoutDate },
      ]),
    ),
  };
}

function variantVector(variant: PayoutCardVariant) {
  return {
    id: variant.id,
    job_name: variant.jobName,
    job_ids: variant.jobIds,
    currency: variant.currency,
    payout_date: variant.payoutDate,
    gross: variant.gross,
    net: variant.net,
    tax: variant.tax,
    tax_enabled: variant.taxEnabled,
    has_payroll_adjustments: variant.hasPayrollAdjustments,
    breakdowns: variant.breakdowns.map((breakdown) => ({
      job_id: breakdown.jobId,
      gross: breakdown.gross,
      net: breakdown.net,
      tax: breakdown.tax,
      tax_enabled: breakdown.taxEnabled,
      shift_gross: breakdown.shiftTotals.gross,
      shift_net: breakdown.shiftTotals.net,
      adjustment_gross: breakdown.adjustmentTotals.gross,
      adjustment_net: breakdown.adjustmentTotals.net,
      adjustment_tax_enabled: breakdown.adjustmentTotals.taxEnabled,
      adjustment_ids: breakdown.adjustments.map((adjustment) => adjustment.id),
      earnings_period_start: breakdown.earningsPeriodStart,
      earnings_period_end: breakdown.earningsPeriodEnd,
      payout_tax_enabled: breakdown.payoutTaxSettings.enabled,
      payout_tax_percentage: breakdown.payoutTaxSettings.percentage,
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
    user_settings: { user_id: USER_ID, ...settings, updated_at: STORED_AT, revision: 1 },
    jobs: scenario.jobs,
    wage_snapshots: scenario.wage_snapshots,
    user_shifts: scenario.user_shifts,
    recurring_shifts: scenario.recurring_shifts,
    payroll_adjustments: scenario.payroll_adjustments,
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
          secondary_keys: aggregate.secondary.map((entry) => entry.key),
          has_mixed_currency: aggregate.hasMixedCurrency,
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
        primary_currency: stats.aggregate.primary.currency,
        primary_job_id: stats.aggregate.primary.jobId,
        planned_shift_count: stats.aggregate.primary.plannedShiftCount,
        totals: stats.totals,
        total_hours: stats.totalHours,
        shift_count: stats.shiftCount,
        tax_enabled: stats.tax.enabled,
        tax_percentage: stats.tax.percentage,
        earned_so_far: stats.earnedSoFar,
        percentage_change: stats.percentageChange,
        home_percentage_change: monthlyEarningsChange(shiftsIn(ym), shiftsIn(previous), liveJobs, fallbackCurrency, options),
      };
    }),
    payout_cards: scenario.payoutMonths.map((displayYM) => {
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
        display_year: displayYM.year,
        display_month: displayYM.month,
        sorted_job_ids: sortedJobs.map((job) => job.id),
        selections: selections.map(selectionVector),
        previous_passed_selections: previousPassedSelections({ displayYM, jobs: sortedJobs, fallbackPayrollDay, today }).map(
          selectionVector,
        ),
        previous_payout_start_date:
          selections[0] === undefined ? null : previousPayoutStartDate(selections[0], sortedJobs, fallbackPayrollDay),
        variants: payoutCardVariants(cardInput).map(variantVector),
        previous_variants: payoutCardVariants(cardInput, "previousPassed").map(variantVector),
      };
    }),
    adjustment_totals: scenario.adjustmentCases.map((adjustmentCase) => ({
      ...adjustmentCase,
      ...payrollAdjustmentTotals(
        scenario.payroll_adjustments,
        () => adjustmentCase.tax,
        adjustmentCase.half_tax_month,
        adjustmentCase.payout_month,
        liveJobs,
      ),
    })),
  };
}

export function buildPayEngineVectors() {
  const now = new Date(NOW);
  return {
    time_zone: TIME_ZONE,
    now: NOW,
    scenarios: [
      shopScenario(),
      archivedDefaultScenario(),
      daylightSavingScenario(),
      otherJobSnapshotScenario(),
      noSnapshotScenario(),
    ].map((scenario) =>
      scenarioVector(scenario, now),
    ),
  };
}

if (import.meta.main) {
  await Bun.write(PAY_ENGINE_VECTORS_PATH, `${JSON.stringify(buildPayEngineVectors(), null, 2)}\n`);
  console.log(`Wrote ${PAY_ENGINE_VECTORS_PATH.pathname}`);
}
