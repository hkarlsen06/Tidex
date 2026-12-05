// Ports of Models/PaydayChangeDraft.swift and Models/PayoutChangeDraft.swift: the state of the
// "change payday / pay period" part of the editor and the payday correction sheet.
import { addDays, PAYDAY_HISTORY_LIMIT, type PayWindow, type StoredPayPeriod } from "@payroll";
import {
  changingPayday,
  changingPayPeriod,
  correctingPayday,
  exceedsPeriodHistoryLimit,
  firstUnpaidWindow,
  nextWindow,
  paydayChanges,
  paydayForWindowEnding,
  periodOn,
  previousWindow,
  samePeriod,
  sameTimeline,
  timeline,
  windowContaining,
  type PaydayTimeline,
  type PaydayTimelineChange,
  type PayoutSchedule,
  type PayPeriods,
} from "./schedule";

export type PayoutGap = {
  kind: "twoPayouts" | "noPayout";
  /** yyyy-MM-01 of the month with two payouts or none. */
  month: string;
  lastBefore: PayWindow;
  firstAfter: PayWindow;
};

export type PaydayChangeDraft = {
  current: PaydayTimeline;
  periods: PayPeriods;
  windowOptions: PayWindow[];
  mode: "change" | "fix";
  newDay: number;
  windowStart: string;
};

const scheduleOf = (periods: PayPeriods, t: PaydayTimeline): PayoutSchedule => ({
  ...periods,
  payrollDay: t.payrollDay,
  paydayHistory: t.paydayHistory,
});

/** The 24 windows before the first unpaid one and the 3 after it. */
function windowOptionsFor(schedule: PayoutSchedule, today: string): { windows: PayWindow[]; firstUnpaid: PayWindow } {
  const firstUnpaid = firstUnpaidWindow(schedule, today);
  const windows = [firstUnpaid];
  for (let i = 0; i < 24; i++) windows.unshift(previousWindow(schedule, windows[0]!));
  for (let i = 0; i < 3; i++) windows.push(nextWindow(schedule, windows.at(-1)!));
  return { windows, firstUnpaid };
}

/** `PaydayChangeDraft.init`. Editing a saved change corrects the payday for every pay period it covers. */
export function createPaydayDraft(
  current: PaydayTimeline,
  periods: PayPeriods,
  today: string,
  editing?: PaydayTimelineChange,
): PaydayChangeDraft {
  const canonical = timeline(current.payrollDay, current.paydayHistory);
  const schedule = scheduleOf(periods, canonical);
  const options = windowOptionsFor(schedule, today);
  if (editing) {
    return { current: canonical, periods, windowOptions: options.windows, mode: "fix", windowStart: editing.firstWindowStart, newDay: editing.newDay };
  }
  return {
    current: canonical,
    periods,
    windowOptions: options.windows,
    mode: "change",
    windowStart: options.firstUnpaid.start,
    newDay: paydayForWindowEnding(schedule, options.firstUnpaid.end),
  };
}

export const paydayCurrentSchedule = (d: PaydayChangeDraft) => scheduleOf(d.periods, d.current);
export const paydayChosenWindow = (d: PaydayChangeDraft) => windowContaining(paydayCurrentSchedule(d), d.windowStart);
export const paydayDayInEffect = (d: PaydayChangeDraft) => paydayForWindowEnding(paydayCurrentSchedule(d), paydayChosenWindow(d).end);

export function paydayResult(d: PaydayChangeDraft): PaydayTimeline {
  const chosen = paydayChosenWindow(d);
  return d.mode === "change"
    ? changingPayday(paydayCurrentSchedule(d), d.newDay, chosen.start)
    : correctingPayday(d.current, d.newDay, chosen.end);
}

/**
 * A payday edit made over the job's schedule as it is when the edit is saved. A sheet keeps the
 * schedule it opened with, and another device may have changed the job's paydays since.
 */
export type PaydayEdit = (schedule: PayoutSchedule) => PaydayTimeline;

/**
 * The draft's change or correction, made again over a newer schedule so its other paydays stay.
 * When the chosen window already has the new payday, the schedule stays as it is, so the later
 * paydays another device set stay too. A later change the sheet listed as replaced is still
 * replaced while the schedule has it.
 */
