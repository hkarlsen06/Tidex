// What the pay screens need on top of the engine's payPeriod module: neighbouring windows, the
// payday history as a list of changes, and the corrections the payday sheets make. Ports of the
// parts of Shared/PayPeriod.swift, Models/PayPeriod+App.swift and Models/PaydayTimeline.swift
// the engine does not export. Window math itself always goes through the engine.
import {
  addDays,
  adjustedPayoutDate,
  canonicalPaydays,
  changingPayday as engineChangingPayday,
  changingPayPeriod as engineChangingPayPeriod,
  firstUnpaidWindow,
  paydayForWindowEnding,
  payWindowForDate,
  PAY_PERIOD_HISTORY_LIMIT,
  type PaydayChange,
  type PayoutSchedule,
  type PayPeriodChange,
  type PayPeriods,
  type PayWindow,
  type StoredPayPeriod,
} from "@payroll";

export type { PaydayChange, PayoutSchedule, PayPeriodChange, PayPeriods, PayWindow, StoredPayPeriod };

/** Payday with its history, canonical like PaydayTimeline.init. */
export type PaydayTimeline = { payrollDay: number; paydayHistory: PaydayChange[] };

/** One recorded payday move (PaydayTimeline.Change). */
export type PaydayTimelineChange = {
  /** End of the last window paid on `oldDay`. Identifies the change in the history. */
  lastWindowEnd: string;
  /** Start of the first window paid on `newDay`, in the job's pay periods. */
  firstWindowStart: string;
  oldDay: number;
  newDay: number;
};

export const timeline = (payrollDay: number, history: PaydayChange[]): PaydayTimeline =>
  canonicalPaydays(payrollDay, history);

export const withPaydays = (schedule: PayoutSchedule, t: PaydayTimeline): PayoutSchedule => ({
  ...schedule,
  payrollDay: t.payrollDay,
  paydayHistory: t.paydayHistory,
});

export const windowContaining = (schedule: PayoutSchedule, dateISO: string): PayWindow => payWindowForDate(schedule, dateISO);

export const previousWindow = (schedule: PayoutSchedule, window: PayWindow): PayWindow =>
  payWindowForDate(schedule, addDays(window.start, -1));

export const nextWindow = (schedule: PayoutSchedule, window: PayWindow): PayWindow =>
  payWindowForDate(schedule, addDays(window.end, 1));

/** The pay period a worked day is paid under. */
export function periodOn(periods: PayPeriods, dateISO: string): StoredPayPeriod {
  return periods.periodHistory.find((c) => c.until >= dateISO)?.pay_period ?? periods.period;
}

/** The earliest window whose nominal payday is on or after the date: the first payout a tax change from that date reaches. */
export function firstWindowPaidOnOrAfter(schedule: PayoutSchedule, dateISO: string): PayWindow {
  let first = payWindowForDate(schedule, dateISO);
  for (;;) {
    const previous = previousWindow(schedule, first);
    if (previous.payoutDate < dateISO) return first;
    first = previous;
  }
}

/** Where a tax change starts by default: today, or the day after a payout already received early. */
export function taxChangeStart(schedule: PayoutSchedule, today: string): string {
  const received = previousWindow(schedule, firstUnpaidWindow(schedule, today));
  const dayAfter = addDays(received.payoutDate, 1);
  return dayAfter > today ? dayAfter : today;
}

export { adjustedPayoutDate, firstUnpaidWindow, paydayForWindowEnding };

/** PaydayTimeline.changes(periods:): each recorded move, starting with the first window of the job's periods after it. */
export function paydayChanges(schedule: PayoutSchedule): PaydayTimelineChange[] {
  const t = timeline(schedule.payrollDay, schedule.paydayHistory);
  const s = withPaydays(schedule, t);
  const nextDays = [...t.paydayHistory.slice(1).map((c) => c.payroll_day), t.payrollDay];
  return t.paydayHistory.map((entry, i) => {
    const window = payWindowForDate(s, entry.until);
    const first = window.end > entry.until ? window : nextWindow(s, window);
    return { lastWindowEnd: entry.until, firstWindowStart: first.start, oldDay: entry.payroll_day, newDay: nextDays[i]! };
  });
}

