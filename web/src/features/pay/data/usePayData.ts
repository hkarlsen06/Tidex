import { payoutScheduleFor, zonedISODate } from "@payroll";
import { useMemo } from "react";
import { type JobRow, useJobs, useWageSnapshots, type WageSnapshotRow } from "@/data/reads";
import { useUserSettings } from "@/data/settings";

/** The browser's time zone, which plays the part of the iOS device zone. */
export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Today as yyyy-MM-dd in the browser's zone. */
export const todayISO = () => zonedISODate(new Date(), browserTimeZone());

export type PayData = {
  /** Live jobs, archived ones included, in the order the server returns them (sort_order, name). */
  jobs: JobRow[];
  activeJobs: JobRow[];
  archivedJobs: JobRow[];
  snapshots: WageSnapshotRow[];
  snapshotsFor: (jobId: string) => WageSnapshotRow[];
  /** A job is pay-configured once it has its baseline (undated) wage snapshot. */
  isConfigured: (jobId: string) => boolean;
  settings: ReturnType<typeof useUserSettings>;
  /** The account's payday, for jobs without their own (PaySettingsViewModel: job, then settings, then 15). */
  fallbackPayrollDay: number;
  /** user_settings.currency, else kr. */
  defaultCurrency: string;
  /** What Add job preselects: the default job's currency and payday, then the account's (SettingsView.refreshPayChooserDefaults). */
  newJob: { currency: string; payrollDay: number };
};

/** Everything the pay screens read, or undefined while loading. */
export function usePayData(): PayData | undefined {
  const jobs = useJobs();
  const snapshots = useWageSnapshots();
  const settings = useUserSettings();
  return useMemo(() => {
    if (jobs == null || snapshots == null || settings === undefined) return undefined;
    const live = jobs.filter((job) => job.deleted_at == null);
    const byJob = new Map<string, WageSnapshotRow[]>();
    for (const snapshot of snapshots) {
      if (snapshot.deleted_at != null || snapshot.job_id == null) continue;
      byJob.set(snapshot.job_id, [...(byJob.get(snapshot.job_id) ?? []), snapshot]);
    }
    const defaultJob = live.find((job) => job.is_default && job.archived_at == null);
    return {
      jobs: live,
      activeJobs: live.filter((job) => job.archived_at == null),
      archivedJobs: live.filter((job) => job.archived_at != null),
      snapshots,
      snapshotsFor: (jobId) => byJob.get(jobId) ?? [],
      isConfigured: (jobId) => (byJob.get(jobId) ?? []).some((s) => s.from_date == null),
      settings,
      fallbackPayrollDay: settings?.payroll_day ?? 15,
      defaultCurrency: settings?.currency || "kr",
      newJob: {
        currency: defaultJob?.currency || settings?.currency || "kr",
        payrollDay: defaultJob?.payroll_day ?? settings?.payroll_day ?? 15,
      },
    };
  }, [jobs, snapshots, settings]);
}

/** The job's payout schedule: its pay periods, payday and payday history. */
export function jobSchedule(job: JobRow, fallbackPayrollDay: number) {
  return payoutScheduleFor(job, fallbackPayrollDay);
}
