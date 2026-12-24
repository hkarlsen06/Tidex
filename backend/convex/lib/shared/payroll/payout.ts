import {
  type PayrollAdjustmentTotals,
  payrollAdjustmentTotals,
  payrollTaxSettingsForAdjustment,
  payrollTaxSettingsFromShifts,
} from "./adjustments";
import { addDays, formatYMD, isValidISODate, nextYearMonth, previousYearMonth, type YearMonth, zonedISODate } from "./dates";
import type { PricedShift } from "./engine";
import { adjustedPayoutDate, payoutScheduleFor, payWindowForDate, payWindowsPaidInMonth, type PayWindow } from "./payPeriod";
import type { PayAdjustmentRow, PayJobRow, PaySettingsRow, PaySnapshotRow } from "./rows";
import { toWageSnapshot } from "./snapshots";
import { adjustPayoutTax, type PayoutTaxSettings } from "./tax";
import { type ShiftTotals, summarizeShiftTotals } from "./totals";

// Which payout the Home payout card shows, and its totals. Port of DashboardPayrollSelector,
// DashboardPayrollAdjustmentFilter (DashboardPayrollCard.swift) and buildPayrollCardVariants
// (DashboardViewModel+Payroll.swift).

/** A payday change can leave a month without a payout, so the next payout can be up to three months out. */
export const MONTHS_SEARCHED_FOR_NEXT_PAYOUT = 3;

export type PayoutSelection = {
  /** Month of the nominal payday. Adjustments and half tax follow it. */
  payoutYear: number;
  payoutMonth: number;
  /** The payday moved off weekends, Mondays and holidays. */
  payoutDate: string;
  jobIds: string[];
  /** The pay window each job is paid for on `payoutDate`. */
  windowsByJobId: Record<string, PayWindow>;
};

type Candidate = { job: PayJobRow; window: PayWindow; payoutDate: string };

/** The payday a window is paid on, moved back to the closest Tuesday to Friday that is not a holiday. */
export function adjustedPayday(window: PayWindow): string {
  return adjustedPayoutDate(window.payoutDate);
}

function payoutCandidates(payoutYM: YearMonth, jobs: PayJobRow[], fallbackPayrollDay: number): Candidate[] {
  return jobs.flatMap((job) =>
    payWindowsPaidInMonth(payoutScheduleFor(job, fallbackPayrollDay), payoutYM.year, payoutYM.month).map((window) => ({
      job,
      window,
      payoutDate: adjustedPayday(window),
    })),
  );
}

function earlier(a: Candidate, b: Candidate): boolean {
  if (a.payoutDate !== b.payoutDate) return a.payoutDate < b.payoutDate;
  if (a.job.sort_order !== b.job.sort_order) return a.job.sort_order < b.job.sort_order;
  return a.job.name.localeCompare(b.job.name) < 0;
}

/** Two windows of one job paid on the same day after a payday change are back to back, so the payout covers both. */
function joined(first: PayWindow, second: PayWindow): PayWindow {
  const payoutDate = first.payoutDate < second.payoutDate ? first.payoutDate : second.payoutDate;
  return {
    start: first.start < second.start ? first.start : second.start,
    end: first.end > second.end ? first.end : second.end,
    payoutDate,
    payoutMonth: Number(payoutDate.slice(5, 7)),
  };
}

function makeSelections(payoutYM: YearMonth, candidates: Candidate[]): PayoutSelection[] {
  let remaining = candidates;
  const selections: PayoutSelection[] = [];
  while (remaining.length > 0) {
    let first = remaining[0]!;
    for (const candidate of remaining) if (earlier(candidate, first)) first = candidate;
    const sameDay = remaining.filter((candidate) => candidate.payoutDate === first.payoutDate);
    const windowsByJobId: Record<string, PayWindow> = {};
    for (const { job, window } of sameDay) {
      const existing = windowsByJobId[job.id];
      windowsByJobId[job.id] = existing === undefined ? window : joined(existing, window);
    }
    selections.push({
      payoutYear: payoutYM.year,
      payoutMonth: payoutYM.month,
      payoutDate: first.payoutDate,
      jobIds: [...new Set(sameDay.map((candidate) => candidate.job.id))],
      windowsByJobId,
    });
    remaining = remaining.filter((candidate) => candidate.payoutDate !== first.payoutDate);
  }
  return selections;
}

export type PayoutSelectionInput = {
  displayYM: YearMonth;
  jobs: PayJobRow[];
  fallbackPayrollDay: number;
  /** The user's local date. */
  today: string;
};

/**
 * The payouts of the displayed month, earliest first. For the current month these are the ones
 * still to come, or the next month with one.
 */
