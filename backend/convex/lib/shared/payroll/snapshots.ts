import type { PayJobRow, PaySettingsRow, PaySnapshotRow } from "./rows";
import type { BreakMethod, WageSnapshot } from "./types";

// Which wage snapshot prices a shift. Port of SharingComputeCore.makePayrollContext,
// snapshotsForJob and snapshotForDate in ios/Shared/SharingComputeCore.swift.

const BREAK_METHODS = new Set<BreakMethod>(["proportional", "base_only", "end_of_shift", "fixed_offset", "none"]);

/** A synced snapshot row with the app's defaults for missing settings. */
export function toWageSnapshot(row: PaySnapshotRow): WageSnapshot {
  const method = row.break_method as BreakMethod | null | undefined;
  return {
    id: row.id,
    user_id: row.user_id ?? "",
    job_id: row.job_id ?? null,
    from_date: row.from_date ?? null,
    hourly_wage: row.hourly_wage,
    ...(row.wage_addition == null ? {} : { wage_addition: row.wage_addition }),
    wage_level: row.wage_level ?? null,
    tariff_type_id: row.tariff_type_id ?? null,
    supplements: { rules: row.supplements?.rules ?? [] },
    overtime: row.overtime ?? null,
    tax_enabled: row.tax_enabled ?? false,
    tax_percentage: row.tax_percentage ?? 0,
    break_enabled: row.break_enabled ?? true,
    break_method: method != null && BREAK_METHODS.has(method) ? method : "proportional",
    break_threshold_hours: row.break_threshold_hours ?? 5.5,
    break_deduction_minutes: row.break_deduction_minutes ?? 30,
    break_offset_minutes: row.break_offset_minutes ?? null,
  };
}

export type PayrollContext = {
  /** Payday for jobs without their own: the account's, else the 1st. */
  fallbackPayrollDay: number;
  fallbackHalfTaxMonth: number | null;
  /** Every passed job, archived ones included. The engine passes no deleted jobs, as the app prices a month. */
  jobsById: Map<string, PayJobRow>;
  defaultJobId: string | null;
  snapshotsByJobId: Map<string | null, WageSnapshot[]>;
  legacyNilJobSnapshots: WageSnapshot[];
  allSnapshots: WageSnapshot[];
};

export function makePayrollContext(
  settings: PaySettingsRow | null,
  snapshots: WageSnapshot[],
  jobs: PayJobRow[],
): PayrollContext {
  const active = jobs.filter((job) => job.deleted_at == null);
  const defaultJobId =
    active.find((job) => job.is_default && job.archived_at == null)?.id ??
    active.find((job) => job.is_default)?.id ??
    active[0]?.id ??
    jobs.find((job) => job.is_default && job.archived_at == null)?.id ??
    jobs.find((job) => job.is_default)?.id ??
    jobs[0]?.id ??
    null;
  const snapshotsByJobId = groupByJob(snapshots);
  return {
    fallbackPayrollDay: settings?.payroll_day ?? 1,
    fallbackHalfTaxMonth: settings?.half_tax_month ?? null,
    jobsById: new Map(jobs.map((job) => [job.id, job])),
    defaultJobId,
    snapshotsByJobId,
    legacyNilJobSnapshots: snapshotsByJobId.get(null) ?? [],
    allSnapshots: snapshots,
  };
}

function groupByJob(snapshots: WageSnapshot[]): Map<string | null, WageSnapshot[]> {
  const byJob = new Map<string | null, WageSnapshot[]>();
  for (const snapshot of snapshots) {
    const key = snapshot.job_id ?? null;
    byJob.set(key, [...(byJob.get(key) ?? []), snapshot]);
  }
  return byJob;
}

/** The job's snapshots, else the default job's, else snapshots without a job, else all of them. */
export function snapshotsForJob(jobId: string | null, context: PayrollContext): WageSnapshot[] {
  const legacyOrAll = context.legacyNilJobSnapshots.length > 0 ? context.legacyNilJobSnapshots : context.allSnapshots;
  if (jobId === null) return legacyOrAll;
  const own = context.snapshotsByJobId.get(jobId);
  if (own !== undefined && own.length > 0) return own;
  const fallback = context.defaultJobId === null ? undefined : context.snapshotsByJobId.get(context.defaultJobId);
  if (fallback !== undefined && fallback.length > 0) return fallback;
  return legacyOrAll;
}

/**
 * The newest snapshot starting on or before the date, else the first one without a start date.
 * Of several starting on the same day the last one wins.
 */
export function snapshotForDate<Snapshot extends { from_date?: string | null }>(
  dateISO: string,
  snapshots: Snapshot[],
): Snapshot | null {
  let baseline: Snapshot | null = null;
  let result: Snapshot | null = null;
  let latest = "";
  for (const snapshot of snapshots) {
    const from = snapshot.from_date;
    if (from == null) {
      baseline ??= snapshot;
      continue;
    }
    if (from <= dateISO && from >= latest) {
      result = snapshot;
      latest = from;
    }
  }
  return result ?? baseline;
}

/**
 * The scope the Home payout card reads tax from. Like `snapshotsForJob`, except the default job
 * is the first job marked default, archived or not.
 */
export function dashboardSnapshotsForJob(
  jobId: string | null,
  snapshots: WageSnapshot[],
  jobs: PayJobRow[],
): WageSnapshot[] {
  const byJob = groupByJob(snapshots);
  const legacy = byJob.get(null) ?? [];
  const legacyOrAll = legacy.length > 0 ? legacy : snapshots;
  if (jobId === null) return legacyOrAll;
  const own = byJob.get(jobId);
  if (own !== undefined && own.length > 0) return own;
  const defaultJobId = jobs.find((job) => job.is_default)?.id;
  const fallback = defaultJobId === undefined ? undefined : byJob.get(defaultJobId);
  if (fallback !== undefined && fallback.length > 0) return fallback;
  return legacyOrAll;
}
