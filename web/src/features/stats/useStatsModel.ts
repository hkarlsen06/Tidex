import type { PayrollInput } from "@payroll";
import { useEffect, useMemo, useState } from "react";
import { useUserSettings } from "@/data/settings";
import { type JobRow, useJobs, useRecurringShifts, useShifts, useWageSnapshots } from "@/data/reads";
import { useSharedMonth } from "@/features/month/store";
import { browserTimeZone, useNow } from "./clock";
import { computeFullYear, computeStats, computeYearStats, filterPayrollInput, todayIn } from "./compute";
import { buildStatsLattice, type StatsLattice } from "./lattice";
import { statsPrefs, useStatsPrefs } from "./prefs";
import type { StatsData, YearStatsData } from "./types";
import { buildYearLattice, type YearLattice } from "./yearLattice";

export type StatsModel =
  | { kind: "loading" }
  /** No job with pay set up yet. */
  | { kind: "setup" }
  /** The user has no shifts at all. */
  | { kind: "firstShift"; jobs: JobRow[] }
  | { kind: "error"; retry: () => void; jobs: JobRow[] }
  | { kind: "ready"; jobs: JobRow[]; jobId: string | null; currency: string; page: MonthPage | YearPage };

export type MonthPage = { period: "month"; lattice: StatsLattice; stats: StatsData };
export type YearPage = { period: "year"; lattice: YearLattice; stats: YearStatsData };

/** Work setup is complete when the default job (else the first) has a base wage snapshot. */
function workSetupComplete(jobs: JobRow[], snapshots: { job_id?: string | null; from_date?: string | null; deleted_at?: string | null }[]) {
  const active = jobs.filter((job) => job.deleted_at == null && job.archived_at == null);
  const setupJob = active.find((job) => job.is_default) ?? active[0];
  return setupJob !== undefined && snapshots.some((s) => s.deleted_at == null && s.job_id === setupJob.id && s.from_date == null);
}

/** Everything the Stats screen shows, from the live rows and the shared month. */
export function useStatsModel(): StatsModel {
  const settings = useUserSettings();
  const jobs = useJobs();
  const snapshots = useWageSnapshots();
  const shifts = useShifts();
  const recurring = useRecurringShifts();
  const { year, month } = useSharedMonth();
  const { period, jobId: storedJob } = useStatsPrefs();
  const now = useNow();
  const timeZone = browserTimeZone();
  const [attempt, setAttempt] = useState(0);

  const loaded = settings !== undefined && jobs != null && snapshots != null && shifts != null && recurring != null;
  const nonDeletedJobs = useMemo(() => (jobs ?? []).filter((job) => job.deleted_at == null), [jobs]);
  const filterable = nonDeletedJobs.length > 1;
  const jobId = filterable && nonDeletedJobs.some((job) => job.id === storedJob) ? storedJob : null;
  // A filter on a job that is gone or no longer needed is dropped, like the iOS view model.
  useEffect(() => {
    if (loaded && storedJob !== null && jobId === null) statsPrefs.setJob(null);
  }, [loaded, storedJob, jobId]);

  const payroll = useMemo<PayrollInput | null>(
    () => (loaded ? ({ settings: settings ?? null, jobs: jobs!, snapshots: snapshots!, shifts: shifts!, recurring: recurring! } as PayrollInput) : null),
    [loaded, settings, jobs, snapshots, shifts, recurring],
  );
  const filtered = useMemo(() => (payroll ? filterPayrollInput(payroll, jobId) : null), [payroll, jobId]);
  const fullYear = useMemo(() => {
    if (!filtered) return null;
    try {
      return { value: computeFullYear(filtered, year, timeZone) };
    } catch (error) {
      return { error };
    }
    // `attempt` forces a recompute when the user presses "Try again".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, year, timeZone, attempt]);

  const today = todayIn(now, timeZone);
  const result = useMemo(() => {
    if (!filtered || !fullYear || "error" in fullYear || !fullYear.value) return null;
    try {
      if (period === "month") {
        const stats = computeStats({ payroll: filtered, fullYear: fullYear.value, year, month, jobId, now, timeZone });
        return { page: { period: "month", stats, lattice: buildStatsLattice(stats, today) } satisfies MonthPage };
      }
      const stats = computeYearStats({ payroll: filtered, fullYear: fullYear.value, year, jobId, now, timeZone });
      return { page: { period: "year", stats, lattice: buildYearLattice(stats, today) } satisfies YearPage };
    } catch (error) {
      return { error };
    }
    // `today` follows `now`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, fullYear, period, year, month, jobId, now, timeZone]);

  if (!loaded || !payroll) return { kind: "loading" };
  if (!workSetupComplete(payroll.jobs as JobRow[], payroll.snapshots)) return { kind: "setup" };
  const hasAnyShifts = payroll.shifts.some((s) => s.deleted_at == null) || payroll.recurring.some((r) => r.deleted_at == null);
  if (!hasAnyShifts) return { kind: "firstShift", jobs: nonDeletedJobs };
  if ((fullYear && "error" in fullYear) || (result && "error" in result)) {
    return { kind: "error", jobs: nonDeletedJobs, retry: () => setAttempt((n) => n + 1) };
  }
  if (!result || !("page" in result)) return { kind: "loading" };

  const selectedJob = jobId === null ? undefined : nonDeletedJobs.find((job) => job.id === jobId);
  const aggregate = result.page.stats.currencyAggregate;
  const currency = aggregate?.primary.currency ?? selectedJob?.currency ?? settings?.currency ?? "kr";
  return { kind: "ready", jobs: nonDeletedJobs, jobId, currency, page: result.page };
}
