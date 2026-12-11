// Port of the Manage jobs list in Features/Settings/SettingsView.swift (payChooserScreen).
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { useNavigate } from "@tanstack/react-router";
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, CheckCircle2, ChevronDown, MoreHorizontal, PlusCircle, Trash2 } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useRef, useState } from "react";
import type { JobRow } from "@/data/reads";
import { currentLocale, t } from "@/i18n";
import { Button, confirm, ErrorBanner, JOB_BADGE_FALLBACK, JobBadge, parseJobColor, RowChevron, Spinner } from "@/ui";
import { cn } from "@/ui/cn";
import { AutoHeight } from "@/ui/AutoHeight";
import { Collapse } from "@/ui/Collapse";
import { fade, spring } from "@/ui/motion";
import { SkeletonRows } from "@/ui/Skeleton";
import { Swap } from "@/ui/Swap";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { type DeletionPreview, useJobActions } from "../data/useJobActions";
import { type PayData, usePayData } from "../data/usePayData";
import { useRowMotion } from "../rowMotion";
import { AddJobSheet, JobPaySetupSheet } from "./JobSetupFlow";
import { popupPanel } from "@/ui/popup";

// No colour here: a row is text-text or text-danger, and with both classes the stylesheet order would pick one.
const menuItem = "flex min-h-11 items-center gap-3 rounded-lg px-3 text-body outline-none data-highlighted:bg-text/6 data-disabled:opacity-40";

/** The default and "Setup required" badges (JobStatusBadges). */
export function JobStatusBadges({ isDefault, requiresPaySetup }: { isDefault: boolean; requiresPaySetup: boolean }) {
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      {isDefault && (
        <span className="rounded-full bg-brand/12 px-2 py-0.5 text-caption font-semibold text-link">{t("settings.pay.choose_job.default_badge")}</span>
      )}
      {requiresPaySetup && (
        <span className="rounded-full bg-warning/15 px-2 py-0.5 text-caption font-semibold text-warning">{t("settings.pay.setup.requiredBadge")}</span>
      )}
    </span>
  );
}

const swapFade = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: fade.in },
  exit: { opacity: 0, transition: fade.out },
} as const;

function JobName({ job }: { job: JobRow }) {
  return (
    <JobBadge color={parseJobColor(job.color) ?? JOB_BADGE_FALLBACK} className="line-clamp-2 min-w-0 text-body">
      {job.name}
    </JobBadge>
  );
}

export function ManageJobs() {
  const data = usePayData();
  return (
    <SettingsPage title={t("settings.pay.manage_jobs.title")}>
      <Swap id={data ? "jobs" : "loading"}>{data ? <JobsList data={data} /> : <SkeletonRows rows={3} />}</Swap>
    </SettingsPage>
  );
}

