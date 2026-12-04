import { ChevronsUpDown, Plus, Undo2 } from "lucide-react";
import type { JobRow } from "@/data/reads";
import { MonthPager } from "@/features/month/MonthPager";
import { t } from "@/i18n";
import { Button, cn, JobColorDot } from "@/ui";

/**
 * The controls pinned under the form (AddShiftBottomControls): the job, Add, clearing the form and,
 * on a phone, the month. The job shows even with a single job, since its chooser is also how a second one is added.
 */
export function AddBar({
  jobs,
  job,
  onPickJob,
  onAdd,
  addDisabled,
  busy,
  hasContent,
  onClear,
  withMonth,
}: {
  jobs: readonly JobRow[];
  job: JobRow | null;
  onPickJob: () => void;
  onAdd: () => void;
  /** Add stays pressable when blocked, so it can say what is missing. */
  addDisabled: boolean;
  busy: boolean;
  hasContent: boolean;
  onClear: () => void;
  withMonth: boolean;
}) {
  return (
    <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 -mx-4 mt-6 px-4 pt-2 pb-3 md:static md:mx-0 md:mt-8 md:px-0 md:pb-0">
      <div className="mx-auto flex max-w-[520px] flex-col gap-2 rounded-card border border-separator bg-surface/90 p-2 shadow-card backdrop-blur md:border-0 md:bg-transparent md:p-0 md:shadow-none">
        <div className="flex flex-wrap items-stretch gap-2">
          {jobs.length > 0 && (
            <button
              type="button"
              onClick={onPickJob}
              aria-label={job?.name ?? t("settings.pay.choose_job.title")}
              data-testid="add-job-picker"
              className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-full bg-surface-2 px-4 text-start"
            >
              <JobColorDot color={job?.color} />
              <span className="min-w-0 flex-1 truncate text-callout font-semibold text-text">{job?.name ?? t("settings.pay.choose_job.title")}</span>
              <ChevronsUpDown className="size-4 shrink-0 text-text-3" aria-hidden />
            </button>
          )}
          <Button
            className={cn("min-w-32 flex-1", addDisabled && "opacity-60")}
            aria-disabled={addDisabled || undefined}
            loading={busy}
            onClick={onAdd}
            data-testid="add-submit"
          >
            <Plus className="size-5" aria-hidden />
            {t("addShift.submitButton")}
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="icon" aria-label={t("addShift.startFreshConfirmAction")} disabled={!hasContent || busy} onClick={onClear} data-testid="add-clear">
            <Undo2 className={cn("size-6", hasContent ? "text-text" : "text-text-3")} aria-hidden />
          </Button>
          {withMonth && <MonthPager className="max-w-none flex-1" />}
        </div>
      </div>
    </div>
  );
}
