import type { PricedShift } from "./engine";
import type { PayAdjustmentRow, PayJobRow } from "./rows";
import { dashboardSnapshotsForJob, snapshotForDate } from "./snapshots";
import { adjustPayoutTax, netAmount, type PayoutTaxSettings, resolveHalfTaxMonth } from "./tax";
import type { WageSnapshot } from "./types";

// Payroll adjustments on a payout. Port of PayrollAdjustmentCalculator and the tax closures the
// Home payout card passes it (DashboardViewModel+Loading.swift, payrollTaxSettings).

export type PayrollAdjustmentTotals = { gross: number; net: number; taxEnabled: boolean };

/**
 * Gross and net of the live adjustments, unrounded. Only `gross_taxable` adjustments are taxed,
 * with half tax from the adjustment's job (the default job when it has none).
 */
export function payrollAdjustmentTotals(
  adjustments: PayAdjustmentRow[],
  taxSettingsFor: (adjustment: PayAdjustmentRow) => PayoutTaxSettings,
  halfTaxMonth: number | null,
  payoutMonth: number,
  jobs: PayJobRow[] = [],
): PayrollAdjustmentTotals {
  return adjustments
    .filter((adjustment) => adjustment.deleted_at == null)
    .reduce<PayrollAdjustmentTotals>(
      (totals, adjustment) => {
        const settings = taxSettingsFor(adjustment);
        const jobId = adjustment.job_id ?? null;
        const job =
          jobId !== null ? jobs.find((candidate) => candidate.id === jobId) : jobs.find((candidate) => candidate.is_default);
        const taxed = adjustment.tax_treatment === "gross_taxable";
        const net = taxed
          ? netAmount(adjustPayoutTax(settings, payoutMonth, resolveHalfTaxMonth(job, halfTaxMonth)), adjustment.amount)
          : adjustment.amount;
        return {
          gross: totals.gross + adjustment.amount,
          net: totals.net + net,
          taxEnabled: totals.taxEnabled || (taxed && settings.enabled),
        };
      },
      { gross: 0, net: 0, taxEnabled: false },
    );
}

/**
 * A payout's tax rate: the first taxed shift's saved rate, else the snapshot on `fallbackDate` in
 * the job's scope.
 */
export function payrollTaxSettingsFromShifts(
  shifts: PricedShift[],
  fallbackDate: string,
  snapshots: WageSnapshot[],
  jobs: PayJobRow[],
  jobId: string | null,
): PayoutTaxSettings {
  const taxed = shifts.find((shift) => shift.taxEnabled);
  if (taxed !== undefined) return { enabled: true, percentage: taxed.taxPercentage };
  const snapshot = snapshotForDate(fallbackDate, dashboardSnapshotsForJob(jobId, snapshots, jobs));
  return { enabled: snapshot?.tax_enabled ?? false, percentage: snapshot?.tax_percentage ?? 0 };
}

/**
 * An adjustment's tax rate on a payout card: the snapshot on its payout date in the card's job
 * scope, else `fallback`.
 */
export function payrollTaxSettingsForAdjustment(
  adjustment: PayAdjustmentRow,
  fallback: PayoutTaxSettings,
  snapshots: WageSnapshot[],
  jobs: PayJobRow[],
  jobId: string | null,
  defaultJobId: string | null,
): PayoutTaxSettings {
  const scoped = dashboardSnapshotsForJob(jobId ?? adjustment.job_id ?? defaultJobId, snapshots, jobs);
  const snapshot = snapshotForDate(adjustment.payout_date, scoped);
  return snapshot === null ? fallback : { enabled: snapshot.tax_enabled, percentage: snapshot.tax_percentage };
}
