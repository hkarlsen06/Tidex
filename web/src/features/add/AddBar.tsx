import { ChevronsUpDown, Plus, Undo2 } from "lucide-react";
import type { JobRow } from "@/data/reads";
import { MonthPager } from "@/features/month/MonthPager";
import { t } from "@/i18n";
import { Button, cn, JobColorDot } from "@/ui";
import { MODE_WIDTH } from "./modes";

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
  const clear = (
    <Button variant="icon" aria-label={t("addShift.startFreshConfirmAction")} disabled={!hasContent || busy} onClick={onClear} data-testid="add-clear">
      <Undo2 className={cn("size-6", hasContent ? "text-text" : "text-text-3")} aria-hidden />
    </Button>
  );
  return (
    <div className="sticky bottom-[var(--dock-bottom)] z-30 -mx-4 mt-6 px-4 pt-2 pb-3 md:static md:mx-0 md:mt-8 md:px-0 md:pb-0">
      <div className={cn(MODE_WIDTH, "glass-floating flex flex-col gap-2 rounded-card p-2 md:bg-transparent md:p-0 md:shadow-none md:backdrop-blur-none")}>
        <div className="flex flex-wrap items-center gap-2">
          {/* Without the month beside it, clearing the form sits in this row instead of a row of its own. */}
          {!withMonth && clear}
          {jobs.length > 0 && (
            <button
              type="button"
              onClick={onPickJob}
              aria-label={job?.name ?? t("settings.pay.choose_job.title")}
              data-testid="add-job-picker"
              className="flex min-h-12 min-w-0 max-w-full items-center gap-2 rounded-full bg-surface-2 px-4 text-start"
            >
              <JobColorDot color={job?.color} />
              <span className="min-w-0 max-w-[140px] truncate text-callout font-semibold text-text">{job?.name ?? t("settings.pay.choose_job.title")}</span>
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
        {withMonth && (
          <div className="flex items-center gap-2">
            {clear}
            <MonthPager flat className="max-w-none flex-1" />
          </div>
        )}
      </div>
    </div>
  );
}