export function payoutSelections(input: PayoutSelectionInput & { isViewingCurrentMonth: boolean }): PayoutSelection[] {
  const { displayYM, jobs, fallbackPayrollDay, today } = input;
  if (jobs.length === 0) return [];
  if (!input.isViewingCurrentMonth) {
    return makeSelections(displayYM, payoutCandidates(displayYM, jobs, fallbackPayrollDay));
  }
  let payoutYM = displayYM;
  for (let month = 0; month <= MONTHS_SEARCHED_FOR_NEXT_PAYOUT; month++) {
    if (month > 0) payoutYM = nextYearMonth(payoutYM);
    const upcoming = payoutCandidates(payoutYM, jobs, fallbackPayrollDay).filter((c) => c.payoutDate >= today);
    if (upcoming.length > 0) return makeSelections(payoutYM, upcoming);
  }
  return [];
}

/** The payouts in the months after `displayYM`, soonest first. */
export function laterPayoutSelections({ displayYM, jobs, fallbackPayrollDay }: Omit<PayoutSelectionInput, "today">): PayoutSelection[] {
  const selections: PayoutSelection[] = [];
  let payoutYM = displayYM;
  for (let month = 0; month < MONTHS_SEARCHED_FOR_NEXT_PAYOUT; month++) {
    payoutYM = nextYearMonth(payoutYM);
    selections.push(...makeSelections(payoutYM, payoutCandidates(payoutYM, jobs, fallbackPayrollDay)));
  }
  return selections;
}

/** This month's payouts already paid, latest first. */
export function previousPassedSelections(input: PayoutSelectionInput): PayoutSelection[] {
  return makeSelections(
    input.displayYM,
    payoutCandidates(input.displayYM, input.jobs, input.fallbackPayrollDay).filter((c) => c.payoutDate < input.today),
  ).reverse();
}

/** The earliest previous payday among the selected jobs. Progress toward the selected payout starts here. */
export function previousPayoutStartDate(
  selection: PayoutSelection,
  jobs: PayJobRow[],
  fallbackPayrollDay: number,
): string | null {
  const dates = jobs.flatMap((job) => {
    const window = selection.windowsByJobId[job.id];
    if (window === undefined) return [];
    const previous = payWindowForDate(payoutScheduleFor(job, fallbackPayrollDay), addDays(window.start, -1));
    return previous === undefined ? [] : [adjustedPayday(previous)];
  });
  return dates.length === 0 ? null : dates.reduce((min, date) => (date < min ? date : min));
}

/**
 * An adjustment belongs to the payout in its month. When the job has several paydays that month,
 * it goes to the first payday on or after its date, else the last one.
 */
export function adjustmentMatchesPayout(
  adjustment: Pick<PayAdjustmentRow, "payout_date">,
  payoutDate: string,
  jobPayoutDatesInMonth: string[] = [],
): boolean {
  if (adjustment.payout_date.slice(0, 7) !== payoutDate.slice(0, 7)) return false;
  if (!isValidISODate(adjustment.payout_date)) return true;
  const paydays = [...jobPayoutDatesInMonth].sort();
  if (paydays.length <= 1) return true;
  const target = paydays.find((day) => day >= adjustment.payout_date) ?? paydays.at(-1);
  return target === payoutDate;
}

/** Jobs in payout order for the month: payday, then sort order, then name. */
export function sortedPayrollSelectionJobs(
  jobs: PayJobRow[],
  displayYM: YearMonth,
  fallbackPayrollDay: number,
): PayJobRow[] {
  const payday = (job: PayJobRow) => {
    const day = Math.min(Math.max(job.payroll_day ?? fallbackPayrollDay, 1), daysIn(displayYM));
    return adjustedPayoutDate(formatYMD(displayYM.year, displayYM.month, day));
  };
  return [...jobs].sort((a, b) => {
    const left = payday(a);
    const right = payday(b);
    if (left !== right) return left < right ? -1 : 1;
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
    return a.name.localeCompare(b.name);
  });
}

function daysIn({ year, month }: YearMonth): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export type PayoutCardBreakdown = {
  jobId: string;
  jobName: string;
  colorHex: string | null;
  currency: string;
  payoutDate: string;
  /** Shift pay plus adjustments. */
  gross: number;
  /** Null when neither shifts nor adjustments have tax. */
  net: number | null;
  tax: number | null;
  taxEnabled: boolean;
  shiftTotals: ShiftTotals;
  adjustmentTotals: PayrollAdjustmentTotals;
  adjustments: PayAdjustmentRow[];
  earningsPeriodStart: string;
  earningsPeriodEnd: string;
  /** The rate an added adjustment would be taxed at, with this payout's half tax. */
  payoutTaxSettings: PayoutTaxSettings;
};

