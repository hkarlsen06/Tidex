import { ChevronsUpDown, Plus, Undo2 } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { JobRow } from "@/data/reads";
import { MonthPager, roundControl } from "@/features/month/MonthPager";
import { t } from "@/i18n";
import { cn, JobColorDot, Spinner } from "@/ui";
import { fade, spring } from "@/ui/motion";
import { MODE_WIDTH } from "./modes";

/**
 * As on iOS, the job fades in and out where it sits while Add, which fills the rest of the row,
 * slides and resizes over it. Its slot opens and closes sideways for that, and the end margin takes
 * back the row's 8 px gap. Nothing clips, so the glass keeps its shadow and blur throughout.
 */
const slot = {
  closed: { width: 0, marginInlineEnd: "-8px" },
  open: { width: "auto", marginInlineEnd: "0px" },
};
const pill = {
  closed: { opacity: 0, transition: fade.out },
  open: { opacity: 1, transition: fade.in },
};

/**
 * Add's bottom controls (AddShiftBottomControls): the job, Add, clearing the form and, when docked
 * over a phone's tab bar, the month, each on its own glass. Wide screens show them under the form.
 * The job shows even with a single job, since its chooser is also how a second one is added.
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
  docked,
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
  docked: boolean;
}) {
  const reduce = useReducedMotion();
  const clear = (
    <button
      type="button"
      aria-label={t("addShift.startFreshConfirmAction")}
      disabled={!hasContent || busy}
      onClick={onClear}
      data-testid="add-clear"
      className={roundControl}
    >
      <Undo2 className={cn("size-5 transition-colors", hasContent ? "text-text" : "text-text-3")} aria-hidden />
    </button>
  );
  return (
    <div className={cn("flex flex-col gap-2", !docked && cn(MODE_WIDTH, "mt-8"))}>
        <div className="flex min-w-0 items-stretch gap-2">
          {/* Without the month beside it, clearing the form sits in this row instead of a row of its own. */}
          {!docked && clear}
          <AnimatePresence initial={false}>
            {jobs.length > 0 && (
              <motion.div
                key="job"
                className="flex min-w-0 max-w-[52%]"
                variants={slot}
                transition={reduce ? { duration: 0 } : spring.size}
                initial="closed"
                animate="open"
                exit="closed"
              >
                <motion.button
                  type="button"
                  variants={pill}
                  onClick={onPickJob}
                  aria-label={job?.name ?? t("settings.pay.choose_job.title")}
                  data-testid="add-job-picker"
                  className="press-control glass-floating flex min-h-[50px] min-w-0 items-center gap-1.5 rounded-full px-3 text-start hover:bg-surface-2 sm:gap-2 sm:px-4"
                >
                  <JobColorDot color={job?.color} />
                  <span dir="auto" className="min-w-0 max-w-[140px] truncate text-callout font-semibold text-text">{job?.name ?? t("settings.pay.choose_job.title")}</span>
                  <ChevronsUpDown className="size-4 shrink-0 text-text-3" aria-hidden />
                </motion.button>
              </motion.div>
            )}
          </AnimatePresence>
          {/* It stays pressable when blocked, in the muted colour, so it can say what is missing. */}
          <button
            type="button"
            className={cn(
              "press-control glass-floating relative flex min-h-[50px] min-w-[min(8.5rem,55%)] flex-1 items-center justify-center rounded-full px-2 py-2 text-callout font-semibold text-balance wrap-anywhere hover:bg-surface-2 aria-busy:cursor-progress",
              addDisabled ? "text-text-3" : "text-link",
            )}
            aria-disabled={addDisabled || undefined}
            aria-busy={busy || undefined}
            disabled={busy}
            onClick={onAdd}
            data-testid="add-submit"
          >
            <span className={cn("flex min-w-0 items-center gap-1 transition-opacity sm:gap-2", busy && "opacity-0")}>
              <Plus className="size-5 shrink-0" aria-hidden />
              {t("addShift.submitButton")}
            </span>
            {busy && (
              <span className="absolute flex animate-fade-in">
                <Spinner />
              </span>
            )}
          </button>
        </div>
        {docked && (
          <div className="flex items-center gap-2">
            {clear}
            <MonthPager className="max-w-none flex-1" />
          </div>
        )}
    </div>
  );
}
