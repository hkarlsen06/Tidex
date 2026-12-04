// The writes the iOS JobsRepository and SnapshotsRepository make, sent straight to Convex.
// Every call resolves to `null` on success or the localized message to show.
import { api } from "@convex/_generated/api";
import type { PayPeriods, StoredPayPeriod } from "@payroll";
import type { FunctionArgs } from "convex/server";
import { useMutation } from "convex/react";
import { useMemo } from "react";
import { errorCode } from "@/data/errors";
import { newId } from "@/data/ids";
import type { JobRow, WageSnapshotRow } from "@/data/reads";
import { useViewer } from "@/data/viewer";
import { type ClearableColumn, PAYROLL_REVISION, type RowChanges, useWrites, type WriteResult } from "@/data/writes";
import type { MessageKey } from "@/i18n";
import { payErrorMessage } from "../errors";
import type { WageSnapshotWrite } from "../model/planner";
import { isCalendarMonth, type PaydayTimeline } from "../model/schedule";
import { snapshotInsertRow, snapshotUpdate } from "../model/settings";
import type { SnapshotSettings } from "../model/types";

type JobColumns = { set: RowChanges<"jobs">; clear: ClearableColumn<"jobs">[] };
type SnapshotWriteArgs = FunctionArgs<typeof api.wageSnapshots.applyChange>["snapshots"][number];

/** LocalStoreActor.updateJobPayday: payday and history sync as one value. */
const paydayColumns = (timeline: PaydayTimeline): JobColumns =>
  timeline.paydayHistory.length > 0
    ? { set: { payroll_day: timeline.payrollDay, payday_history: timeline.paydayHistory }, clear: [] }
    : { set: { payroll_day: timeline.payrollDay }, clear: ["payday_history"] };

/** LocalStoreActor.changeJobPayPeriod with the periods already worked out. The calendar month is stored as no value. */
function payPeriodColumns(periods: PayPeriods): JobColumns {
  const columns: JobColumns = { set: {}, clear: [] };
  if (isCalendarMonth(periods.period)) columns.clear.push("pay_period");
  else columns.set.pay_period = periods.period as StoredPayPeriod;
  if (periods.periodHistory.length > 0) columns.set.pay_period_history = periods.periodHistory;
  else columns.clear.push("pay_period_history");
  return columns;
}

const withoutUndefined = <O extends object>(obj: O): O =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as O;

/** The planned writes as `wageSnapshots:applyChange` takes them, or null when a planned row is gone. */
function snapshotWriteArgs(jobId: string, writes: WageSnapshotWrite[], rows: WageSnapshotRow[]): SnapshotWriteArgs[] | null {
  const args: SnapshotWriteArgs[] = [];
  for (const write of writes) {
    if (write.kind === "create") {
      args.push({ kind: "insert", row: withoutUndefined({ ...snapshotInsertRow(jobId, write.settings), id: newId() }) });
      continue;
    }
    const row = rows.find((r) => r.id === write.id);
    if (!row) return null;
    const { set, clear } = snapshotUpdate(write.settings);
    args.push({ kind: "update", id: row.id, expected_revision: row.revision as number, set: withoutUndefined(set), ...(clear.length ? { clear } : {}) });
  }
  return args;
}

export type ActionResult = string | null;

/** A job write's outcome as copy; a conflict the helper could not rebase shows the iOS conflict copy. */
function messageFor(result: WriteResult<"jobs" | "wage_snapshots">, fallback?: MessageKey): ActionResult {
  switch (result.status) {
    case "ok":
    case "exists":
      return null;
    case "conflict":
      return payErrorMessage("conflict");
    case "error":
      return payErrorMessage(result.code, fallback);
  }
}

export type NewJobInput = {
  name: string;
  color: string;
  currency: string;
  payrollDay: number;
  halfTaxMonth: number | null;
  monthlyGoal?: number;
};

/** `JobBaselineSnapshotInput`: what a job's first wage snapshot holds. */
export type BaselineInput = SnapshotSettings;

export type DeletionPreview = {
  job_id: string;
  job_name: string;
  confirmation_token: string;
  user_shifts: number;
  recurring_shifts: number;
  payroll_adjustments: number;
  wage_snapshots: number;
};