export type PayoutCardVariant = {
  /** The job's id, or `payout-<date>` for a payout that combines jobs. */
  id: string;
  /** The job's name, or null for the card's default title. */
  jobName: string | null;
  colorHex: string | null;
  jobIds: string[];
  currency: string;
  payoutDate: string;
  gross: number;
  net: number | null;
  tax: number | null;
  taxEnabled: boolean;
  hasPayrollAdjustments: boolean;
  breakdowns: PayoutCardBreakdown[];
};

/** A workplace's part of a payout, with its totals per currency. */
export type PayoutCardCurrencyBreakdown = PayoutCardBreakdown & {
  /**
   * The job's currency first, with its shift pay and the adjustments in it, then each other
   * currency an adjustment was entered in. Amounts are never converted.
   */
  totalsByCurrency: PayoutCurrencyTotal[];
};

export type PayoutCardCurrencyVariant = Omit<PayoutCardVariant, "breakdowns"> & { breakdowns: PayoutCardCurrencyBreakdown[] };

export type PayoutCardInput = {
  /**
   * Priced shifts of the displayed month, the two months before it and the month after, each
   * priced with `computeShiftsForMonth`. A payout can pay any of them. For the current month, give
   * all `MONTHS_SEARCHED_FOR_NEXT_PAYOUT` months after it, or a later payout is missing shifts.
   */
  shifts: PricedShift[];
  adjustments: PayAdjustmentRow[];
  snapshots: PaySnapshotRow[];
  settings: PaySettingsRow | null;
  /** The jobs Home shows. */
  jobs: PayJobRow[];
  displayYM: YearMonth;
  now: Date;
  timeZone: string;
};

/**
 * The payout card for the displayed month: one variant per job paid on the first payout with pay
 * (for the current month, also one of the next three months),
 * merged into one when several jobs share it. `previousPassed` gives this month's payouts already
 * paid. An empty result means the card falls back to last month's totals.
 */
export function payoutCardVariants(
  input: PayoutCardInput,
  mode: "primary" | "previousPassed" = "primary",
): PayoutCardVariant[] {
  const defaultJobId = input.jobs.find((job) => job.is_default)?.id ?? null;
  // Swift drops a job whose pay adds up to zero across currencies.
  return buildPayoutCardVariants(input, mode, (variant) => variant.gross !== 0).map((built) => {
    const variant = withMainCurrencyTotals(built, defaultJobId);
    return { ...variant, breakdowns: variant.breakdowns.map(({ totalsByCurrency: _, ...breakdown }) => breakdown) };
  });
}

/**
 * A combined payout with the totals the Swift card shows: the jobs paid in the default job's
 * currency, or in the first job's when the default job is not on the payout. Jobs paid in another
 * currency count only in the breakdowns.
 */
function withMainCurrencyTotals(variant: PayoutCardCurrencyVariant, defaultJobId: string | null): PayoutCardCurrencyVariant {
  const main = variant.breakdowns.find((breakdown) => breakdown.jobId === defaultJobId) ?? variant.breakdowns[0];
  if (variant.jobIds.length < 2 || main === undefined) return variant;
  const paid = variant.breakdowns.filter((breakdown) => breakdown.currency === main.currency);
  const taxEnabled = paid.some((breakdown) => breakdown.taxEnabled);
  const gross = paid.reduce((sum, breakdown) => sum + breakdown.gross, 0);
  const net = paid.reduce((sum, breakdown) => sum + (breakdown.net ?? breakdown.gross), 0);
  return {
    ...variant,
    currency: main.currency,
    gross,
    net: taxEnabled ? net : null,
    tax: taxEnabled ? gross - net : null,
    taxEnabled,
  };
}

/**
 * payoutCardVariants with each workplace's totals per currency. A job is paid when any of its
 * currencies has pay, so 1000 kr and a -$1000 correction don't cancel out. Its own gross, net and
 * tax still add the currencies together, which the Swift card stopped doing for a payout that
 * combines jobs.
 */
export function payoutCardVariantsByCurrency(
  input: PayoutCardInput,
  mode: "primary" | "previousPassed" = "primary",
): PayoutCardCurrencyVariant[] {
  return buildPayoutCardVariants(input, mode, (variant) =>
    variant.breakdowns.some((breakdown) => breakdown.totalsByCurrency.some((total) => total.gross !== 0)),
  );
}

