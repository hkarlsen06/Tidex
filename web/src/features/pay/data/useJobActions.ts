// The writes the iOS JobsRepository and SnapshotsRepository make, sent straight to Convex.
// Every call resolves to `null` on success or the localized message to show.
import { api } from "@convex/_generated/api";
import type { PayPeriods } from "@payroll";
import { useMutation } from "convex/react";
import { useMemo } from "react";
import { errorCode } from "@/data/errors";
import type { JobRow, WageSnapshotRow } from "@/data/reads";
import { useViewer } from "@/data/viewer";
import { asOneWrite, type ClearableColumn, PAYROLL_REVISION, type RowChanges, type RowVersion, useWrites, type WriteResult } from "@/data/writes";
import { type MessageKey, t } from "@/i18n";
import { payErrorMessage } from "../errors";
import { WageChangePlanError, type WageSnapshotWrite } from "../model/planner";
import type { PaydayTimeline } from "../model/schedule";
import { snapshotInsertRow } from "../model/settings";
import type { SnapshotSettings } from "../model/types";
import { paydayColumns, payChangeJobColumns } from "./jobColumns";
import { sendPlannedChange } from "./payChange";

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
  const setDefaultJob = useMutation(api.jobs.setDefault);

  return useMemo(() => {
    /**
     * Sends `set` and `clear` against `current`. Pass the whole row as a sheet opened with it to send
     * only the columns that differ from it, so a value another device saved since stays.
     */
    const updateJob = async (current: RowVersion | JobRow, set: RowChanges<"jobs">, clear?: ClearableColumn<"jobs">[], fallback?: MessageKey) =>
      messageFor(await jobs.update(current as RowVersion, set, clear), fallback);
    const version = (job: JobRow): RowVersion => ({ id: job.id, revision: job.revision as number });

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
       * `opening` is the job as the setup opened with it.
       */
      async completePaySetup(opening: JobRow, input: { payrollDay: number; halfTaxMonth: number | null; baseline: BaselineInput }, hasBaseline: boolean) {
        const set: RowChanges<"jobs"> = { payroll_day: input.payrollDay };
        if (input.halfTaxMonth !== null) set.half_tax_month = input.halfTaxMonth;
        const scheduleError = await updateJob(opening, set, input.halfTaxMonth === null ? ["half_tax_month"] : undefined);
        if (scheduleError || hasBaseline) return scheduleError;
        return await insertBaseline(opening.id, input.baseline);
      },

      /** Name and colour, and the payday when the Add job flow changes it after creating the job. Absent fields stay as they are. */
      updateMetadata: (job: JobRow, changes: { name?: string; color?: string; payrollDay?: number }) =>
        updateJob(version(job), {
          ...(changes.name !== undefined ? { name: changes.name.trim() } : {}),
          ...(changes.color !== undefined ? { color: changes.color } : {}),
          ...(changes.payrollDay !== undefined ? { payroll_day: changes.payrollDay } : {}),
        }),

      /** JobsRepository.setDefaultJob: the server swaps the default in one transaction, as the iOS store does. */
      async setDefault(target: JobRow): Promise<ActionResult> {
        try {
          await asOneWrite(() => setDefaultJob({ expected_user_id: viewer.id, id: target.id, payroll_revision: PAYROLL_REVISION }));
          return null;
        } catch (error) {
          return payErrorMessage(errorCode(error));
        }
      },

      /** LocalStoreActor.archiveJob: an archived job is never the default. */
      archive: (job: JobRow) => updateJob(version(job), { archived_at: new Date().toISOString(), is_default: false }),

      restore: (job: JobRow, activeJobs: JobRow[]) =>
        updateJob(version(job), { sort_order: Math.max(-1, ...activeJobs.map((j) => j.sort_order)) + 1 }, ["archived_at"]),

      /** LocalStoreActor.reorderJobs: each job's index becomes its sort order. */
      async reorder(ordered: JobRow[]): Promise<ActionResult> {
        for (const [index, job] of ordered.entries()) {
          if (job.sort_order === index) continue;
          const error = await updateJob(version(job), { sort_order: index });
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

      /**
       * Writes `timeline`, made by `edit` over `job`. When another device changed the job first,
       * `edit` is made again over the server's row, so the paydays that device saved stay.
       */
      updatePayday: async (job: JobRow, timeline: PaydayTimeline, edit: (job: JobRow) => PaydayTimeline) => {
        const { set, clear } = paydayColumns(timeline);
        return messageFor(await jobs.update(version(job), set, clear, (row) => paydayColumns(edit(row))));
      },

      /**
       * PaySettingsViewModel.saveChange and the editor's half-tax month: the snapshot writes `plan`
       * makes over the job's snapshots, then the payday, pay period and half-tax month, in one
       * transaction like the iOS store. Saved one by one, a failure part-way left a plan half done,
       * and planning again from the saved part dropped the rest. When another device changed the
       * job's snapshots since `rows`, the change is planned again over the server's (see
       * sendPlannedChange).
       */
      async saveChange(
        job: JobRow,
        change: {
          plan: (rows: WageSnapshotRow[]) => WageSnapshotWrite[];
          rows: WageSnapshotRow[];
          payday: PaydayTimeline | null;
          periods: PayPeriods | null;
          halfTaxMonth?: number | null;
        },
      ): Promise<ActionResult> {
        const columns = payChangeJobColumns(change);
        try {
          const saved = await sendPlannedChange(job.id, change.rows, change.plan, columns !== null, (planned) =>
            asOneWrite(() =>
              applyChange({
                expected_user_id: viewer.id,
                payroll_revision: PAYROLL_REVISION,
                job_id: job.id,
                ...planned,
                ...(columns
                  ? { job: { id: job.id, expected_revision: job.revision as number, set: columns.set, ...(columns.clear.length ? { clear: columns.clear } : {}) } }
                  : {}),
              }),
            ),
          );
          return saved ? null : payErrorMessage("conflict");
        } catch (error) {
          if (error instanceof WageChangePlanError) {
            return t(error.code === "dateTaken" ? "settings.pay.error.dateConflict" : "settings.pay.error.updateFailed");
          }
          return payErrorMessage(errorCode(error), "settings.pay.error.updateFailed");
        }
      },

      deleteSnapshot: async (row: WageSnapshotRow) =>
        messageFor(await snapshots.remove({ id: row.id, revision: row.revision as number }), "settings.pay.error.deleteFailed"),

      /** Removes a job made in the Add job flow that the user abandoned (discardIncompleteJob). */
      discardJob: async (job: JobRow) => messageFor(await jobs.remove({ id: job.id, revision: job.revision as number })),
    };
  }, [viewer.id, jobs, snapshots, deleteArchived, applyChange, setDefaultJob]);
}