export const paydayEdit =
  (d: PaydayChangeDraft): PaydayEdit =>
  (schedule) => {
    const rebased = { ...d, current: timeline(schedule.payrollDay, schedule.paydayHistory), periods: schedule };
    const saved = paydayChanges(paydayCurrentSchedule(rebased));
    const replacesSaved = replacedChanges(d).some((r) => saved.some((c) => c.lastWindowEnd === r.lastWindowEnd && c.newDay === r.newDay));
    return replacesSaved || paydayHasChanges(rebased) ? paydayResult(rebased) : rebased.current;
  };

export const paydayResultSchedule = (d: PaydayChangeDraft) => scheduleOf(d.periods, paydayResult(d));

export function paydayHasChanges(d: PaydayChangeDraft): boolean {
  if (d.mode === "change" && d.newDay === paydayDayInEffect(d)) return false;
  return !sameTimeline(paydayResult(d), d.current);
}

export const paydayExceedsHistoryLimit = (d: PaydayChangeDraft) => paydayResult(d).paydayHistory.length > PAYDAY_HISTORY_LIMIT;

/** Saved changes a new change from the chosen window replaces. */
export function replacedChanges(d: PaydayChangeDraft): PaydayTimelineChange[] {
  if (d.mode !== "change" || !paydayHasChanges(d)) return [];
  const chosen = paydayChosenWindow(d);
  return paydayChanges(paydayCurrentSchedule(d)).filter((c) => c.lastWindowEnd >= chosen.start);
}

/** The stretch of days whose payday a correction rewrites. */
export function fixedStretch(d: PaydayChangeDraft): { from: string | null; through: string | null } {
  const history = d.current.paydayHistory;
  const chosen = paydayChosenWindow(d);
  const found = history.findIndex((c) => c.until >= chosen.end);
  const index = found === -1 ? history.length : found;
  return {
    from: index > 0 ? addDays(history[index - 1]!.until, 1) : null,
    through: index < history.length ? history[index]!.until : null,
  };
}

export function payoutGap(lastBefore: PayWindow, firstAfter: PayWindow): PayoutGap | null {
  const by = Number(lastBefore.payoutDate.slice(0, 4));
  const bm = Number(lastBefore.payoutDate.slice(5, 7));
  const ay = Number(firstAfter.payoutDate.slice(0, 4));
  const am = Number(firstAfter.payoutDate.slice(5, 7));
  const monthsApart = (ay - by) * 12 + am - bm;
  const ym = (y: number, m: number) => `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-01`;
  if (monthsApart === 0) return { kind: "twoPayouts", month: ym(by, bm), lastBefore, firstAfter };
  if (monthsApart >= 2) {
    const next = bm === 12 ? ym(by + 1, 1) : ym(by, bm + 1);
    return { kind: "noPayout", month: next, lastBefore, firstAfter };
  }
  return null;
}

export function paydayPayoutGaps(d: PaydayChangeDraft): PayoutGap[] {
  if (!paydayHasChanges(d)) return [];
  const chosen = paydayChosenWindow(d);
  const stretch = fixedStretch(d);
  const starts = d.mode === "change" ? [chosen.start] : [stretch.from, stretch.through === null ? null : addDays(stretch.through, 1)];
  const schedule = paydayResultSchedule(d);
  return starts.flatMap((start) => {
    if (start === null) return [];
    const firstAfter = windowContaining(schedule, start);
    const gap = payoutGap(previousWindow(schedule, firstAfter), firstAfter);
    return gap ? [gap] : [];
  });
}

// MARK: - Payday and pay period together

/** A new pay period and the end of the last pay period that keeps the old one. */
export type NewPayPeriod = { period: StoredPayPeriod; afterWindowEnding: string | null };

export type PayoutChangeDraft = {
  changesPayday: boolean;
  changesPeriod: boolean;
  payday: PaydayChangeDraft;
  /** The pay period from the chosen window on; follows the one in effect there until the user picks another. */
  period: StoredPayPeriod;
  firstUnpaidStart: string | null;
};

export function createPayoutDraft(schedule: PayoutSchedule, today: string, items: { payday: boolean; payPeriod: boolean }): PayoutChangeDraft {
  const payday = createPaydayDraft({ payrollDay: schedule.payrollDay, paydayHistory: schedule.paydayHistory }, schedule, today);
  return {
    changesPayday: items.payday && schedule.period.type !== "biweekly",
    changesPeriod: items.payPeriod,
    payday,
    period: periodOn(schedule, payday.windowStart),
    firstUnpaidStart: payday.windowOptions.length === 0 ? null : payday.windowStart,
  };
}

