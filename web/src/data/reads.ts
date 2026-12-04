import { api } from "@convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import { useQuery } from "convex/react";
import { useOptionalViewer } from "./viewer";
import { PAYROLL_REVISION } from "./writes";

// The viewer's live rows, kept current by Convex. Each hook returns undefined while
// loading and null before the viewer exists. Rows have the shape sync:pull returns.

function useArgs() {
  return useOptionalViewer() ? { payroll_revision: PAYROLL_REVISION } : ("skip" as const);
}

/** Every job, archived ones included, in the iOS order (sort_order, then name). */
export const useJobs = () => useQuery(api.jobs.list, useArgs());
export const useShifts = () => useQuery(api.userShifts.list, useArgs());
export const useEvents = () => useQuery(api.events.list, useArgs());
export const useRecurringShifts = () => useQuery(api.recurringShifts.list, useArgs());
export const useWageSnapshots = () => useQuery(api.wageSnapshots.list, useArgs());
export const usePayrollAdjustments = () => useQuery(api.payrollAdjustments.list, useArgs());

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
