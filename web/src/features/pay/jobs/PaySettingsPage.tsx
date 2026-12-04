// Port of Features/Settings/Pay/PaySettingsView.swift and the parts of PaySettingsViewModel it drives.
import { Link, useNavigate } from "@tanstack/react-router";
import { Archive, CheckCircle2, CircleAlert, Pencil } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { type JobRow, useShifts, type WageSnapshotRow } from "@/data/reads";
import { t } from "@/i18n";
import { Button, confirm, ErrorBanner, Page, PageHeader } from "@/ui";
import { SkeletonRows } from "@/ui/Skeleton";
import { useJobActions } from "../data/useJobActions";
import { jobSchedule, type PayData, todayISO, usePayData } from "../data/usePayData";
import { type PayChange, WageSnapshotEditorSheet, type WageEditorRoute } from "../editor/WageSnapshotEditorSheet";
import { changeItems, changing, type PayChangeItem, usesAgreement } from "../model/changeItems";
import { planWrites, WageChangePlanError } from "../model/planner";
import {
  changingPayPeriod,
  exceedsPeriodHistoryLimit,
  paydayChangeLastDay,
  paydayChanges,
  type PaydayTimeline,
  type PaydayTimelineChange,
  removingPaydayChange,
  sameTimeline,
  timeline as paydayTimeline,
} from "../model/schedule";
import { isBaseline, mergeHistory, paySettingsContext, processSnapshots } from "../model/timeline";
import { PAYDAY_HISTORY_LIMIT, PAY_PERIOD_HISTORY_LIMIT } from "@payroll";
import { PaydayChangeDetailSheet, PaydayCorrectionSheet } from "../payout";
import {
  AddPayChangeButton,
  CurrentPayCard,
  isBiweekly,
  PayChangeChecklistSheet,
  PaySettingsJobHeader,
  PaySettingsSection,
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
 * opening gets a new key so its state starts fresh.
 */
function usePresentation() {
  const [state, setState] = useState<{ sheet: Presentation | null; open: boolean; key: number }>({ sheet: null, open: false, key: 0 });
  return {
    ...state,
    present: (sheet: Presentation) => setState((s) => ({ sheet, open: true, key: s.key + 1 })),
    close: () => setState((s) => ({ ...s, open: false })),
  };
}

export function PaySettingsPage({ jobId }: { jobId: string }) {
  const data = usePayData();
  const job = data?.jobs.find((j) => j.id === jobId);

  return (
    <Page width="content">
      <PageHeader title={t("settings.pay.title")} back={{ to: "/settings/jobs" }} />
      {!data ? (
        <SkeletonRows rows={4} />
      ) : !job || job.archived_at != null ? (
        <div className="flex flex-col items-start gap-3 rounded-lg bg-surface p-4">
          <p className="text-body text-text-2">{t("settings.pay.chooseJob.unavailable")}</p>
          <Link to="/settings/jobs" className="text-body font-medium text-link">
            {t("settings.pay.manage_jobs.title")}
          </Link>
        </div>
      ) : (
        <JobPaySettings key={job.id} job={job} data={data} />
      )}
    </Page>
  );
}

function JobPaySettings({ job, data }: { job: JobRow; data: PayData }) {
  const actions = useJobActions();
  const navigate = useNavigate();
  const allShifts = useShifts();
  const today = todayISO();
  const [reviewDate, setReviewDate] = useState(today);
  const [error, setError] = useState<string | null>(null);
  const [editingJob, setEditingJob] = useState(false);
  const [settingUp, setSettingUp] = useState(false);
  const [busy, setBusy] = useState(false);
  const presentation = usePresentation();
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
  const schedule = useMemo(() => jobSchedule(job, data.fallbackPayrollDay), [job, data.fallbackPayrollDay]);
  const currentTimeline = paydayTimeline(schedule.payrollDay, schedule.paydayHistory);
  const halfTaxMonth = job.half_tax_month ?? null;
  const isConfigured = data.isConfigured(job.id);
  const activeJobs = data.activeJobs;
  const canArchive = !job.is_default && activeJobs.length > 1;
  const canSetDefault = !job.is_default && isConfigured;
  const entries = useMemo(() => processSnapshots(snapshots, currency, today), [snapshots, currency, today]);
  const history = useMemo(() => mergeHistory(entries, paydayChanges(schedule), today), [entries, schedule, today]);
  const shifts = useMemo(() => (allShifts ?? []).filter((s) => s.job_id === job.id && s.deleted_at == null), [allShifts, job.id]);

  const agreementToday = usesAgreement(paySettingsContext(today, snapshots, schedule, halfTaxMonth).wageSnapshot, currency);
  const biweekly = isBiweekly(schedule.period);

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
    sheet.present({ kind: "editor", route: { kind: "change", items, from: todayISO() } });
  };

  async function writePayday(timeline: PaydayTimeline): Promise<boolean> {
    if (sameTimeline(timeline, currentTimeline)) return true;
    if (timeline.paydayHistory.length > PAYDAY_HISTORY_LIMIT) {
      setError(t("settings.pay.payday.limit", PAYDAY_HISTORY_LIMIT));
      return false;
    }
    const failed = await actions.updatePayday(job, timeline);
    if (failed) setError(failed);
    return !failed;
  }

  /** PaySettingsViewModel.saveChange: the wage entry, then the payday, then the pay period. */
  async function saveChange(change: PayChange): Promise<boolean> {
    setError(null);
    const periods = change.payPeriod ? changingPayPeriod(schedule, change.payPeriod.period, change.payPeriod.afterWindowEnding) : null;
    if (periods && exceedsPeriodHistoryLimit(periods)) {
      setError(t("settings.pay.period.limit", PAY_PERIOD_HISTORY_LIMIT));
      return false;
    }

    let savedAny = false;
    const partial = () => {
      if (savedAny) sheet.close();
      return false;
    };
    if (change.snapshot) {
      let writes;
      try {
        writes = planWrites(change.snapshot.target, change.snapshot.settings, snapshots);
      } catch (e) {
        setError(
          e instanceof WageChangePlanError && e.code === "dateTaken" ? t("settings.pay.error.dateConflict") : t("settings.pay.error.updateFailed"),
        );
        return false;
      }
      if (writes.length > 0) {
        const failed = await actions.applySnapshotWrites(job.id, writes, snapshots);
        if (failed) {
          setError(failed);
          return false;
        }
        savedAny = true;
      }
    }
    if (change.payday) {
      if (!(await writePayday(change.payday))) return partial();
      savedAny = true;
    }
    if (periods) {
      const failed = await actions.changePayPeriods(job, periods);
      if (failed) {
        setError(failed);
        return partial();
      }
    }
    sheet.close();
    return true;
  }

  async function savePayday(timeline: PaydayTimeline): Promise<boolean> {
    setError(null);
    if (!(await writePayday(timeline))) return false;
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
    const failed = await actions.deleteSnapshot(snapshot);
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

  async function archive() {
    const confirmed = await confirm({
      title: t("settings.pay.jobActions.archiveConfirmTitle"),
      message: t("settings.pay.jobActions.archiveConfirmMessage"),
      confirmLabel: t("settings.pay.jobActions.archive"),
      cancelLabel: t("common.cancel"),
    });
    if (confirmed && (await runJobAction(() => actions.archive(job)))) void navigate({ to: "/settings/jobs" });
  }

  const presented = sheet.sheet;
  const entry = presented?.kind === "entry" ? entries.find((e) => e.id === presented.snapshotId) : undefined;
  const sheetError = sheet.open ? error : null;

  return (
    <div className="flex flex-col gap-6 pb-12">
      <PaySettingsJobHeader name={job.name} color={job.color} isDefault={job.is_default} isConfigured={isConfigured} />

      {error && !sheet.open && <ErrorBanner onDismiss={() => setError(null)}>{error}</ErrorBanner>}

      {isConfigured ? (
        <>
          <CurrentPayCard
            date={reviewDate}
            onDateChange={setReviewDate}
            snapshots={snapshots}
            currency={currency}
            schedule={schedule}
            halfTaxMonth={halfTaxMonth}
            today={today}
            onOpen={(item) => sheet.present({ kind: "setup", item })}
          />
          <div className="flex flex-col gap-3">
            <AddPayChangeButton onClick={() => sheet.present({ kind: "whatChanged" })} />
            <WageHistoryTimeline
              items={history}
              currency={currency}
              onSelect={(snapshot) => sheet.present({ kind: "entry", snapshotId: snapshot.id })}
              onSelectPayday={(change) => sheet.present({ kind: "paydayChange", change })}
            />
          </div>
        </>
      ) : (
        <section className="flex flex-col items-start gap-2 rounded-lg bg-surface p-4">
          <CircleAlert className="size-7 text-warning" aria-hidden />
          <h2 className="text-title3 font-semibold text-text">{t("settings.pay.setup.finishTitle")}</h2>
          <p className="text-subheadline text-text-2">{t("settings.pay.setup.finishDescription")}</p>
          <Button block className="mt-2" onClick={() => setSettingUp(true)}>
            {t("settings.pay.setup.finishButton")}
          </Button>
        </section>
      )}

      <PaySettingsSection title={t("settings.pay.jobActions.title")} footer={managementHint}>
        <JobActionRow icon={<Pencil className="size-5" aria-hidden />} onClick={() => setEditingJob(true)}>
          {t("settings.pay.edit_job.title")}
        </JobActionRow>
        {!job.is_default && (
          <JobActionRow
            icon={<CheckCircle2 className="size-5" aria-hidden />}
            disabled={!canSetDefault || busy}
            onClick={() => void runJobAction(() => actions.setDefault(job, activeJobs))}
          >
            {t("settings.pay.jobActions.setDefault")}
          </JobActionRow>
        )}
        <JobActionRow icon={<Archive className="size-5" aria-hidden />} disabled={!canArchive || busy} onClick={() => void archive()}>
          {t("settings.pay.jobActions.archive")}
        </JobActionRow>
      </PaySettingsSection>

      {presented?.kind === "whatChanged" && (
        <PayChangeChecklistSheet key={sheet.key} open={sheet.open} items={changeItems(agreementToday, biweekly)} onContinue={startChange} onCancel={sheet.close} />
      )}
      {presented?.kind === "setup" && (
        <PaySetupSheet
          key={sheet.key}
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
          key={sheet.key}
          open={sheet.open}
          route={presented.route}
          snapshots={snapshots}
          schedule={schedule}
          currency={currency}
          saveError={sheetError}
          halfTaxMonth={{
            month: halfTaxMonth,
            save: async (month) => {
              const failed = await actions.updateHalfTaxMonth(job, month);
              if (failed) setError(failed);
              return !failed;
            },
          }}
          shiftCount={shiftCount}
          today={today}
          onSave={saveChange}
          onCancel={sheet.close}
        />
      )}
      {presented?.kind === "entry" && entry && (
        <WageEntryDetailSheet
          key={sheet.key}
          open={sheet.open}
          entry={entry}
          currency={currency}
          shiftCount={shiftCount(entry.snapshot)}
          onCorrect={() => sheet.present({ kind: "editor", route: { kind: "correct", snapshot: entry.snapshot } })}
          onDelete={() => void deleteEntry(entry.snapshot)}
          onClose={sheet.close}
        />
      )}
      {presented?.kind === "paydayChange" && (
        <PaydayChangeDetailSheet
          key={sheet.key}
          open={sheet.open}
          change={presented.change}
          schedule={schedule}
          through={paydayChangeLastDay(schedule, presented.change)}
          onEdit={() => sheet.present({ kind: "correctPayday", change: presented.change })}
          onRemove={async () => {
            if (!(await savePayday(removingPaydayChange(currentTimeline, presented.change.lastWindowEnd)))) sheet.close();
          }}
          onClose={sheet.close}
        />
      )}
      {presented?.kind === "correctPayday" && (
        <PaydayCorrectionSheet
          key={sheet.key}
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

      {editingJob && (
        <EditJobSheet
          job={job}
          open
          usesTariff={snapshots.some((s) => s.wage_level != null)}
          onSave={(name, color) => actions.updateMetadata(job, name, color)}
          onClose={() => setEditingJob(false)}
        />
      )}
      {settingUp && <JobPaySetupSheet jobId={job.id} open onOpenChange={(open) => !open && setSettingUp(false)} onDone={() => setSettingUp(false)} />}
    </div>
  );
}

function JobActionRow({ icon, disabled, onClick, children }: { icon: ReactNode; disabled?: boolean; onClick(): void; children: ReactNode }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex min-h-13 w-full items-center gap-3 px-4 text-start text-body font-medium text-link transition-colors hover:bg-surface-2/60 disabled:opacity-45 disabled:hover:bg-transparent"
    >
      {icon}
      {children}
    </button>
  );
}
