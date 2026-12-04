import { useMemo } from "react";
import { type JobRow, useJobs } from "@/data/reads";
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