function buildPayoutCardVariants(
  input: PayoutCardInput,
  mode: "primary" | "previousPassed",
  isPayable: (variant: PayoutCardCurrencyVariant) => boolean,
): PayoutCardCurrencyVariant[] {
  const { settings, jobs, displayYM, now, timeZone } = input;
  if (settings === null || jobs.length === 0) return [];
  const fallbackPayrollDay = settings.payroll_day ?? 1;
  const defaultJobId = jobs.find((job) => job.is_default)?.id ?? null;
  const snapshots = input.snapshots.filter((row) => row.deleted_at == null).map(toWageSnapshot);
  const adjustments = input.adjustments
    .filter((adjustment) => adjustment.deleted_at == null)
    .sort((a, b) => (a.payout_date < b.payout_date ? -1 : a.payout_date > b.payout_date ? 1 : 0));
  const sortedJobs = sortedPayrollSelectionJobs(jobs, displayYM, fallbackPayrollDay);
  const today = zonedISODate(now, timeZone);
  const current = today.slice(0, 7) === formatYMD(displayYM.year, displayYM.month, 1).slice(0, 7);
  const selectionInput = { displayYM, jobs: sortedJobs, fallbackPayrollDay, today };
  const selections =
    mode === "primary"
      ? payoutSelections({ ...selectionInput, isViewingCurrentMonth: current })
      : current
        ? previousPassedSelections(selectionInput)
        : [];

  const jobVariants = (selection: PayoutSelection): PayoutCardCurrencyVariant[] => {
    const payoutYM = { year: selection.payoutYear, month: selection.payoutMonth };
    const monthKey = formatYMD(payoutYM.year, payoutYM.month, 1).slice(0, 7);
    const payoutAdjustments = adjustments.filter((adjustment) => adjustment.payout_date.slice(0, 7) === monthKey);
    const belongsTo = (jobId: string | null | undefined, job: PayJobRow) =>
      jobId == null ? job.id === defaultJobId : jobId === job.id;

    return sortedJobs.flatMap((job): PayoutCardCurrencyVariant[] => {
      const window = selection.windowsByJobId[job.id];
      if (window === undefined || !selection.jobIds.includes(job.id)) return [];
      const schedule = payoutScheduleFor(job, fallbackPayrollDay);
      const jobShifts = input.shifts.filter(
        (shift) =>
          window.start <= shift.shift.shift_date && shift.shift.shift_date <= window.end && belongsTo(shift.shift.job_id, job),
      );
      const shiftTotals = summarizeShiftTotals(jobShifts, {
        halfTaxMonth: job.half_tax_month ?? null,
        earningsMonth: previousYearMonth(payoutYM).month,
        now,
        timeZone,
      });
      const jobPaydays = payWindowsPaidInMonth(schedule, payoutYM.year, payoutYM.month).map(adjustedPayday);
      const jobAdjustments = payoutAdjustments.filter(
        (adjustment) =>
          adjustmentMatchesPayout(adjustment, selection.payoutDate, jobPaydays) && belongsTo(adjustment.job_id, job),
      );
      const fallbackTax = payrollTaxSettingsFromShifts(jobShifts, window.payoutDate, snapshots, jobs, job.id);
      const totalsOf = (adjustments: PayAdjustmentRow[]) =>
        payrollAdjustmentTotals(
          adjustments,
          (adjustment) => payrollTaxSettingsForAdjustment(adjustment, fallbackTax, snapshots, jobs, job.id, defaultJobId),
          settings.half_tax_month ?? null,
          selection.payoutMonth,
          jobs,
        );
      const adjustmentTotals = totalsOf(jobAdjustments);
      const shiftsTaxEnabled = jobShifts.some((shift) => shift.taxEnabled);
      const taxEnabled = shiftsTaxEnabled || adjustmentTotals.taxEnabled;
      const gross = shiftTotals.gross + adjustmentTotals.gross;
      const net = shiftTotals.net + adjustmentTotals.net;
      const currencies = [...new Set([job.currency, ...jobAdjustments.map((adjustment) => adjustment.currency)])];
      const totalsByCurrency = currencies.map((currency): PayoutCurrencyTotal => {
        const own = totalsOf(jobAdjustments.filter((adjustment) => adjustment.currency === currency));
        const shifts = currency === job.currency ? shiftTotals : { gross: 0, net: 0 };
        const enabled = (currency === job.currency && shiftsTaxEnabled) || own.taxEnabled;
        const currencyGross = shifts.gross + own.gross;
        const currencyNet = shifts.net + own.net;
        return {
          currency,
          gross: currencyGross,
          net: enabled ? currencyNet : null,
          tax: enabled ? currencyGross - currencyNet : null,
          taxEnabled: enabled,
        };
      });
      const breakdown: PayoutCardCurrencyBreakdown = {
        jobId: job.id,
        jobName: job.name,
        colorHex: job.color ?? null,
        currency: job.currency,
        payoutDate: selection.payoutDate,
        gross,
        net: taxEnabled ? net : null,
        tax: taxEnabled ? gross - net : null,
        taxEnabled,
        shiftTotals,
        adjustmentTotals,
        adjustments: jobAdjustments,
        earningsPeriodStart: window.start,
        earningsPeriodEnd: window.end,
        payoutTaxSettings: adjustPayoutTax(fallbackTax, selection.payoutMonth, job.half_tax_month ?? null),
        totalsByCurrency,
      };
      return [
        {
          id: job.id,
          jobName: job.name,
          colorHex: job.color ?? null,
          jobIds: [job.id],
          currency: job.currency,
          payoutDate: selection.payoutDate,
          gross,
          net: breakdown.net,
          tax: breakdown.tax,
          taxEnabled,
          hasPayrollAdjustments: jobAdjustments.length > 0,
          breakdowns: [breakdown],
        },
      ];
    });
  };

  const groups = selections.map(jobVariants);
  const firstPayable = (candidates: PayoutCardCurrencyVariant[][]) =>
    candidates.map((group) => group.filter(isPayable)).find((group) => group.length > 0);
  // A new job's first payday can come before it has earned anything. The card then shows the next
  // payout with money in it, even in a later month, and the empty payday only when there is none.
  const payable =
    firstPayable(groups) ??
    (mode === "primary" && current ? firstPayable(laterPayoutSelections(selectionInput).map(jobVariants)) : undefined);
  const chosen = payable ?? groups.find((group) => group.length > 0);
  if (chosen === undefined) return [];
  if (chosen.length === 1) {
    const only = chosen[0]!;
    return jobs.length <= 1 ? [{ ...only, jobName: null, colorHex: null }] : [only];
  }
  const taxEnabled = chosen.some((variant) => variant.taxEnabled);
  const gross = chosen.reduce((sum, variant) => sum + variant.gross, 0);
  const net = chosen.reduce((sum, variant) => sum + (variant.net ?? variant.gross), 0);
  const payoutDate = chosen[0]!.payoutDate;
  return [
    {
      id: `payout-${payoutDate}`,
      jobName: null,
      colorHex: null,
      jobIds: chosen.flatMap((variant) => variant.jobIds),
      currency: chosen[0]!.currency,
      payoutDate,
      gross,
      net: taxEnabled ? net : null,
      tax: taxEnabled ? gross - net : null,
      taxEnabled,
      hasPayrollAdjustments: chosen.some((variant) => variant.hasPayrollAdjustments),
      breakdowns: chosen.flatMap((variant) => variant.breakdowns),
    },
  ];
}

