import { api } from "@convex/_generated/api";
import { hasShiftEnded, zonedISODate } from "@payroll";
import { useMutation } from "convex/react";
import { useCallback, useRef } from "react";
import { destination } from "@/app/storage";
import { errorMessage } from "@/data/errors";
import { newId } from "@/data/ids";
import { type JobRow, useRecurringShifts, useShifts } from "@/data/reads";
import { useSettingsWrites, useUserSettings } from "@/data/settings";
import { useViewer } from "@/data/viewer";
import { useWrites } from "@/data/writes";
import { celebrateDates, celebrateFirstShift, isFirstShiftSave } from "@/features/celebration";
import { type BaselineInput, useJobActions } from "@/features/pay/data/useJobActions";
import { browserTimeZone, usePayData } from "@/features/pay/data/usePayData";
import { payErrorMessage } from "@/features/pay/errors";
import { snapshotInsertRow, snapshotUpdate } from "@/features/pay/model/settings";
import { t } from "@/i18n";
import { DEMO_PAYROLL_DAY } from "./demoPay";
import { type CarriedShift, carriedShift, onboardingDraft, preferredCurrency } from "./storage";
import { useFunnel } from "./useFunnel";

export type SaveStatus = { kind: "idle" } | { kind: "saving" } | { kind: "success" } | { kind: "error"; message: string };

export type SetupInput = {
  jobName: string;
  jobColor: string;
  /** The job's currency: kr for a tariff, else the one picked. */
  jobCurrency: string;
  /** The account's currency. */
  currency: string;
  baseline: BaselineInput;
};

/** The job the setup saved the wage to, and what the pay assumptions note needs. */
export type SavedSetup = { job: JobRow; baseline: BaselineInput };

/**
 * OnboardingSaveManager: the job and its baseline wage, the settings row, the friends-only
 * shortcut, the carried demo shift, and finishing onboarding. Every call returns the message
 * to show when it fails, or null. Each is safe to repeat: the job, the baseline and each
 * carried date keep their id, so a retry never saves one twice.
 */