/** PaydayTimeline.changingPayday: `newDay` from the window containing `firstWindowDate` (or the next one). */
export function changingPayday(schedule: PayoutSchedule, newDay: number, firstWindowDate: string): PaydayTimeline {
  return engineChangingPayday(schedule, newDay, firstWindowDate);
}

/** PaydayTimeline.correctingPayday: rewrites the payday of the stretch holding the window. */
export function correctingPayday(t: PaydayTimeline, newDay: number, windowEnd: string): PaydayTimeline {
  const index = t.paydayHistory.findIndex((c) => c.until >= windowEnd);
  if (index === -1) return timeline(newDay, t.paydayHistory);
  const corrected = t.paydayHistory.map((c, i) => (i === index ? { until: c.until, payroll_day: newDay } : c));
  return timeline(t.payrollDay, corrected);
}

/** PaydayTimeline.removingChange: the change's windows go back to the payday before it. */
export function removingPaydayChange(t: PaydayTimeline, lastWindowEnd: string): PaydayTimeline {
  const index = t.paydayHistory.findIndex((c) => c.until === lastWindowEnd);
  if (index === -1) return t;
  const restored = t.paydayHistory[index]!.payroll_day;
  const remaining = t.paydayHistory.filter((_, i) => i !== index);
  if (index < remaining.length) {
    remaining[index] = { until: remaining[index]!.until, payroll_day: restored };
    return timeline(t.payrollDay, remaining);
  }
  return timeline(restored, remaining);
}

/** The day before the next change's first window, or null for the latest change. */
export function paydayChangeLastDay(schedule: PayoutSchedule, change: PaydayTimelineChange): string | null {
  const next = paydayChanges(schedule).find((c) => c.lastWindowEnd > change.lastWindowEnd);
  return next ? addDays(next.firstWindowStart, -1) : null;
}

export const sameTimeline = (a: PaydayTimeline, b: PaydayTimeline): boolean =>
  a.payrollDay === b.payrollDay &&
  a.paydayHistory.length === b.paydayHistory.length &&
  a.paydayHistory.every((c, i) => c.until === b.paydayHistory[i]!.until && c.payroll_day === b.paydayHistory[i]!.payroll_day);

export const samePeriod = (a: StoredPayPeriod, b: StoredPayPeriod): boolean =>
  a.type === "monthly"
    ? b.type === "monthly" && a.startDay === b.startDay && a.payoutMonthOffset === b.payoutMonthOffset
    : b.type === "biweekly" && a.anchorEnd === b.anchorEnd && a.payoutDelayDays === b.payoutDelayDays;

export const isCalendarMonth = (p: StoredPayPeriod) => p.type === "monthly" && p.startDay === 1 && p.payoutMonthOffset === 1;

/** PayPeriodTimeline.changingPayPeriod. */
export function changingPayPeriod(periods: PayPeriods, period: StoredPayPeriod, lastWindowEnd: string | null): PayPeriods {
  return engineChangingPayPeriod(periods, period, lastWindowEnd);
}

export const exceedsPeriodHistoryLimit = (periods: PayPeriods) => periods.periodHistory.length > PAY_PERIOD_HISTORY_LIMIT;

/** PayoutSchedule.canPayInEndMonth: payday has to come after the period's last day. */
export const canPayInEndMonth = (startDay: number, payrollDay: number) => startDay > 1 && payrollDay >= startDay;

/** The adjusted (bank-day) payout date of a window. */
export const adjustedPayout = (window: PayWindow) => adjustedPayoutDate(window.payoutDate);
