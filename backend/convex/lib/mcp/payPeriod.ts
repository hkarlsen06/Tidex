import * as shared from "../shared/payroll/payPeriod";
import { daysInMonth, formatYMD, zonedWallClock } from "../shared/payroll/dates";
import { ToolError } from "./shiftTimes";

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
  const pad = (n: number) => String(n).padStart(2, "0");
  try {
    const { year, month, day, hour, minute } = zonedWallClock(at, timeZone || "UTC");
    return { today: formatYMD(year, month, day), now: `${pad(hour)}:${pad(minute)}` };
  } catch {
    return { today: at.toISOString().slice(0, 10), now: at.toISOString().slice(11, 16) };
  }
}
