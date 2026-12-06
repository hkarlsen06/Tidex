// Port of the Manage jobs list in Features/Settings/SettingsView.swift (payChooserScreen).
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { useNavigate } from "@tanstack/react-router";
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, CheckCircle2, ChevronDown, ChevronRight, MoreHorizontal, PlusCircle, Trash2 } from "lucide-react";
import { useState } from "react";
import type { JobRow } from "@/data/reads";
import { currentLocale, t } from "@/i18n";
import { Button, confirm, ErrorBanner, JOB_BADGE_FALLBACK, JobBadge, parseJobColor, Spinner } from "@/ui";
import { cn } from "@/ui/cn";
import { SkeletonRows } from "@/ui/Skeleton";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { type DeletionPreview, useJobActions } from "../data/useJobActions";
import { usePayData } from "../data/usePayData";
import { AddJobSheet, JobPaySetupSheet } from "./JobSetupFlow";

const menuItem = "flex min-h-11 items-center gap-3 rounded-lg px-3 text-body text-text outline-none data-highlighted:bg-surface-2 data-disabled:opacity-40";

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

function JobName({ job }: { job: JobRow }) {
  return (
    <JobBadge color={parseJobColor(job.color) ?? JOB_BADGE_FALLBACK} className="line-clamp-2 min-w-0 text-body">
      {job.name}
    </JobBadge>
  );
}