function JobsList({ data }: { data: PayData }) {
  const actions = useJobActions();
  const navigate = useNavigate();
  const rowMotion = useRowMotion();
  const slotTransition = useReducedMotion() ? { duration: 0 } : spring.size;
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);
  // The row controls fade in when Reorder swaps them, not when the list first shows.
  const [toggledReorder, setToggledReorder] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [adding, setAdding] = useState(false);
  const [setup, setSetup] = useState<{ jobId: string; then: "open" | "default" } | null>(null);
  // The setup sheet keeps its job while it closes.
  const setupJobId = useRef<string | null>(null);
  if (setup) setupJobId.current = setup.jobId;

  const { activeJobs, archivedJobs, isConfigured } = data;
  const defaultJob = activeJobs.find((j) => j.is_default);
  // Only jobs other than the default get a … menu. With none on screen, the default row's chevron has no
  // menu to line up with, and the footer drops its hint about the menu.
  const showsMenus = !reordering && activeJobs.some((j) => !j.is_default);

  async function run(jobId: string, action: () => Promise<string | null>) {
    setError(null);
    setBusyJobId(jobId);
    const failed = await action();
    setBusyJobId(null);
    if (failed) setError(failed);
  }

  const openJob = (job: JobRow) => {
    if (!isConfigured(job.id)) {
      setSetup({ jobId: job.id, then: "open" });
      return;
    }
    void navigate({ to: "/settings/jobs/$jobId", params: { jobId: job.id } });
  };

  const setDefault = (job: JobRow) => {
    if (!isConfigured(job.id)) {
      setSetup({ jobId: job.id, then: "default" });
      return;
    }
    void run(job.id, () => actions.setDefault(job));
  };

  const move = (index: number, by: -1 | 1) => {
    const ordered = [...activeJobs];
    const [job] = ordered.splice(index, 1);
    ordered.splice(index + by, 0, job!);
    void run(job!.id, () => actions.reorder(ordered));
  };

  async function deleteHistory(job: JobRow) {
    setError(null);
    setBusyJobId(job.id);
    const result = await actions.previewDeletion(job.id);
    setBusyJobId(null);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    const preview: DeletionPreview = result.preview;
    const count = (n: number) => new Intl.NumberFormat(currentLocale()).format(n);
    const confirmed = await confirm({
      title: t("settings.pay.jobActions.deleteHistoryConfirmTitle"),
      message: t(
        "settings.pay.jobActions.deleteHistoryConfirmMessage",
        preview.job_name,
        count(preview.user_shifts),
        count(preview.recurring_shifts),
        count(preview.payroll_adjustments),
        count(preview.wage_snapshots),
      ),
      confirmLabel: t("settings.pay.jobActions.deleteHistory"),
      cancelLabel: t("common.cancel"),
      destructive: true,
    });
    if (confirmed) await run(job.id, () => actions.confirmDeletion(preview));
  }

  return (
    <>
      <Collapse open={activeJobs.length > 1}>
        <div className="-mt-2 mb-2 flex justify-end pe-1">
          <Button
            variant="plain"
            onClick={() => {
              setReordering((r) => !r);
              setToggledReorder(true);
            }}
            aria-pressed={reordering}
          >
            {reordering ? t("common.done") : t("web.jobs.reorder")}
          </Button>
        </div>
      </Collapse>

      <section className="mb-6">
        <ul className="grouped-separators overflow-hidden rounded-lg bg-surface">
          <AnimatePresence initial={false}>
            {activeJobs.length === 0 && (
              <motion.li key="empty" {...rowMotion}>
                <p className="px-4 py-3 text-footnote text-text-2">{t("settings.pay.chooseJob.empty")}</p>
              </motion.li>
            )}
            {activeJobs.map((job, index) => {
              // Arrows while reordering, else the menu, or the menu's place on the default row so every
              // row's chevron lines up. The slot grows and shrinks, so the badges and chevron slide over.
              const slot = reordering ? 88 : job.is_default && !showsMenus ? 0 : 44;
              return (
                <motion.li key={job.id} layout="position" transition={{ layout: spring.page }} {...rowMotion}>
                  <div className="flex min-h-14 items-center gap-1 pe-1">
                    <button
                      type="button"
                      onClick={() => openJob(job)}
                      className={cn(
                        "flex min-h-14 min-w-0 flex-1 items-center gap-2 ps-4 text-start [transition:background-color_150ms_var(--ease-out),padding-inline-end_var(--spring-size)] hover:bg-surface-2/60 active:bg-surface-2 focus-visible:-outline-offset-2",
                        slot === 0 && "pe-3",
                      )}
                    >
                      <JobName job={job} />
                      <span className="flex-1" />
                      {/* One cell, so the spinner and the badges crossfade in place. */}
                      <span className="grid shrink-0 justify-items-end">
                        <AnimatePresence initial={false}>
                          <motion.span key={busyJobId === job.id ? "busy" : "badges"} className="col-start-1 row-start-1 flex items-center" {...swapFade}>
                            {busyJobId === job.id ? (
                              <Spinner />
                            ) : (
                              <JobStatusBadges isDefault={job.id === defaultJob?.id} requiresPaySetup={!isConfigured(job.id)} />
                            )}
                          </motion.span>
                        </AnimatePresence>
                      </span>
                      <RowChevron />
                    </button>
                    <motion.div
                      className="flex shrink-0 justify-end overflow-hidden"
                      initial={false}
                      animate={{ width: slot, marginInlineStart: slot === 0 ? -4 : 0 }}
                      transition={slotTransition}
                    >
                      {reordering ? (
                        <span className="flex shrink-0 animate-fade-in">
                          <button
                            type="button"
                            disabled={index === 0 || busyJobId !== null}
                            onClick={() => move(index, -1)}
                            aria-label={t("web.jobs.moveUp", job.name)}
                            className="grid size-11 place-items-center rounded-full text-link transition-[background-color,opacity] hover:bg-surface-2 active:bg-surface-2 focus-visible:-outline-offset-2 disabled:opacity-30 disabled:hover:bg-transparent"
                          >
                            <ArrowUp className="size-5" aria-hidden />
                          </button>
                          <button
                            type="button"
                            disabled={index === activeJobs.length - 1 || busyJobId !== null}
                            onClick={() => move(index, 1)}
                            aria-label={t("web.jobs.moveDown", job.name)}
                            className="grid size-11 place-items-center rounded-full text-link transition-[background-color,opacity] hover:bg-surface-2 active:bg-surface-2 focus-visible:-outline-offset-2 disabled:opacity-30 disabled:hover:bg-transparent"
                          >
                            <ArrowDown className="size-5" aria-hidden />
                          </button>
                        </span>
                      ) : (
                        !job.is_default && (
                          <Menu>
                            <MenuTrigger
                              aria-label={t("web.jobs.actions", job.name)}
                              disabled={busyJobId !== null}
                              className={cn(
                                "grid size-11 shrink-0 place-items-center rounded-full text-text-2 transition-colors hover:bg-surface-2 active:bg-surface-2 focus-visible:-outline-offset-2 data-[open]:bg-surface-2",
                                toggledReorder && "animate-fade-in",
                              )}
                            >
                              <MoreHorizontal className="size-5" aria-hidden />
                            </MenuTrigger>
                            <MenuContent align="end" className={cn(popupPanel, "min-w-56")}>
                              <MenuItem onSelect={() => setDefault(job)} className={`${menuItem} text-text`}>
                                <CheckCircle2 className="size-5 text-link" aria-hidden />
                                {t("settings.pay.jobActions.setDefault")}
                              </MenuItem>
                              {activeJobs.length > 1 && (
                                <MenuItem onSelect={() => void run(job.id, () => actions.archive(job))} className={`${menuItem} text-text`}>
                                  <Archive className="size-5 text-text-2" aria-hidden />
                                  {t("settings.pay.jobActions.archive")}
                                </MenuItem>
                              )}
                            </MenuContent>
                          </Menu>
                        )
                      )}
                    </motion.div>
                  </div>
                </motion.li>
              );
            })}
          </AnimatePresence>
          <li>
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="flex min-h-12 w-full items-center gap-3 px-4 text-body font-medium text-link transition-colors hover:bg-surface-2/60 active:bg-surface-2 focus-visible:-outline-offset-2"
            >
              <PlusCircle className="size-5" aria-hidden />
              {t("settings.pay.add_job.cta")}
            </button>
          </li>
        </ul>
        <Collapse open={activeJobs.length > 0}>
          <AutoHeight>
            <p className="px-4 pt-1.5 text-footnote text-text-3">{showsMenus ? t("web.jobs.footer") : t("web.jobs.footerOpen")}</p>
          </AutoHeight>
        </Collapse>
      </section>

      <Collapse open={archivedJobs.length > 0}>
        <div className="pb-6">
          <section className="overflow-hidden rounded-lg bg-surface">
            <button
              type="button"
              aria-expanded={showArchived}
              onClick={() => setShowArchived((s) => !s)}
              className="flex min-h-12 w-full items-center gap-3 px-4 text-start text-body font-medium text-text-2 transition-colors hover:bg-surface-2/60 active:bg-surface-2 focus-visible:-outline-offset-2"
            >
              <Archive className="size-5 text-text-3" aria-hidden />
              <span className="flex-1">{t("settings.pay.manage_jobs.archived_title")}</span>
              <span className="tabular-nums text-text-3">{archivedJobs.length}</span>
              <ChevronDown className={`size-4 text-text-3 transition-transform ${showArchived ? "rotate-180" : ""}`} aria-hidden />
            </button>
            <Collapse open={showArchived}>
              <ul className="grouped-separators border-t border-separator">
                <AnimatePresence initial={false}>
                  {archivedJobs.map((job) => (
                    <motion.li key={job.id} {...rowMotion}>
                      <div className="flex min-h-12 items-center gap-2 ps-4 pe-1">
                        <JobName job={job} />
                        <span className="flex-1" />
                        {busyJobId === job.id && <Spinner />}
                        <Menu>
                          <MenuTrigger
                            aria-label={t("web.jobs.actions", job.name)}
                            disabled={busyJobId !== null}
                            className="grid size-11 shrink-0 place-items-center rounded-full text-text-2 transition-colors hover:bg-surface-2 active:bg-surface-2 focus-visible:-outline-offset-2 data-[open]:bg-surface-2"
                          >
                            <MoreHorizontal className="size-5" aria-hidden />
                          </MenuTrigger>
                          <MenuContent align="end" className={cn(popupPanel, "min-w-56")}>
                            <MenuItem onSelect={() => void run(job.id, () => actions.restore(job, activeJobs))} className={`${menuItem} text-text`}>
                              <ArchiveRestore className="size-5 text-link" aria-hidden />
                              {t("settings.pay.manage_jobs.restore")}
                            </MenuItem>
                            <MenuItem onSelect={() => void deleteHistory(job)} className={`${menuItem} text-danger`}>
                              <Trash2 className="size-5" aria-hidden />
                              {t("settings.pay.jobActions.deleteHistory")}
                            </MenuItem>
                          </MenuContent>
                        </Menu>
                      </div>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            </Collapse>
          </section>
        </div>
      </Collapse>

      <Collapse open={error !== null}>
        {error && <ErrorBanner onDismiss={() => setError(null)}>{error}</ErrorBanner>}
      </Collapse>

      <AddJobSheet open={adding} onOpenChange={setAdding} onDone={(jobId) => void navigate({ to: "/settings/jobs/$jobId", params: { jobId } })} />
      {setupJobId.current && (
        <JobPaySetupSheet
          jobId={setupJobId.current}
          open={setup !== null}
          onOpenChange={(open) => !open && setSetup(null)}
          onDone={() => {
            if (!setup) return;
            const { jobId, then } = setup;
            setSetup(null);
            if (then === "open") {
              void navigate({ to: "/settings/jobs/$jobId", params: { jobId } });
              return;
            }
            const job = activeJobs.find((j) => j.id === jobId);
            if (job) void run(job.id, () => actions.setDefault(job));
          }}
        />
      )}
    </>
  );
}