export function useJobActions() {
  const viewer = useViewer();
  const jobs = useWrites("jobs");
  const snapshots = useWrites("wage_snapshots");
  const deleteArchived = useMutation(api.jobs.deleteArchived);
  const applyChange = useMutation(api.wageSnapshots.applyChange);

  return useMemo(() => {
    const updateJob = async (job: JobRow, set: RowChanges<"jobs">, clear?: ClearableColumn<"jobs">[], fallback?: MessageKey) =>
      messageFor(await jobs.update({ id: job.id, revision: job.revision as number }, set, clear), fallback);

    /** JobsRepository.createJob: next sort order; the first live job becomes the default. */
    const createJob = async (input: NewJobInput, activeJobs: JobRow[]): Promise<{ job: JobRow } | { error: string }> => {
      const result = await jobs.insert({
        name: input.name.trim(),
        color: input.color,
        currency: input.currency,
        is_default: activeJobs.length === 0,
        sort_order: Math.max(-1, ...activeJobs.map((j) => j.sort_order)) + 1,
        payroll_day: input.payrollDay,
        ...(input.halfTaxMonth !== null ? { half_tax_month: input.halfTaxMonth } : {}),
        ...(input.monthlyGoal !== undefined ? { monthly_goal: input.monthlyGoal } : {}),
      });
      if (result.status === "ok" || result.status === "exists") return { job: result.row as JobRow };
      return { error: messageFor(result)! };
    };

    const insertBaseline = async (jobId: string, baseline: BaselineInput) =>
      messageFor(await snapshots.insert(snapshotInsertRow(jobId, { ...baseline, fromDate: null })), "settings.pay.error.saveFailed");

    return {
      createJob,
      insertBaseline,

      /**
       * JobsRepository.completePaySetup: the payday and half-tax month, then the baseline. The
       * server keeps a job's currency, so a job made with the wrong one keeps it (see the report).
       */
      async completePaySetup(job: JobRow, input: { payrollDay: number; halfTaxMonth: number | null; baseline: BaselineInput }, hasBaseline: boolean) {
        const set: RowChanges<"jobs"> = { payroll_day: input.payrollDay };
        if (input.halfTaxMonth !== null) set.half_tax_month = input.halfTaxMonth;
        const scheduleError = await updateJob(job, set, input.halfTaxMonth === null ? ["half_tax_month"] : undefined);
        if (scheduleError || hasBaseline) return scheduleError;
        return await insertBaseline(job.id, input.baseline);
      },

      /** Name and colour, and the payday when the Add job flow changes it after creating the job. */
      updateMetadata: (job: JobRow, name: string, color: string, payrollDay?: number) =>
        updateJob(job, { name: name.trim(), color, ...(payrollDay !== undefined ? { payroll_day: payrollDay } : {}) }),

      /**
       * One live default: the old default goes first, or the server refuses the new one. iOS swaps
       * both in one local transaction, so when the target fails the old default is put back rather
       * than leaving the account without one.
       */
      async setDefault(target: JobRow, all: JobRow[]): Promise<ActionResult> {
        const demoted: JobRow[] = [];
        for (const other of all.filter((j) => j.id !== target.id && j.is_default)) {
          const error = await updateJob(other, { is_default: false });
          if (error) return error;
          demoted.push(other);
        }
        const error = await updateJob(target, { is_default: true });
        if (error) for (const job of demoted) await updateJob(job, { is_default: true });
        return error;
      },

      /** LocalStoreActor.archiveJob: an archived job is never the default. */
      archive: (job: JobRow) => updateJob(job, { archived_at: new Date().toISOString(), is_default: false }),

      restore: (job: JobRow, activeJobs: JobRow[]) =>
        updateJob(job, { sort_order: Math.max(-1, ...activeJobs.map((j) => j.sort_order)) + 1 }, ["archived_at"]),

      /** LocalStoreActor.reorderJobs: each job's index becomes its sort order. */
      async reorder(ordered: JobRow[]): Promise<ActionResult> {
        for (const [index, job] of ordered.entries()) {
          if (job.sort_order === index) continue;
          const error = await updateJob(job, { sort_order: index });
          if (error) return error;
        }
        return null;
      },

      async previewDeletion(jobId: string): Promise<{ preview: DeletionPreview } | { error: string }> {
        try {
          return { preview: (await deleteArchived({ job_id: jobId })) as DeletionPreview };
        } catch (error) {
          return { error: payErrorMessage(errorCode(error)) };
        }
      },

      async confirmDeletion(preview: DeletionPreview): Promise<ActionResult> {
        try {
          await deleteArchived({ job_id: preview.job_id, confirmation_token: preview.confirmation_token });
          return null;
        } catch (error) {
          return payErrorMessage(errorCode(error));
        }
      },

      updateHalfTaxMonth: (job: JobRow, month: number | null) =>
        month === null ? updateJob(job, {}, ["half_tax_month"]) : updateJob(job, { half_tax_month: month }),

      updatePayday: (job: JobRow, timeline: PaydayTimeline) => {
        const { set, clear } = paydayColumns(timeline);
        return updateJob(job, set, clear);
      },

      /**
       * PaySettingsViewModel.saveChange: the planned snapshot writes, then the payday, then the pay
       * period, in one transaction like the iOS store. Saved one by one, a failure part-way left a
       * plan half done, and planning again from the saved part dropped the rest.
       */
      async saveChange(
        job: JobRow,
        change: { writes: WageSnapshotWrite[]; rows: WageSnapshotRow[]; payday: PaydayTimeline | null; periods: PayPeriods | null },
      ): Promise<ActionResult> {
        const snapshotWrites = snapshotWriteArgs(job.id, change.writes, change.rows);
        if (snapshotWrites === null) return payErrorMessage(null, "settings.pay.error.updateFailed");
        const parts = [change.payday && paydayColumns(change.payday), change.periods && payPeriodColumns(change.periods)].filter((p) => p !== null);
        if (snapshotWrites.length === 0 && parts.length === 0) return null;
        const set = Object.assign({}, ...parts.map((p) => p.set)) as RowChanges<"jobs">;
        const clear = parts.flatMap((p) => p.clear);
        try {
          await applyChange({
            expected_user_id: viewer.id,
            payroll_revision: PAYROLL_REVISION,
            snapshots: snapshotWrites,
            ...(parts.length > 0 ? { job: { id: job.id, expected_revision: job.revision as number, set, ...(clear.length ? { clear } : {}) } } : {}),
          });
          return null;
        } catch (error) {
          return payErrorMessage(errorCode(error), "settings.pay.error.updateFailed");
        }
      },

      deleteSnapshot: async (row: WageSnapshotRow) =>
        messageFor(await snapshots.remove({ id: row.id, revision: row.revision as number }), "settings.pay.error.deleteFailed"),

      /** Removes a job made in the Add job flow that the user abandoned (discardIncompleteJob). */
      discardJob: async (job: JobRow) => messageFor(await jobs.remove({ id: job.id, revision: job.revision as number })),
    };
  }, [viewer.id, jobs, snapshots, deleteArchived, applyChange]);
}
