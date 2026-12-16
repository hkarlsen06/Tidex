import { isValidISODate } from "./dates";
/**
 * The values the pay editors and the MCP server let someone choose. ios/Shared/PayLimits.swift holds
 * the same numbers for the iOS editors, and the pay-engine vectors fail when the two differ. Saved
 * rows can hold older values outside these ranges, and both engines read those the same way.
 */
export const PAY_LIMITS = {
  breakThresholdHours: { min: 1, max: 12, step: 0.5 },
  breakMinutes: { min: 5, max: 120, step: 5 },
  breakOffsetMinutes: { min: 0, max: 720, step: 15 },
  dailyOvertimeHours: { min: 1, max: 24, step: 0.5 },
} as const;

/** The break threshold both engines use when a saved one is missing, negative or not a number. */
export const DEFAULT_BREAK_THRESHOLD_HOURS = 5.5;
export const DEFAULT_BREAK_MINUTES = 30;

/** A first day for the daily threshold that the engines read, a real date as YYYY-MM-DD. */
export const isValidDailyThresholdFrom = (date: unknown): date is string => isValidISODate(date);

/** A daily overtime threshold the engines accept. Anything else turns the job's overtime off. */
export function isValidDailyThreshold(hours: number): boolean {
  return Number.isFinite(hours) && hours > 0 && hours <= 24;
}
