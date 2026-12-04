import * as shared from "../shared/payroll/payPeriod";
import { daysInMonth, formatYMD } from "../shared/payroll/dates";
import { ToolError } from "./shiftTimes";

export {
  adjustedPayoutDate,
  CALENDAR_MONTH_PERIOD,
  canonicalPaydays,
  canonicalPayPeriodHistoryFix,
  canonicalPayPeriods,
  changingPayday,
  changingPayPeriod,
  firstUnpaidWindow,
  isPaydayHistory,
  isPayPeriodHistory,
  PAY_PERIOD_HISTORY_LIMIT,
  PAYDAY_HISTORY_LIMIT,
  paydayForWindowEnding,
  parsePaydayHistory,
  parseStoredPayPeriod,
  payoutDateForDate,
  payoutScheduleFor,
  payPeriodsFor,
  payWindowForDate,
  payWindowsPaidInMonth,
  samePayPeriod,
} from "../shared/payroll/payPeriod";
export type {
  PaydayChange,
  PayoutSchedule,
  PayPeriodChange,
  PayPeriods,
  PayWindow,
  StoredPayPeriod,
} from "../shared/payroll/payPeriod";

export { daysInMonth };

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

function asToolError<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (error instanceof shared.PayHistoryLimitError) throw new ToolError(error.message);
    throw error;
  }
}

export const paydayChangedOn: typeof shared.paydayChangedOn = (...args) =>
  asToolError(() => shared.paydayChangedOn(...args));

export const payPeriodChangedOn: typeof shared.payPeriodChangedOn = (...args) =>
  asToolError(() => shared.payPeriodChangedOn(...args));

export const payChangedOn: typeof shared.payChangedOn = (...args) => asToolError(() => shared.payChangedOn(...args));

/** Parses YYYY-MM into its calendar bounds. */
export function parseMonth(value: unknown, field = "month"): { monthKey: string; year: number; month: number; from: string; to: string } {
  const match = typeof value === "string" ? MONTH.exec(value) : null;
  if (match === null) throw new ToolError(`${field} must be YYYY-MM, like 2026-11.`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  return {
    monthKey: value as string,
    year,
    month,
    from: formatYMD(year, month, 1),
    to: formatYMD(year, month, daysInMonth(year, month)),
  };
}

export function weekdayName(dateISO: string): (typeof WEEKDAYS)[number] {
  return WEEKDAYS[new Date(`${dateISO}T00:00:00Z`).getUTCDay()]!;
}

/** Current local date (YYYY-MM-DD) and clock time (HH:mm) in an IANA time zone (UTC fallback). */
export function localNowInTimeZone(timeZone: string | null | undefined, at: Date = new Date()): { today: string; now: string } {
  if (!timeZone) {
    return { today: at.toISOString().slice(0, 10), now: at.toISOString().slice(11, 16) };
  }
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(at);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    const hour = get("hour") === "24" ? "00" : get("hour");
    return {
      today: `${get("year")}-${get("month")}-${get("day")}`,
      now: `${hour}:${get("minute")}`,
    };
  } catch {
    return {
      today: at.toISOString().slice(0, 10),
      now: at.toISOString().slice(11, 16),
    };
  }
}
