import { api } from "@convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import { type ConvexReactClient, useQuery } from "convex/react";
import { useOptionalViewer } from "./viewer";
import { PAYROLL_REVISION } from "@payroll/revision";

// The viewer's live rows, kept current by Convex. Each hook returns undefined while
// loading and null before the viewer exists. Rows have the shape sync:pull returns.

// prewarmLists and the hooks share these, because Convex reuses a subscription only for equal arguments.
const LIST_ARGS = { payroll_revision: PAYROLL_REVISION };

function useArgs() {
  return useOptionalViewer() ? LIST_ARGS : ("skip" as const);
}

/** Every job, archived ones included, in the iOS order (sort_order, then name). */
export const useJobs = () => useQuery(api.jobs.list, useArgs());
export const useShifts = () => useQuery(api.userShifts.list, useArgs());
export const useEvents = () => useQuery(api.events.list, useArgs());
export const useRecurringShifts = () => useQuery(api.recurringShifts.list, useArgs());
export const useWageSnapshots = () => useQuery(api.wageSnapshots.list, useArgs());
export const usePayrollAdjustments = () => useQuery(api.payrollAdjustments.list, useArgs());

/** How long prewarmed lists stay subscribed while the gate decides: its loading cap. */
const PREWARM_MS = 15_000;

/**
 * Starts loading the lists the first screens read, before the viewer is known. Nothing reads the
 * results here, so a list that throws payroll_update_required still throws in the screen that
 * uses it, inside the router's error screen.
 */
export function prewarmLists(convex: ConvexReactClient) {
  for (const query of [
    api.jobs.list,
    api.wageSnapshots.list,
    api.userShifts.list,
    api.recurringShifts.list,
    api.payrollAdjustments.list,
    api.events.list,
  ]) {
    convex.prewarmQuery({ query, args: LIST_ARGS, extendSubscriptionFor: PREWARM_MS });
  }
}

/** notification_preferences, null when the viewer has none yet (the app then shows defaults). */
export function useNotificationPreferences() {
  return useQuery(api.notificationPreferences.mine, useOptionalViewer() ? {} : "skip");
}

export type JobRow = NonNullable<FunctionReturnType<typeof api.jobs.list>>[number];
export type ShiftRow = NonNullable<FunctionReturnType<typeof api.userShifts.list>>[number];
export type EventRow = NonNullable<FunctionReturnType<typeof api.events.list>>[number];
export type RecurringShiftRow = NonNullable<FunctionReturnType<typeof api.recurringShifts.list>>[number];
export type WageSnapshotRow = NonNullable<FunctionReturnType<typeof api.wageSnapshots.list>>[number];
export type PayrollAdjustmentRow = NonNullable<FunctionReturnType<typeof api.payrollAdjustments.list>>[number];