export type PayoutCurrencyTotal = {
  currency: string;
  gross: number;
  /** Null when no workplace in this currency has tax. */
  net: number | null;
  tax: number | null;
  taxEnabled: boolean;
};

/**
 * A payout's totals per currency, in the order of its workplaces. A combined variant's own
 * totals from payoutCardVariantsByCurrency add every workplace together, so they are wrong when
 * the currencies differ; show these instead. Amounts are never converted. An adjustment counts in
 * its own currency only in a variant from payoutCardVariantsByCurrency.
 */
export function payoutTotalsByCurrency(variant: PayoutCardVariant | PayoutCardCurrencyVariant): PayoutCurrencyTotal[] {
  const breakdowns: (PayoutCardBreakdown | PayoutCardCurrencyBreakdown)[] = variant.breakdowns;
  const parts: PayoutCurrencyTotal[] =
    breakdowns.length > 0
      ? breakdowns.flatMap((breakdown) => ("totalsByCurrency" in breakdown ? breakdown.totalsByCurrency : [breakdown]))
      : [variant];
  const totals = new Map<string, { gross: number; net: number; tax: number; taxEnabled: boolean }>();
  for (const part of parts) {
    const total = totals.get(part.currency) ?? { gross: 0, net: 0, tax: 0, taxEnabled: false };
    total.gross += part.gross;
    total.net += part.net ?? part.gross;
    total.tax += part.tax ?? 0;
    total.taxEnabled ||= part.taxEnabled;
    totals.set(part.currency, total);
  }
  return [...totals].map(([currency, total]) => ({
    currency,
    gross: total.gross,
    net: total.taxEnabled ? total.net : null,
    tax: total.taxEnabled ? total.tax : null,
    taxEnabled: total.taxEnabled,
  }));
}
