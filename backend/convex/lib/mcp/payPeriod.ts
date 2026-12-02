import { isNorwegianPublicHoliday } from "../shared/payroll/norwegianHolidays";
import { addDays, parseDate, ToolError } from "./shiftTimes";

// Port of ios/Shared/PayPeriod.swift so the MCP server computes the same pay windows,
// nominal payout dates and half-tax months as the iOS app.

export type StoredPayPeriod =
  | { type: "monthly"; startDay: number; payoutMonthOffset: 0 | 1 }
  | { type: "biweekly"; anchorEnd: string; payoutDelayDays: number };

export type PayWindow = {
  start: string;
  end: string;
  /** Nominal payday before weekend and holiday adjustment. Used for tax lookups. */
  payoutDate: string;
  /** 1-12 month of payoutDate. */
  payoutMonth: number;
};

export type PaydayChange = { until: string; payroll_day: number };

/** A window ending on or before `until` was in `pay_period`. Later windows use jobs.pay_period. */
export type PayPeriodChange = { until: string; pay_period: StoredPayPeriod };

export type PayPeriods = { period: StoredPayPeriod; periodHistory: PayPeriodChange[] };

export type PayoutSchedule = PayPeriods & {
  payrollDay: number;
  paydayHistory: PaydayChange[];
};

export const PAYDAY_HISTORY_LIMIT = 50;
export const PAY_PERIOD_HISTORY_LIMIT = 50;

export const CALENDAR_MONTH_PERIOD: StoredPayPeriod = { type: "monthly", startDay: 1, payoutMonthOffset: 1 };

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** Parses a stored jobs.pay_period column, falling back to calendar month like PayPeriod.swift. */
export function parseStoredPayPeriod(stored: unknown): StoredPayPeriod {
  const p = (stored ?? {}) as Record<string, unknown>;
  const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? v : Number.NaN);
  if (
    p.type === "biweekly" &&
    typeof p.anchorEnd === "string" &&
    isValidISODate(p.anchorEnd) &&
    int(p.payoutDelayDays) >= 0 &&
    int(p.payoutDelayDays) <= 27
  ) {
    return { type: "biweekly", anchorEnd: p.anchorEnd, payoutDelayDays: p.payoutDelayDays as number };
  }
  if (
    p.type === "monthly" &&
    int(p.startDay) >= 1 &&
    int(p.startDay) <= 28 &&
    (p.payoutMonthOffset === 0 || p.payoutMonthOffset === 1)
  ) {
    return { type: "monthly", startDay: p.startDay as number, payoutMonthOffset: p.payoutMonthOffset };
  }
  return CALENDAR_MONTH_PERIOD;
}

/** A pay_period as the app writes it, with no other keys. */
function isStoredPayPeriod(value: unknown): value is StoredPayPeriod {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const p = value as Record<string, unknown>;
  const keys = Object.keys(p).sort().join(",");
  const int = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
  if (p.type === "monthly") {
    return keys === "payoutMonthOffset,startDay,type" && int(p.startDay, 1, 28) && int(p.payoutMonthOffset, 0, 1);
  }
  return (
    p.type === "biweekly" &&
    keys === "anchorEnd,payoutDelayDays,type" &&
    typeof p.anchorEnd === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(p.anchorEnd) &&
    isValidISODate(p.anchorEnd) &&
    int(p.payoutDelayDays, 0, 27)
  );
}

export function isPayPeriodHistory(value: unknown): value is PayPeriodChange[] {
  if (!Array.isArray(value) || value.length > PAY_PERIOD_HISTORY_LIMIT) return false;
  return value.every((entry, i) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return false;
    const e = entry as Record<string, unknown>;
    return (
      Object.keys(e).sort().join(",") === "pay_period,until" &&
      typeof e.until === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(e.until) &&
      isValidISODate(e.until) &&
      isStoredPayPeriod(e.pay_period) &&
      (i === 0 || (value[i - 1] as PayPeriodChange).until < e.until)
    );
  });
}

