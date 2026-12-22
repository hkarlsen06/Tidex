import { useMemo } from "react";
import { type JobRow, useJobs, useWageSnapshots } from "@/data/reads";
import { useUserSettings } from "@/data/settings";
import { DEFAULT_CURRENCY } from "@/ui";

/** Live jobs by id, and the currency a shift's pay is shown in (its job's, else the settings'). */
export function useJobLookup() {
  const jobs = useJobs();
  const settings = useUserSettings();
  return useMemo(() => {
    const byId = new Map<string, JobRow>((jobs ?? []).filter((job) => job.deleted_at == null).map((job) => [job.id, job]));
    const fallback = (settings as { currency?: string | null } | null | undefined)?.currency ?? DEFAULT_CURRENCY.value;
    return {
      byId,
      job: (id: string | null | undefined) => (id ? (byId.get(id) ?? null) : null),
      currency: (id: string | null | undefined) => (id ? byId.get(id)?.currency : undefined) ?? fallback,
      /** iOS shows the job badge only when the person has more than one live job. */
      showsJobBadge: [...byId.values()].filter((job) => job.archived_at == null).length > 1,
    };
  }, [jobs, settings]);
}

/** A job takes shifts once its base wage snapshot exists: JobPaySetupStatusService.configuredJobIds. */
export const configuredJobIds = (snapshots: readonly { job_id: string; from_date?: string | null; deleted_at?: unknown }[]) =>
  new Set(snapshots.filter((s) => s.deleted_at == null && s.from_date == null).map((s) => s.job_id));

/** The jobs a shift can move to: the active ones with pay set up, and always the one it has. */
export function useShiftJobs(currentId: string | null): JobRow[] {
  const jobs = useJobs();
  const snapshots = useWageSnapshots();
  return useMemo(() => {
    const configured = configuredJobIds(snapshots ?? []);
    return (jobs ?? []).filter((job) => job.id === currentId || (job.deleted_at == null && job.archived_at == null && configured.has(job.id)));
  }, [jobs, snapshots, currentId]);
}
