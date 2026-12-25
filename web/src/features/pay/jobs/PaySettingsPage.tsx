// Port of Features/Settings/Pay/PaySettingsView.swift and the parts of PaySettingsViewModel it drives.
import { Link, useCanGoBack, useNavigate, useRouter } from "@tanstack/react-router";
import { Archive, CheckCircle2, CircleAlert, Pencil } from "lucide-react";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { type JobRow, useShifts, type WageSnapshotRow } from "@/data/reads";
import { t } from "@/i18n";
import { Button, confirm, ErrorBanner, Page, PageHeader } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { Skeleton, SkeletonRows } from "@/ui/Skeleton";
import { Swap } from "@/ui/Swap";
import { useJobActions } from "../data/useJobActions";
import { type PayData, usePayData } from "../data/usePayData";
import { localDate } from "@/features/shifts/dates";
import { type PayChange, WageSnapshotEditorSheet, type WageEditorRoute } from "../editor/WageSnapshotEditorSheet";
import { changeItems, changing, type PayChangeItem, usesAgreement } from "../model/changeItems";
import { type PaydayEdit, payPeriodEdit } from "../model/payout";
import { planWrites } from "../model/planner";
import {
  exceedsPeriodHistoryLimit,
  paydayChangeLastDay,
  paydayChanges,
  type PaydayTimeline,
  type PaydayTimelineChange,
  type PayoutSchedule,
  removingPaydayChange,
  sameTimeline,
  timeline as paydayTimeline,
} from "../model/schedule";
import { isBaseline, mergeHistory, paySettingsContext, processSnapshots, type WageTimelineEntry } from "../model/timeline";
import { PAY_PERIOD_HISTORY_LIMIT, PAYDAY_HISTORY_LIMIT, payoutScheduleFor } from "@payroll";
import { PaySheetHost } from "../PaySheet";
import { PaydayChangeDetailSheet, PaydayCorrectionSheet } from "../payout";
import {
  CurrentPayCard,
  isBiweekly,
  PayChangeChecklistSheet,
  PaySettingsJobTitle,
  PaySettingsSection,
  paySettingsJobStatus,
  PaySetupSheet,
  WageEntryDetailSheet,
  WageHistoryTimeline,
} from "../settings";
import { EditJobSheet } from "./EditJobSheet";
import { JobPaySetupSheet } from "./JobSetupFlow";

type Presentation =
  | { kind: "whatChanged" }
  | { kind: "setup"; item: PayChangeItem }
  | { kind: "editor"; route: WageEditorRoute }
  | { kind: "entry"; snapshotId: string }
  | { kind: "paydayChange"; change: PaydayTimelineChange }
  | { kind: "correctPayday"; change: PaydayTimelineChange };

/**
 * One sheet at a time, like `presentedSheet`. The last one stays rendered while it closes, and each
 * presentation gets a new key so its state starts fresh. Presenting another while one is open moves
 * the open sheet on to it.
 */
function usePresentation() {
  const [state, setState] = useState<{ sheet: Presentation | null; open: boolean; key: number }>({ sheet: null, open: false, key: 0 });
  return {
    ...state,
    present: (sheet: Presentation) => setState((s) => ({ sheet, open: true, key: s.key + 1 })),
    close: () => setState((s) => ({ ...s, open: false })),
  };
}

export function PaySettingsPage({ jobId, workDate }: { jobId: string; workDate?: string }) {
  const data = usePayData();
  const job = data?.jobs.find((j) => j.id === jobId);
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const shown = job?.archived_at == null ? job : undefined;

  return (
    <Page width="content">
      {/* Opened from a shift or payout, Back returns there, as closing PaySettingsSheet does. A dated
          link opened in a new tab has nothing to return to, so Back goes to the jobs list. */}
      <PageHeader
        title={
          shown ? (
            <PaySettingsJobTitle name={shown.name} color={shown.color} />
          ) : data ? (
            t("settings.pay.title")
          ) : (
            <span className="block h-11 w-40 animate-pulse rounded-lg bg-surface-2 motion-reduce:animate-none">
              <span className="sr-only">{t("settings.pay.title")}</span>
            </span>
          )
        }
        subtitle={shown && data && paySettingsJobStatus(shown.is_default, data.isConfigured(shown.id))}
        back={{ to: "/settings/jobs" }}
        onBack={workDate && canGoBack ? () => router.history.back() : undefined}
      />
      <Swap id={!data ? "loading" : !shown ? "unavailable" : shown.id}>
        {!data ? (
          <div className="space-y-3 pt-3">
            <Skeleton className="ms-4 h-4 w-24" />
            <SkeletonRows variant="value" rows={8} />
            <Skeleton className="h-12 rounded-full" />
          </div>
        ) : !shown ? (
          <div className="flex flex-col items-start gap-3 rounded-2xl bg-surface p-4 shadow-subtle">
            <p className="text-body text-text-2">{t("settings.pay.chooseJob.unavailable")}</p>
            <Link to="/settings/jobs" className="press-control inline-flex min-h-11 items-center rounded-sm text-body font-medium text-link hover:underline">
              {t("settings.pay.manage_jobs.title")}
            </Link>
          </div>
        ) : (
          <JobPaySettings key={shown.id} job={shown} data={data} workDate={workDate} />
        )}
      </Swap>
    </Page>
  );
}