export const payoutIsEmpty = (d: PayoutChangeDraft) => !d.changesPayday && !d.changesPeriod;
export const periodInEffect = (d: PayoutChangeDraft) => periodOn(paydayCurrentSchedule(d.payday), d.payday.windowStart);

export function chooseWindow(d: PayoutChangeDraft, window: PayWindow): PayoutChangeDraft {
  const followsWindow = samePeriod(d.period, periodInEffect(d));
  const next = { ...d, payday: { ...d.payday, windowStart: window.start } };
  return followsWindow ? { ...next, period: periodInEffect(next) } : next;
}

/** Two-weekly pay has its own paydays, so a new two-weekly period drops the payday change. */
export const showsPayday = (d: PayoutChangeDraft) => d.changesPayday && d.period.type !== "biweekly";

export const payoutPaydayResult = (d: PayoutChangeDraft): PaydayTimeline | null =>
  showsPayday(d) && paydayHasChanges(d.payday) ? paydayResult(d.payday) : null;

export function payoutPeriodResult(d: PayoutChangeDraft): NewPayPeriod | null {
  if (!d.changesPeriod || samePeriod(d.period, periodInEffect(d))) return null;
  return { period: d.period, afterWindowEnding: addDays(paydayChosenWindow(d.payday).start, -1) };
}

/**
 * The new pay period made again over a newer schedule, or null when the schedule already has it
 * from the chosen pay period on. The editor keeps the schedule it opened with, and another device
 * may have set the period since, with later changes after it that saving would drop.
 */
export function payPeriodEdit(change: NewPayPeriod, periods: PayPeriods): PayPeriods | null {
  const firstDay = change.afterWindowEnding === null ? null : addDays(change.afterWindowEnding, 1);
  if (firstDay !== null && samePeriod(change.period, periodOn(periods, firstDay))) return null;
  return changingPayPeriod(periods, change.period, change.afterWindowEnding);
}

export const payoutHasChanges = (d: PayoutChangeDraft) => payoutPaydayResult(d) !== null || payoutPeriodResult(d) !== null;

/** The payday and pay periods as they are after saving. */
export function payoutResultSchedule(d: PayoutChangeDraft): PayoutSchedule {
  const t = payoutPaydayResult(d) ?? d.payday.current;
  const change = payoutPeriodResult(d);
  const periods = change ? changingPayPeriod(d.payday.periods, change.period, change.afterWindowEnding) : d.payday.periods;
  return scheduleOf(periods, t);
}

export const payoutExceedsPaydayLimit = (d: PayoutChangeDraft) => payoutPaydayResult(d) !== null && paydayExceedsHistoryLimit(d.payday);
export const payoutExceedsPeriodLimit = (d: PayoutChangeDraft) =>
  payoutPeriodResult(d) !== null && exceedsPeriodHistoryLimit(payoutResultSchedule(d));
export const payoutExceedsHistoryLimit = (d: PayoutChangeDraft) => payoutExceedsPaydayLimit(d) || payoutExceedsPeriodLimit(d);

/** The first pay period paid under the change when it starts with `window`. */
export function firstWindowStartingWith(d: PayoutChangeDraft, window: PayWindow): PayWindow {
  return windowContaining(payoutResultSchedule(chooseWindow(d, window)), window.start);
}

/** A whole pay period under the new period; the first one after the change is usually cut short. */
export function periodExample(d: PayoutChangeDraft): PayWindow {
  const schedule = payoutResultSchedule(d);
  return nextWindow(schedule, windowContaining(schedule, paydayChosenWindow(d.payday).start));
}

export function payoutChangeGaps(d: PayoutChangeDraft): PayoutGap[] {
  if (!payoutHasChanges(d)) return [];
  const schedule = payoutResultSchedule(d);
  const firstAfter = windowContaining(schedule, paydayChosenWindow(d.payday).start);
  const gap = payoutGap(previousWindow(schedule, firstAfter), firstAfter);
  return gap ? [gap] : [];
}

export const upcomingWindows = (d: PayoutChangeDraft) =>
  d.firstUnpaidStart === null ? [] : d.payday.windowOptions.filter((w) => w.start >= d.firstUnpaidStart!);

/** Most recent first. */
export const earlierWindows = (d: PayoutChangeDraft) =>
  (d.firstUnpaidStart === null ? d.payday.windowOptions : d.payday.windowOptions.filter((w) => w.start < d.firstUnpaidStart!)).toReversed();