export function samePayPeriod(a: StoredPayPeriod, b: StoredPayPeriod): boolean {
  return a.type === "monthly"
    ? b.type === "monthly" && a.startDay === b.startDay && a.payoutMonthOffset === b.payoutMonthOffset
    : b.type === "biweekly" && a.anchorEnd === b.anchorEnd && a.payoutDelayDays === b.payoutDelayDays;
}

/** Drops entries that keep the period of the stretch after them, like PayPeriodTimeline.init. */
export function canonicalPayPeriods(period: StoredPayPeriod, history: PayPeriodChange[]): PayPeriods {
  const next = [...history.slice(1).map((c) => c.pay_period), period];
  return { period, periodHistory: history.filter((c, i) => !samePayPeriod(c.pay_period, next[i]!)) };
}

/** The stored history canonicalised against the stored current period, or none if invalid. */
export function payPeriodsFor(job: { pay_period?: unknown; pay_period_history?: unknown } | undefined): PayPeriods {
  const period = parseStoredPayPeriod(job?.pay_period);
  const stored = job?.pay_period_history;
  return canonicalPayPeriods(period, isPayPeriodHistory(stored) ? stored : []);
}

export function isPaydayHistory(value: unknown): value is PaydayChange[] {
  if (!Array.isArray(value) || value.length > PAYDAY_HISTORY_LIMIT) return false;
  return value.every((entry, i) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return false;
    const e = entry as Record<string, unknown>;
    return (
      Object.keys(e).sort().join(",") === "payroll_day,until" &&
      typeof e.until === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(e.until) &&
      isValidISODate(e.until) &&
      Number.isInteger(e.payroll_day) &&
      (e.payroll_day as number) >= 1 &&
      (e.payroll_day as number) <= 31 &&
      (i === 0 || (value[i - 1] as PaydayChange).until < e.until)
    );
  });
}

export function parsePaydayHistory(stored: unknown): PaydayChange[] {
  return isPaydayHistory(stored) ? stored : [];
}

export function payoutScheduleFor(
  job: { payroll_day?: number; pay_period?: unknown; pay_period_history?: unknown; payday_history?: unknown } | undefined,
  fallbackPayrollDay?: number,
): PayoutSchedule {
  return {
    ...payPeriodsFor(job),
    payrollDay: job?.payroll_day ?? fallbackPayrollDay ?? 15,
    paydayHistory: parsePaydayHistory(job?.payday_history),
  };
}

export function paydayForWindowEnding(schedule: PayoutSchedule, windowEnd: string): number {
  return schedule.paydayHistory.find((c) => c.until >= windowEnd)?.payroll_day ?? schedule.payrollDay;
}