function JobPaySettings({ job, data, workDate }: { job: JobRow; data: PayData; workDate?: string }) {
  const actions = useJobActions();
  const navigate = useNavigate();
  const allShifts = useShifts();
  const today = localDate();
  const [reviewDate, setReviewDate] = useState(workDate ?? today);
  const [error, setError] = useState<string | null>(null);
  const [jobSheet, setJobSheet] = useState<"edit" | "setup" | null>(null);
  const [busy, setBusy] = useState(false);
  const presentation = usePresentation();
  const [deletingEntry, setDeletingEntry] = useState(false);
  // A sheet opens without the last error; the editor and the correction sheet show `error` as theirs.
  const sheet = {
    ...presentation,
    present: (next: Presentation) => {
      setError(null);
      presentation.present(next);
    },
  };

  const snapshots = data.snapshotsFor(job.id);
  const currency = job.currency || data.defaultCurrency;
  const schedule = useMemo(() => payoutScheduleFor(job, data.fallbackPayrollDay), [job, data.fallbackPayrollDay]);
  const currentTimeline = paydayTimeline(schedule.payrollDay, schedule.paydayHistory);
  const halfTaxMonth = job.half_tax_month ?? null;
  const isConfigured = data.isConfigured(job.id);
  const activeJobs = data.activeJobs;
  const canArchive = !job.is_default && activeJobs.length > 1;
  const canSetDefault = !job.is_default && isConfigured;
  const entries = useMemo(() => processSnapshots(snapshots, currency, today), [snapshots, currency, today]);
  const biweekly = isBiweekly(schedule.period);
  // A two-weekly job's old paydays can't be edited, so its history leaves them out (PaySettingsViewModel.historyItems).
  const history = useMemo(() => mergeHistory(entries, biweekly ? [] : paydayChanges(schedule), today), [entries, biweekly, schedule, today]);
  const shifts = useMemo(() => (allShifts ?? []).filter((s) => s.job_id === job.id && s.deleted_at == null), [allShifts, job.id]);

  const agreementToday = usesAgreement(paySettingsContext(today, snapshots, schedule, halfTaxMonth).wageSnapshot, currency);

  /** Shifts whose wage or tax settings come from this entry (PaySettingsViewModel.shiftCount). */
  const shiftCount = (snapshot: WageSnapshotRow) =>
    shifts.filter((shift) => {
      const context = paySettingsContext(shift.shift_date, snapshots, schedule, halfTaxMonth);
      return context.wageSnapshot?.id === snapshot.id || context.taxSnapshot?.id === snapshot.id;
    }).length;

  const managementHint = (() => {
    if (!isConfigured && !job.is_default) return t("settings.pay.jobActions.setupHint");
    if (activeJobs.length <= 1) return t("settings.pay.jobActions.lastJobHint");
    if (job.is_default) return t("settings.pay.jobActions.defaultHint");
    return undefined;
  })();

  const startChange = (items: Set<PayChangeItem>) => {
    sheet.present({ kind: "editor", route: { kind: "change", items, from: localDate() } });
  };

  /** The payday to write, null when it is unchanged, or false after showing why it can't be saved. */
  function paydayToWrite(timeline: PaydayTimeline | null): PaydayTimeline | null | false {
    if (timeline === null || sameTimeline(timeline, currentTimeline)) return null;
    if (timeline.paydayHistory.length > PAYDAY_HISTORY_LIMIT) {
      setError(t("settings.pay.payday.limit", PAYDAY_HISTORY_LIMIT));
      return false;
    }
    return timeline;
  }

  /** PaySettingsViewModel.saveChange: the wage entry, the payday, the pay period and the half-tax month, saved together. */
  async function saveChange(change: PayChange): Promise<boolean> {
    setError(null);
    const periods = change.payPeriod ? payPeriodEdit(change.payPeriod, schedule) : null;
    if (periods && exceedsPeriodHistoryLimit(periods)) {
      setError(t("settings.pay.period.limit", PAY_PERIOD_HISTORY_LIMIT));
      return false;
    }
    const payday = paydayToWrite(change.payday?.(schedule) ?? null);
    if (payday === false) return false;
    const snapshot = change.snapshot;
    const plan = (rows: WageSnapshotRow[]) => (snapshot ? planWrites(snapshot.target, snapshot.settings(rows), rows) : []);
    const failed = await actions.saveChange(job, { plan, rows: snapshots, payday, periods, halfTaxMonth: change.halfTaxMonth });
    if (failed) {
      setError(failed);
      return false;
    }
    sheet.close();
    return true;
  }

  async function savePayday(edit: PaydayEdit): Promise<boolean> {
    setError(null);
    const payday = paydayToWrite(edit(schedule));
    if (payday === false) return false;
    const failed = payday && (await actions.updatePayday(job, payday, (row) => edit(payoutScheduleFor(row, data.fallbackPayrollDay))));
    if (failed) {
      setError(failed);
      return false;
    }
    sheet.close();
    return true;
  }

  async function deleteEntry(snapshot: WageSnapshotRow) {
    if (isBaseline(snapshot)) {
      setError(t("settings.pay.error.cannotDeleteBaseline"));
      return;
    }
    const count = shiftCount(snapshot);
    const confirmation = count === 0 ? t("settings.pay.deleteConfirmation") : t("settings.pay.deleteConfirmationWithShifts", count);
    const confirmed = await confirm({
      title: t("settings.pay.deleteConfirmTitle"),
      message: `${confirmation}\n\n${t("settings.pay.deleteImpact")}`,
      confirmLabel: t("common.delete"),
      cancelLabel: t("common.cancel"),
      destructive: true,
    });
    if (!confirmed) return;
    // The entry's sheet stays until the delete ends, so this close can't hit a sheet opened later.
    setDeletingEntry(true);
    const failed = await actions.deleteSnapshot(snapshot);
    setDeletingEntry(false);
    if (failed) setError(failed);
    sheet.close();
  }

  async function runJobAction(action: () => Promise<string | null>): Promise<boolean> {
    setError(null);
    setBusy(true);
    const failed = await action();
    setBusy(false);
    if (failed) setError(failed);
    return !failed;
  }

  // The job as it is once the confirmation is answered, not as it was when it opened.
  const live = useRef({ job, canArchive });
  live.current = { job, canArchive };

  async function archive() {
    const confirmed = await confirm({
      title: t("settings.pay.jobActions.archiveConfirmTitle"),
      message: t("settings.pay.jobActions.archiveConfirmMessage"),
      confirmLabel: t("settings.pay.jobActions.archive"),
      cancelLabel: t("common.cancel"),
    });
    // Another device may have made this job the default meanwhile, and the default can't be archived.
    if (!confirmed || !live.current.canArchive) return;
    if (await runJobAction(() => actions.archive(live.current.job))) void navigate({ to: "/settings/jobs" });
  }

  const presented = sheet.sheet;
  const sheetError = sheet.open ? error : null;
  // A deleted entry keeps showing while its sheet closes.
  const lastEntry = useRef<WageTimelineEntry | undefined>(undefined);
  const found = presented?.kind === "entry" ? entries.find((e) => e.id === presented.snapshotId) : undefined;
  if (found) lastEntry.current = found;
  const entry = presented?.kind === "entry" && lastEntry.current?.id === presented.snapshotId ? lastEntry.current : undefined;

  return (
    <div className="flex flex-col gap-6 pt-3 pb-12">
      <Collapse open={!!error && !sheet.open} gap={24}>
        {error && <ErrorBanner onDismiss={() => setError(null)}>{error}</ErrorBanner>}
      </Collapse>

      <Swap id={isConfigured ? "pay" : "finishSetup"}>
        {isConfigured ? (
          <div className="flex flex-col gap-6">
            {/* A change starts from the pay shown in the card, so its button sits inside the card under the rows. */}
            <CurrentPayCard
              date={reviewDate}
              onDateChange={setReviewDate}
              snapshots={snapshots}
              currency={currency}
              schedule={schedule}
              halfTaxMonth={halfTaxMonth}
              today={today}
              onOpen={(item) => sheet.present({ kind: "setup", item })}
              onSomethingChanged={() => sheet.present({ kind: "whatChanged" })}
            />
            <WageHistoryTimeline
              items={history}
              currency={currency}
              onSelect={(snapshot) => sheet.present({ kind: "entry", snapshotId: snapshot.id })}
              onSelectPayday={(change) => sheet.present({ kind: "paydayChange", change })}
            />
          </div>
        ) : (
          <section className="flex flex-col items-start gap-2 rounded-2xl bg-surface p-4 shadow-subtle">
            <CircleAlert className="size-7 text-warning" aria-hidden />
            <h2 className="text-title3 font-semibold text-text">{t("settings.pay.setup.finishButton")}</h2>
            <p className="text-subheadline text-text-2">{t("settings.pay.setup.finishDescription")}</p>
            <Button block className="mt-2" onClick={() => setJobSheet("setup")}>
              {t("settings.pay.setup.finishButton")}
            </Button>
          </section>
        )}
      </Swap>

      <PaySettingsSection title={t("settings.pay.jobActions.title")} footer={managementHint}>
        <JobActionRow icon={<Pencil className="size-5" aria-hidden />} onClick={() => setJobSheet("edit")}>
          {t("settings.pay.edit_job.title")}
        </JobActionRow>
        {!job.is_default && (
          <JobActionRow
            icon={<CheckCircle2 className="size-5" aria-hidden />}
            disabled={!canSetDefault || busy}
            onClick={() => void runJobAction(() => actions.setDefault(job))}
          >
            {t("settings.pay.jobActions.setDefault")}
          </JobActionRow>
        )}
        <JobActionRow icon={<Archive className="size-5" aria-hidden />} disabled={!canArchive || busy} onClick={() => void archive()}>
          {t("settings.pay.jobActions.archive")}
        </JobActionRow>
      </PaySettingsSection>

      <PaySheetHost open={sheet.open} page={sheet.key} size={presented?.kind === "paydayChange" || presented?.kind === "correctPayday" ? "md" : "lg"}>
        {presented?.kind === "whatChanged" && (
          <PayChangeChecklistSheet open={sheet.open} items={changeItems(agreementToday, biweekly)} onContinue={startChange} onCancel={sheet.close} />
        )}
        {presented?.kind === "setup" && (
          <PaySetupSheet
            open={sheet.open}
            item={presented.item}
            date={reviewDate}
            today={today}
            snapshots={snapshots}
            schedule={schedule}
            currency={currency}
            halfTaxMonth={halfTaxMonth}
            onChange={() => startChange(new Set([changing(presented.item, agreementToday, biweekly)]))}
            onClose={sheet.close}
          />
        )}
        {presented?.kind === "editor" && (
          <WageSnapshotEditorSheet
            open={sheet.open}
            route={presented.route}
            snapshots={snapshots}
            schedule={schedule}
            currency={currency}
            saveError={sheetError}
            halfTaxMonth={halfTaxMonth}
            shiftCount={shiftCount}
            today={today}
            onSave={saveChange}
            onCancel={sheet.close}
          />
        )}
        {entry && (
          <WageEntryDetailSheet
            open={sheet.open}
            entry={entry}
            currency={currency}
            shiftCount={shiftCount(entry.snapshot)}
            onCorrect={() => sheet.present({ kind: "editor", route: { kind: "correct", snapshot: entry.snapshot } })}
            onDelete={() => void deleteEntry(entry.snapshot)}
            deleting={deletingEntry}
            onClose={sheet.close}
          />
        )}
        {presented?.kind === "paydayChange" && (
          <PaydayChangeDetailSheet
            open={sheet.open}
            change={presented.change}
            schedule={schedule}
            through={paydayChangeLastDay(schedule, presented.change)}
            onEdit={() => sheet.present({ kind: "correctPayday", change: presented.change })}
            onRemove={async () => {
              const { lastWindowEnd } = presented.change;
              const remove = (s: PayoutSchedule) => removingPaydayChange(paydayTimeline(s.payrollDay, s.paydayHistory), lastWindowEnd);
              if (!(await savePayday(remove))) sheet.close();
            }}
            onClose={sheet.close}
          />
        )}
        {presented?.kind === "correctPayday" && (
          <PaydayCorrectionSheet
            open={sheet.open}
            timeline={currentTimeline}
            periods={schedule}
            correcting={presented.change}
            today={today}
            saveError={sheetError}
            onSave={savePayday}
            onCancel={sheet.close}
          />
        )}
      </PaySheetHost>

      <EditJobSheet
        job={job}
        open={jobSheet === "edit"}
        usesTariff={snapshots.some((s) => s.wage_level != null)}
        onSave={(changes) => actions.updateMetadata(job, changes)}
        onClose={() => setJobSheet(null)}
      />
      <JobPaySetupSheet jobId={job.id} open={jobSheet === "setup"} onOpenChange={(open) => !open && setJobSheet(null)} onDone={() => setJobSheet(null)} />
    </div>
  );
}

function JobActionRow({ icon, disabled, onClick, children }: { icon: ReactNode; disabled?: boolean; onClick(): void; children: ReactNode }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="row-interactive flex min-h-13 w-full items-center gap-3 px-4 py-2 text-start text-body font-medium text-link [--row-text-inset:3rem] disabled:opacity-50 disabled:hover:bg-transparent [&>svg]:shrink-0"
    >
      {icon}
      {children}
    </button>
  );
}