export function useOnboardingSetup() {
  const pay = usePayData();
  const settings = useUserSettings();
  const actions = useJobActions();
  const snapshots = useWrites("wage_snapshots");
  const shiftWrites = useWrites("user_shifts");
  const settingsWrites = useSettingsWrites();
  const shifts = useShifts();
  const recurring = useRecurringShifts();
  const finishMutation = useMutation(api.users.finishOnboarding);
  const viewer = useViewer();
  const funnel = useFunnel();

  const latest = useRef({ pay, settings, shifts, recurring });
  latest.current = { pay, settings, shifts, recurring };
  const setupJob = useRef<JobRow | null>(null);
  const baselineId = useRef(newId());
  const shiftIds = useRef(new Map<string, string>());
  const savedDates = useRef(new Set<string>());

  const saveSetup = useCallback(
    async (input: SetupInput): Promise<{ error: string } | { saved: SavedSetup }> => {
      const fallback = t("onboarding.success.errorMessage");
      const data = latest.current.pay;
      if (!data) return { error: fallback };

      let job = setupJob.current ?? data.activeJobs.find((j) => j.is_default) ?? data.activeJobs[0] ?? null;
      if (job) {
        if (job.name !== input.jobName || job.color !== input.jobColor) {
          const failed = await actions.updateMetadata(job, { name: input.jobName, color: input.jobColor });
          if (failed) return { error: failed };
          job = { ...job, name: input.jobName, color: input.jobColor };
        }
      } else {
        const created = await actions.createJob(
          { name: input.jobName, color: input.jobColor, currency: input.jobCurrency, payrollDay: DEMO_PAYROLL_DAY, halfTaxMonth: null },
          [],
        );
        if ("error" in created) return { error: created.error };
        job = created.job;
      }
      setupJob.current = job;

      const existing = data.snapshotsFor(job.id).find((s) => s.from_date == null);
      if (existing) {
        const { set, clear } = snapshotUpdate(input.baseline);
        const result = await snapshots.update({ id: existing.id, revision: existing.revision as number }, set, clear);
        if (result.status !== "ok") return { error: result.status === "error" ? payErrorMessage(result.code, "onboarding.success.errorMessage") : fallback };
      } else {
        const result = await snapshots.insert({ ...snapshotInsertRow(job.id, input.baseline), id: baselineId.current });
        if (result.status === "error") return { error: payErrorMessage(result.code, "onboarding.success.errorMessage") };
        if (result.status === "conflict") return { error: fallback };
      }

      if (latest.current.settings === null) {
        const result = await settingsWrites.update({ currency: input.currency, payroll_day: DEMO_PAYROLL_DAY });
        if (result.status !== "ok") return { error: result.status === "error" ? result.message : fallback };
      }
      return { saved: { job, baseline: input.baseline } };
    },
    [actions, snapshots, settingsWrites],
  );

  /** The friends-only choice: start on Friends, with the currency when the account has no settings yet. */
  const saveFriendsOnly = useCallback(
    async (currency: string): Promise<string | null> => {
      const result = await settingsWrites.update({
        default_startup_tab: "sharing",
        ...(latest.current.settings === null ? { currency } : {}),
      });
      return result.status === "ok" ? null : result.status === "error" ? result.message : t("onboarding.success.errorMessage");
    },
    [settingsWrites],
  );

  /** One shift per carried date on the setup job, like the Add screen; a retry skips the dates already saved. */
  const keepCarriedShift = useCallback(
    async (shift: CarriedShift, jobId: string): Promise<string | null> => {
      const failure = t("onboarding.success.shiftSaveFailed");
      const first = isFirstShiftSave(latest.current.shifts, latest.current.recurring);
      // The ids go to storage before the writes, so a reload part-way through retries with them and the server answers "exists".
      const stored = carriedShift.read()?.ids ?? {};
      for (const date of shift.dates) shiftIds.current.set(date, shiftIds.current.get(date) ?? shift.ids?.[date] ?? stored[date] ?? newId());
      carriedShift.write({ ...shift, ids: Object.fromEntries(shiftIds.current) });
      for (const date of shift.dates) {
        if (savedDates.current.has(date)) continue;
        const id = shiftIds.current.get(date)!;
        const result = await shiftWrites.insert({ id, job_id: jobId, shift_date: date, start_time: shift.startTime, end_time: shift.endTime });
        if (result.status === "error" || result.status === "conflict") return failure;
        savedDates.current.add(date);
        void funnel.recordShiftCreated("manual", viewer.id);
      }
      celebrateDates(shift.dates);
      if (first) celebrateFirstShift();
      // Home features only a shift that has not ended this month, so any other lands on Schedule.
      const now = new Date();
      const month = zonedISODate(now, browserTimeZone()).slice(0, 7);
      const landsOnHome = shift.dates.some(
        (date) => date.startsWith(month) && !hasShiftEnded({ shift_date: date, start_time: shift.startTime, end_time: shift.endTime }, now, browserTimeZone()),
      );
      if (!landsOnHome) destination.save("/schedule");
      return null;
    },
    [shiftWrites, funnel, viewer.id],
  );

  /** Marks onboarding finished on the server and drops what setup kept. The gate then opens the app, at `then` when given. */
  const finish = useCallback(
    async (then?: string): Promise<string | null> => {
      if (then) destination.save(then);
      try {
        await finishMutation({});
      } catch (error) {
        return errorMessage(error, "onboarding.success.errorMessage");
      }
      onboardingDraft.clear();
      preferredCurrency.clear();
      carriedShift.clear();
      return null;
    },
    [finishMutation],
  );

  return { ready: pay !== undefined && settings !== undefined, saveSetup, saveFriendsOnly, keepCarriedShift, finish };
}