function isValidISODate(value: string): boolean {
  try {
    parseDate(value, "date");
    return true;
  } catch {
    return false;
  }
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatYMD(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${pad2(month)}-${pad2(day)}`;
}

function dateParts(iso: string): { year: number; month: number; day: number } {
  return {
    year: Number(iso.slice(0, 4)),
    month: Number(iso.slice(5, 7)),
    day: Number(iso.slice(8, 10)),
  };
}

function prevYearMonth(year: number, month: number): { year: number; month: number } {
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

function nextYearMonth(year: number, month: number): { year: number; month: number } {
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

function daysBetween(fromISO: string, toISO: string): number {
  return Math.round((Date.parse(`${toISO}T00:00:00Z`) - Date.parse(`${fromISO}T00:00:00Z`)) / 86_400_000);
}

/** Matches PayoutSchedule.canPayInEndMonth. */
function effectivePayoutMonthOffset(startDay: number, storedOffset: 0 | 1, payrollDay: number): 0 | 1 {
  return startDay > 1 && payrollDay >= startDay ? storedOffset : 1;
}

type Bounds = { start: string; end: string };

/** The days paid under one period. `first` is null before the earliest change, `last` for the current period. */
type Stretch = { period: StoredPayPeriod; first: string | null; last: string | null };

function stretchAt(periods: PayPeriods, index: number): Stretch {
  const history = periods.periodHistory;
  const first = index > 0 ? addDays(history[index - 1]!.until, 1) : null;
  const entry = history[index];
  return entry === undefined
    ? { period: periods.period, first, last: null }
    : { period: entry.pay_period, first, last: entry.until };
}

function stretchContaining(periods: PayPeriods, dateISO: string): Stretch {
  const index = periods.periodHistory.findIndex((c) => c.until >= dateISO);
  return stretchAt(periods, index === -1 ? periods.periodHistory.length : index);
}

function clip(stretch: Stretch, natural: Bounds): Bounds | null {
  const start = stretch.first !== null && stretch.first > natural.start ? stretch.first : natural.start;
  const end = stretch.last !== null && stretch.last < natural.end ? stretch.last : natural.end;
  return start <= end ? { start, end } : null;
}

function monthlyBounds(startDay: number, startYear: number, startMonth: number): Bounds {
  const next = nextYearMonth(startYear, startMonth);
  return { start: formatYMD(startYear, startMonth, startDay), end: addDays(formatYMD(next.year, next.month, startDay), -1) };
}

function biweeklyBounds(anchorEnd: string, blockOffset: number): Bounds {
  const end = addDays(anchorEnd, blockOffset * 14);
  return { start: addDays(end, -13), end };
}

/** The period's own window around a day, before a change cuts it. */
function naturalBounds(period: StoredPayPeriod, dateISO: string): Bounds {
  if (period.type === "monthly") {
    const { year, month, day } = dateParts(dateISO);
    const startYM = day < period.startDay ? prevYearMonth(year, month) : { year, month };
    return monthlyBounds(period.startDay, startYM.year, startYM.month);
  }
  return biweeklyBounds(period.anchorEnd, Math.ceil(daysBetween(period.anchorEnd, dateISO) / 14) || 0);
}

/** The natural windows that can be paid in a month. A monthly payout is 0 or 1 months after the period ends. */
function naturalBoundsPossiblyPaidIn(period: StoredPayPeriod, year: number, month: number): Bounds[] {
  if (period.type === "monthly") {
    return [prevYearMonth(year, month), { year, month }]
      .map((endYM) => (period.startDay === 1 ? endYM : prevYearMonth(endYM.year, endYM.month)))
      .map((startYM) => monthlyBounds(period.startDay, startYM.year, startYM.month));
  }
  const firstDay = formatYMD(year, month, 1);
  const lastDay = formatYMD(year, month, daysInMonth(year, month));
  let block = Math.ceil((daysBetween(period.anchorEnd, firstDay) - period.payoutDelayDays) / 14) || 0;
  const bounds: Bounds[] = [];
  for (;;) {
    const b = biweeklyBounds(period.anchorEnd, block);
    if (addDays(b.end, period.payoutDelayDays) > lastDay) return bounds;
    bounds.push(b);
    block += 1;
  }
}

/** A window cut short by a pay period change is paid when its whole period would have been. */
function windowIn(schedule: PayoutSchedule, stretch: Stretch, natural: Bounds): PayWindow | null {
  const bounds = clip(stretch, natural);
  if (bounds === null) return null;
  const { period } = stretch;
  const payrollDay = paydayForWindowEnding(schedule, bounds.end);
  let payoutDate: string;
  if (period.type === "monthly") {
    const endParts = dateParts(natural.end);
    let payout = { year: endParts.year, month: endParts.month };
    const offset = effectivePayoutMonthOffset(period.startDay, period.payoutMonthOffset, payrollDay);
    for (let i = 0; i < offset; i++) payout = nextYearMonth(payout.year, payout.month);
    const clampedDay = Math.min(Math.max(payrollDay, 1), daysInMonth(payout.year, payout.month));
    payoutDate = formatYMD(payout.year, payout.month, clampedDay);
  } else {
    payoutDate = addDays(natural.end, period.payoutDelayDays);
  }
  return { ...bounds, payoutDate, payoutMonth: Number(payoutDate.slice(5, 7)) };
}

/** The pay window containing a worked date (matches PayoutSchedule.window(containing:)). */
export function payWindowForDate(schedule: PayoutSchedule, dateISO: string): PayWindow {
  const stretch = stretchContaining(schedule, dateISO);
  return windowIn(schedule, stretch, naturalBounds(stretch.period, dateISO))!;
}

/** Nominal payout date for a worked date (matches PayoutSchedule.payoutDate(for:)). */
export function payoutDateForDate(schedule: PayoutSchedule, dateISO: string): string {
  return payWindowForDate(schedule, dateISO).payoutDate;
}

/** Windows whose nominal payday falls in the month, earliest first (matches windows(paidInYear:month:)). */
export function payWindowsPaidInMonth(schedule: PayoutSchedule, year: number, month: number): PayWindow[] {
  const monthKey = formatYMD(year, month, 1).slice(0, 7);
  return schedule.periodHistory
    .map((_, i) => stretchAt(schedule, i))
    .concat(stretchAt(schedule, schedule.periodHistory.length))
    .flatMap((stretch) =>
      naturalBoundsPossiblyPaidIn(stretch.period, year, month).flatMap((b) => windowIn(schedule, stretch, b) ?? []),
    )
    .filter((w) => w.payoutDate.startsWith(monthKey))
    .sort((a, b) => a.start.localeCompare(b.start));
}

/**
 * Matches PayrollDateAdjuster.swift: a payday on a weekend, a Monday or a Norwegian public holiday
 * moves back to the closest Tuesday to Friday that is not a holiday.
 */
export function adjustedPayoutDate(nominal: string): string {
  let date = nominal;
  for (let i = 0; i < 10; i++) {
    const day = new Date(`${date}T00:00:00Z`);
    const weekday = day.getUTCDay();
    if (weekday >= 2 && weekday <= 5 && !isNorwegianPublicHoliday(day)) break;
    date = addDays(date, -1);
  }
  return date;
}

/**
 * The first window not paid out by `today`: the earliest window whose adjusted payday is today or
 * later. Today's own window may already be paid early before a weekend or holiday. Matches the first choice in the app's Change payday sheet.
 */
export function firstUnpaidWindow(schedule: PayoutSchedule, today: string): PayWindow {
  let first = payWindowForDate(schedule, today);
  while (adjustedPayoutDate(first.payoutDate) < today) first = payWindowForDate(schedule, addDays(first.end, 1));
  for (;;) {
    const previous = payWindowForDate(schedule, addDays(first.start, -1));
    if (adjustedPayoutDate(previous.payoutDate) < today) return first;
    first = previous;
  }
}

/** Drops entries that keep the payday of the stretch after them, like PaydayTimeline.init. */
export function canonicalPaydays(payrollDay: number, history: PaydayChange[]): { payrollDay: number; paydayHistory: PaydayChange[] } {
  const nextDays = [...history.slice(1).map((c) => c.payroll_day), payrollDay];
  return { payrollDay, paydayHistory: history.filter((c, i) => c.payroll_day !== nextDays[i]) };
}

/**
 * Port of PaydayTimeline.changingPayday: the window containing `firstWindowDate` (or the next one
 * when the date is inside a window) and every later window are paid on `newDay`. Earlier windows
 * keep the payday they had, recorded in the returned history.
 */
export function changingPayday(
  schedule: PayoutSchedule,
  newDay: number,
  firstWindowDate: string,
): { payrollDay: number; paydayHistory: PaydayChange[] } {
  const current = canonicalPaydays(schedule.payrollDay, schedule.paydayHistory);
  const canonical = { ...schedule, ...current };
  const window = payWindowForDate(canonical, firstWindowDate);
  const start = window.start === firstWindowDate ? window.start : addDays(window.end, 1);
  const lastOldEnd = addDays(start, -1);
  const kept = current.paydayHistory.filter((c) => c.until < lastOldEnd);
  const boundary = { until: lastOldEnd, payroll_day: paydayForWindowEnding(canonical, lastOldEnd) };
  return canonicalPaydays(newDay, [...kept, boundary]);
}

/**
 * What a new payday written on `today` stores, as the app records it: payouts already received
 * keep their date and the rest move to `newDay`. Two-weekly jobs have their own paydays, so the
 * day is stored as given. A day that is already current, or already pays the next payout, leaves
 * the job as it is, so restating it never cancels a planned change.
 */
export function paydayChangedOn(
  schedule: PayoutSchedule,
  newDay: number,
  today: string,
): { payrollDay: number; paydayHistory: PaydayChange[] } {
  const unchanged = { payrollDay: schedule.payrollDay, paydayHistory: schedule.paydayHistory };
  if (newDay === schedule.payrollDay) return unchanged;
  if (schedule.period.type === "biweekly") return { payrollDay: newDay, paydayHistory: schedule.paydayHistory };
  const firstUnpaid = firstUnpaidWindow(schedule, today);
  if (newDay === paydayForWindowEnding(schedule, firstUnpaid.end)) return unchanged;
  const changed = changingPayday(schedule, newDay, firstUnpaid.start);
  if (changed.paydayHistory.length > PAYDAY_HISTORY_LIMIT) {
    throw new ToolError(`The job already has ${PAYDAY_HISTORY_LIMIT} payday changes. Remove one in the Tidex app first.`);
  }
  return changed;
}

/**
 * Port of PayPeriodTimeline.changingPayPeriod: windows up to the end of the window containing
 * `lastWindowEnd` keep the period they had, and later ones use `period`. null applies `period` to
 * every window.
 */
export function changingPayPeriod(periods: PayPeriods, period: StoredPayPeriod, lastWindowEnd: string | null): PayPeriods {
  if (lastWindowEnd === null) return { period, periodHistory: [] };
  const current = canonicalPayPeriods(periods.period, periods.periodHistory);
  const stretch = stretchContaining(current, lastWindowEnd);
  const lastOldEnd = clip(stretch, naturalBounds(stretch.period, lastWindowEnd))!.end;
  const kept = current.periodHistory.filter((c) => c.until < lastOldEnd);
  return canonicalPayPeriods(period, [...kept, { until: lastOldEnd, pay_period: stretch.period }]);
}

/**
 * What a new pay period written on `today` stores, as the app records it: periods already paid
 * keep their period and the rest use the new one. A period that is already current, or already
 * pays the next payout, leaves the job as it is, so restating it never cancels a planned change.
 */
export function payPeriodChangedOn(schedule: PayoutSchedule, period: StoredPayPeriod, today: string): PayPeriods {
  const unchanged = { period: schedule.period, periodHistory: schedule.periodHistory };
  if (samePayPeriod(period, schedule.period)) return unchanged;
  const firstUnpaid = firstUnpaidWindow(schedule, today);
  if (samePayPeriod(period, stretchContaining(schedule, firstUnpaid.end).period)) return unchanged;
  const changed = changingPayPeriod(schedule, period, addDays(firstUnpaid.start, -1));
  if (changed.periodHistory.length > PAY_PERIOD_HISTORY_LIMIT) {
    throw new ToolError(`The job already has ${PAY_PERIOD_HISTORY_LIMIT} pay period changes. Remove one in the Tidex app first.`);
  }
  return changed;
}

/**
 * What save_job stores for a pay_period and payroll_day written on `today`. The pay period
 * changes first, so a new payday applies to the windows of the new period.
 */
export function payChangedOn(
  schedule: PayoutSchedule,
  change: { period?: StoredPayPeriod; payrollDay?: number },
  today: string,
): PayoutSchedule {
  const periods = change.period === undefined ? schedule : { ...schedule, ...payPeriodChangedOn(schedule, change.period, today) };
  return change.payrollDay === undefined ? periods : { ...periods, ...paydayChangedOn(periods, change.payrollDay, today) };
}

/** The pay_period_history to store, if the stored one is valid but not canonical. undefined clears it. */
export function canonicalPayPeriodHistoryFix(job: {
  pay_period?: unknown;
  pay_period_history?: unknown;
}): { pay_period_history?: PayPeriodChange[] } {
  const stored = job.pay_period_history;
  if (!isPayPeriodHistory(stored)) return {};
  const { periodHistory } = payPeriodsFor(job);
  if (periodHistory.length === stored.length) return {};
  return { pay_period_history: periodHistory.length > 0 ? periodHistory : undefined };
}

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
