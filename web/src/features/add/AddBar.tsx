import { ChevronsUpDown, Plus, Undo2 } from "lucide-react";
import type { JobRow } from "@/data/reads";
import { MonthPager, roundControl } from "@/features/month/MonthPager";
import { t } from "@/i18n";
import { cn, JobColorDot, Spinner } from "@/ui";
import { MODE_WIDTH } from "./modes";

/**
 * The controls pinned under the form (AddShiftBottomControls): the job, Add, clearing the form and,
 * on a phone, the month, each on its own glass. The job shows even with a single job, since its
 * chooser is also how a second one is added.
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
    <button
      type="button"
      aria-label={t("addShift.startFreshConfirmAction")}
      disabled={!hasContent || busy}
      onClick={onClear}
      data-testid="add-clear"
      className={cn(roundControl, hasContent ? "text-text" : "text-text-3")}
    >
      <Undo2 className="size-5" aria-hidden />
    </button>
  );
  return (
    <div className="sticky bottom-[var(--dock-bottom)] z-30 mt-6 pt-2 pb-3 md:static md:mt-8 md:pb-0">
      <div className={cn(MODE_WIDTH, "flex flex-col gap-2")}>
        <div className="flex flex-wrap items-center gap-2">
          {/* Without the month beside it, clearing the form sits in this row instead of a row of its own. */}
          {!withMonth && clear}
          {jobs.length > 0 && (
            <button
              type="button"
              onClick={onPickJob}
              aria-label={job?.name ?? t("settings.pay.choose_job.title")}
              data-testid="add-job-picker"
              className="glass-floating flex h-[50px] min-w-0 max-w-full items-center gap-2 rounded-full px-4 text-start"
            >
              <JobColorDot color={job?.color} />
              <span className="min-w-0 max-w-[140px] truncate text-callout font-semibold text-text">{job?.name ?? t("settings.pay.choose_job.title")}</span>
              <ChevronsUpDown className="size-4 shrink-0 text-text-3" aria-hidden />
            </button>
          )}
          {/* It stays pressable when blocked, in the muted colour, so it can say what is missing. */}
          <button
            type="button"
            className={cn(
              "glass-floating relative flex h-[50px] min-w-32 flex-1 items-center justify-center rounded-full px-4 text-callout font-semibold",
              addDisabled ? "text-text-3" : "text-link",
            )}
            aria-disabled={addDisabled || undefined}
            aria-busy={busy || undefined}
            disabled={busy}
            onClick={onAdd}
            data-testid="add-submit"
          >
            <span className={cn("flex items-center gap-2", busy && "opacity-0")}>
              <Plus className="size-5" aria-hidden />
              {t("addShift.submitButton")}
            </span>
            {busy && <Spinner className="absolute" />}
          </button>
        </div>
        {withMonth && (
          <div className="flex items-center gap-2">
            {clear}
            <MonthPager className="max-w-none flex-1" />
          </div>
        )}
      </div>
    </div>
  );
}