export function ManageJobs() {
  const data = usePayData();
  const actions = useJobActions();
  const navigate = useNavigate();
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [adding, setAdding] = useState(false);
  const [setup, setSetup] = useState<{ jobId: string; then: "open" | "default" } | null>(null);

  if (!data) {
    return (
      <SettingsPage title={t("settings.pay.manage_jobs.title")}>
        <SkeletonRows rows={3} />
      </SettingsPage>
    );
  }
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
    <SettingsPage title={t("settings.pay.manage_jobs.title")}>
      {activeJobs.length > 1 && (
        <div className="-mt-2 mb-2 flex justify-end">
          <Button variant="plain" onClick={() => setReordering((r) => !r)} aria-pressed={reordering}>
            {reordering ? t("common.done") : t("web.jobs.reorder")}
          </Button>
        </div>
      )}

      <section className="mb-6">
        <ul className="overflow-hidden rounded-lg bg-surface [&>li:not(:last-child)]:border-b [&>li:not(:last-child)]:border-separator">
          {activeJobs.length === 0 && <li className="px-4 py-3 text-footnote text-text-2">{t("settings.pay.chooseJob.empty")}</li>}
          {activeJobs.map((job, index) => (
            <li key={job.id} className="flex min-h-14 items-center gap-1 pe-1">
              <button
                type="button"
                onClick={() => openJob(job)}
                className={cn(
                  "flex min-h-14 min-w-0 flex-1 items-center gap-2 ps-4 text-start transition-colors hover:bg-surface-2/60",
                  !reordering && !showsMenus && "pe-3",
                )}
              >
                <JobName job={job} />
                <span className="flex-1" />
                {busyJobId === job.id ? (
                  <Spinner />
                ) : (
                  <JobStatusBadges isDefault={job.id === defaultJob?.id} requiresPaySetup={!isConfigured(job.id)} />
                )}
                <ChevronRight className="size-4 shrink-0 text-text-3 rtl:-scale-x-100" aria-hidden />
              </button>
              {reordering ? (
                <span className="flex">
                  <button
                    type="button"
                    disabled={index === 0 || busyJobId !== null}
                    onClick={() => move(index, -1)}
                    aria-label={t("web.jobs.moveUp", job.name)}
                    className="grid size-11 place-items-center rounded-full text-link disabled:opacity-30"
                  >
                    <ArrowUp className="size-5" aria-hidden />
                  </button>
                  <button
                    type="button"
                    disabled={index === activeJobs.length - 1 || busyJobId !== null}
                    onClick={() => move(index, 1)}
                    aria-label={t("web.jobs.moveDown", job.name)}
                    className="grid size-11 place-items-center rounded-full text-link disabled:opacity-30"
                  >
                    <ArrowDown className="size-5" aria-hidden />
                  </button>
                </span>
              ) : job.is_default ? (
                // Holds the menu button's place so every row's chevron lines up.
                showsMenus && <span className="size-11 shrink-0" aria-hidden />
              ) : (
                <Menu>
                    <MenuTrigger
                      aria-label={t("web.jobs.actions", job.name)}
                      disabled={busyJobId !== null}
                      className="grid size-11 shrink-0 place-items-center rounded-full border-0 bg-transparent p-0 text-text-2 hover:bg-surface-2 data-[open]:bg-surface-2"
                    >
                      <MoreHorizontal className="size-5" aria-hidden />
                    </MenuTrigger>
                    <MenuContent align="end" className="z-50 min-w-56 rounded-xl bg-surface p-1.5 shadow-floating outline-none">
                      <MenuItem onSelect={() => setDefault(job)} className={menuItem}>
                        <CheckCircle2 className="size-5 text-link" aria-hidden />
                        {t("settings.pay.jobActions.setDefault")}
                      </MenuItem>
                      {activeJobs.length > 1 && (
                        <MenuItem onSelect={() => void run(job.id, () => actions.archive(job))} className={menuItem}>
                          <Archive className="size-5 text-text-2" aria-hidden />
                          {t("settings.pay.jobActions.archive")}
                        </MenuItem>
                      )}
                    </MenuContent>
                  </Menu>
              )}
            </li>
          ))}
          <li>
            <button type="button" onClick={() => setAdding(true)} className="flex min-h-12 w-full items-center gap-3 px-4 text-body font-medium text-link hover:bg-surface-2/60">
              <PlusCircle className="size-5" aria-hidden />
              {t("settings.pay.add_job.cta")}
            </button>
          </li>
        </ul>
        {activeJobs.length > 0 && (
          <p className="mt-1.5 px-4 text-footnote text-text-3">{showsMenus ? t("web.jobs.footer") : t("web.jobs.footerOpen")}</p>
        )}
      </section>

      {archivedJobs.length > 0 && (
        <section className="mb-6 overflow-hidden rounded-lg bg-surface">
          <button
            type="button"
            aria-expanded={showArchived}
            onClick={() => setShowArchived((s) => !s)}
            className="flex min-h-12 w-full items-center gap-3 px-4 text-start text-body font-medium text-text-2"
          >
            <Archive className="size-5 text-text-3" aria-hidden />
            <span className="flex-1">{t("settings.pay.manage_jobs.archived_title")}</span>
            <span className="tabular-nums text-text-3">{archivedJobs.length}</span>
            <ChevronDown className={`size-4 text-text-3 transition-transform ${showArchived ? "rotate-180" : ""}`} aria-hidden />
          </button>
          {showArchived && (
            <ul className="border-t border-separator [&>li:not(:last-child)]:border-b [&>li:not(:last-child)]:border-separator">
              {archivedJobs.map((job) => (
                <li key={job.id} className="flex min-h-12 items-center gap-2 ps-4 pe-1">
                  <JobName job={job} />
                  <span className="flex-1" />
                  {busyJobId === job.id && <Spinner />}
                  <Menu>
                    <MenuTrigger
                      aria-label={t("web.jobs.actions", job.name)}
                      disabled={busyJobId !== null}
                      className="grid size-11 shrink-0 place-items-center rounded-full border-0 bg-transparent p-0 text-text-2 hover:bg-surface-2 data-[open]:bg-surface-2"
                    >
                      <MoreHorizontal className="size-5" aria-hidden />
                    </MenuTrigger>
                    <MenuContent align="end" className="z-50 min-w-56 rounded-xl bg-surface p-1.5 shadow-floating outline-none">
                      <MenuItem onSelect={() => void run(job.id, () => actions.restore(job, activeJobs))} className={menuItem}>
                        <ArchiveRestore className="size-5 text-link" aria-hidden />
                        {t("settings.pay.manage_jobs.restore")}
                      </MenuItem>
                      <MenuItem onSelect={() => void deleteHistory(job)} className={`${menuItem} text-danger`}>
                        <Trash2 className="size-5" aria-hidden />
                        {t("settings.pay.jobActions.deleteHistory")}
                      </MenuItem>
                    </MenuContent>
                  </Menu>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {error && <ErrorBanner onDismiss={() => setError(null)}>{error}</ErrorBanner>}

      <AddJobSheet open={adding} onOpenChange={setAdding} onDone={(jobId) => void navigate({ to: "/settings/jobs/$jobId", params: { jobId } })} />
      {setup && (
        <JobPaySetupSheet
          jobId={setup.jobId}
          open
          onOpenChange={(open) => !open && setSetup(null)}
          onDone={() => {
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
    </SettingsPage>
  );
}
