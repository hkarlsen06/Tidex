import { addDays, formatYMD, zonedInstant, zonedISODate, zonedWallClock } from "./dates";
import { analyzeShiftConflicts, type PricedShift, shiftGrossPay, shiftNetPay } from "./engine";

// Month totals as the app sums them. Port of PayrollEngine.summarizeShiftTotals and
// Date.hasShiftEnded (ios/TidexApp/Shared/Extensions/Date+Tidex.swift).

export type ShiftTotals = {
  gross: number;
  net: number;
  supplement: number;
  /** Pay of the shifts that have ended by `now`. */
  completedGross: number;
  completedNet: number;
};

export const ZERO_TOTALS: ShiftTotals = { gross: 0, net: 0, supplement: 0, completedGross: 0, completedNet: 0 };

const DATE_PART = /^\d+$/;

/** Date.fromDateAndTime: a local date and "HH:mm" or "HH:mm:ss" time, where 24:00 is the next midnight. */
function localDateTime(dateISO: string, time: string, timeZone: string): Date | null {
  const dateParts = dateISO.split("-");
  if (dateParts.length !== 3 || dateParts[0]!.length !== 4 || dateParts[1]!.length !== 2 || dateParts[2]!.length !== 2) {
    return null;
  }
  if (!dateParts.every((part) => DATE_PART.test(part))) return null;
  const [year, month, day] = dateParts.map(Number) as [number, number, number];
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const timeParts = time.split(":").filter((part) => part.length > 0);
  if (timeParts.length < 2 || timeParts.length > 3) return null;
  if (timeParts[0]!.length > 2 || timeParts[1]!.length !== 2 || (timeParts.length === 3 && timeParts[2]!.length !== 2)) {
    return null;
  }
  if (!timeParts.every((part) => /^[+-]?\d+$/.test(part))) return null;
  const [hours, minutes, seconds = 0] = timeParts.map(Number) as [number, number, number?];
  if (hours < 0 || hours > 24 || minutes < 0 || minutes > 59 || seconds < 0 || seconds > 59) return null;
  if (hours === 24 && (minutes !== 0 || seconds !== 0)) return null;

  const instant = zonedInstant(timeZone, year, month, day, hours === 24 ? 0 : hours, minutes, seconds);
  if (zonedISODate(instant, timeZone) !== formatYMD(year, month, day)) return null;
  if (hours !== 24) return instant;
  return zonedInstant(timeZone, ...nextDay(year, month, day), 0, minutes, seconds);
}

function nextDay(year: number, month: number, day: number): [number, number, number] {
  const next = addDays(formatYMD(year, month, day), 1);
  return [Number(next.slice(0, 4)), Number(next.slice(5, 7)), Number(next.slice(8, 10))];
}

/** When a shift ends. One that ends at or before its start time ends the next day. */
export function shiftEndInstant(dateISO: string, startTime: string, endTime: string, timeZone: string): Date | null {
  const end = localDateTime(dateISO, endTime, timeZone);
  const start = localDateTime(dateISO, startTime, timeZone);
  if (end === null || start === null) return null;
  if (end > start) return end;
  const wall = zonedWallClock(end, timeZone);
  return zonedInstant(timeZone, ...nextDay(wall.year, wall.month, wall.day), wall.hour, wall.minute, wall.second);
}

export function hasShiftEnded(
  shift: { shift_date: string; start_time: string; end_time: string },
  now: Date,
  timeZone: string,
): boolean {
  const end = shiftEndInstant(shift.shift_date, shift.start_time, shift.end_time, timeZone);
  return end !== null && end <= now;
}

export type SummarizeOptions = {
  /** Precomputed exclusions. Conflicts are analyzed when missing. */
  excludedShiftIds?: Set<string>;
  /** Applies only to shifts priced outside the engine, which carry no calculation context. */
  halfTaxMonth: number | null;
  /** The month the shifts were worked, 1-12. */
  earningsMonth: number;
  now: Date;
  timeZone: string;
};

/** Gross, net and supplement of the shifts that count, and of those that have ended. Unrounded. */
export function summarizeShiftTotals(shifts: PricedShift[], options: SummarizeOptions): ShiftTotals {
  const excluded = options.excludedShiftIds ?? analyzeShiftConflicts(shifts).excludedIds;
  const included = shifts.filter((shift) => !excluded.has(shift.shift.id));
  const completed = included.filter((shift) => hasShiftEnded(shift.shift, options.now, options.timeZone));
  const net = (list: PricedShift[]) =>
    list.reduce((sum, shift) => sum + shiftNetInMonth(shift, options.earningsMonth, options.halfTaxMonth), 0);
  return {
    gross: included.reduce((sum, shift) => sum + shiftGrossPay(shift), 0),
    net: net(included),
    supplement: included.reduce((sum, shift) => sum + shift.computed.supplementPay, 0),
    completedGross: completed.reduce((sum, shift) => sum + shiftGrossPay(shift), 0),
    completedNet: net(completed),
  };
}

/**
 * A shift's net as a month's totals count it. An engine-priced shift already has its payout
 * month's tax. Others are taxed as if paid the month after `earningsMonth`.
 */
export function shiftNetInMonth(shift: PricedShift, earningsMonth: number, halfTaxMonth: number | null): number {
  if (shift.calculationContext !== null) return shiftNetPay(shift);
  const payoutMonth = earningsMonth >= 12 ? 1 : earningsMonth + 1;
  const gross = shiftGrossPay(shift);
  if (!shift.taxEnabled) return gross;
  const rate = Math.min(Math.max(shift.taxPercentage, 0), 100);
  return gross * (1 - (halfTaxMonth !== null && payoutMonth === halfTaxMonth ? rate / 2 : rate) / 100);
}

export function addTotals(a: ShiftTotals, b: ShiftTotals): ShiftTotals {
  return {
    gross: a.gross + b.gross,
    net: a.net + b.net,
    supplement: a.supplement + b.supplement,
    completedGross: a.completedGross + b.completedGross,
    completedNet: a.completedNet + b.completedNet,
  };
}
