import {
  addDays,
  adjustedPayoutDate,
  daysBetween,
  daysInMonth,
  earningsTotals,
  formatYMD,
  hasShiftEnded,
  type JobCurrencyAggregate,
  laterPayoutSelections,
  monthlyEarningsChange,
  MONTHS_SEARCHED_FOR_NEXT_PAYOUT,
  nextYearMonth,
  partitionConflicts,
  type PayAdjustmentRow,
  type PayJobRow,
  type PayoutCardCurrencyVariant,
  payoutCardVariantsByCurrency,
  type PayoutCardVariant,
  type PayoutSelection,
  payoutSelections,
  payoutTotalsByCurrency,
  payrollAdjustmentTotals,
  payrollTaxSettingsForAdjustment,
  payrollTaxSettingsFromShifts,
  type PaySettingsRow,
  type PaySnapshotRow,
  previousPayoutStartDate,
  previousYearMonth,
  type PricedShift,
  shiftEndInstant,
  shiftGrossPay,
  sortedPayrollSelectionJobs,
  summarizeShiftTotals,
  toWageSnapshot,
  type YearMonth,
  zonedInstant,
  zonedISODate,
} from "@payroll";

// Home's date and selection rules that are not pay math: countdowns (CountdownFormatter), the
// featured item (DashboardFeaturedItemSelector), and the payout card's label, progress and
// fallback (DashboardView+Content, DashboardViewModel+Payroll). Pure; the clock comes in.

const DAY_MS = 86_400_000;

/** Local midnight of an ISO date, epoch ms. */
export function midnight(date: string, timeZone: string): number {
  return zonedInstant(timeZone, Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10))).getTime();
}

/** Local date and time as an instant, or null when the time does not parse. */
function at(date: string, time: string | null | undefined, timeZone: string): number | null {
  const match = time ? /^(\d{1,2}):(\d{2})/.exec(time) : null;
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 24 || minute > 59) return null;
  if (hour === 24) return midnight(addDays(date, 1), timeZone) + minute * 60_000;
  return zonedInstant(timeZone, Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10)), hour, minute).getTime();
}

// MARK: Countdowns

/** A relative time, before it becomes copy: hours and minutes today, else whole days. */
export type RelativeCountdown =
  | { kind: "clock"; future: boolean; hours: number; minutes: number; seconds: number; withSeconds: boolean }
  | { kind: "nextDay"; future: boolean }
  | { kind: "days"; future: boolean; days: number };

/**
 * formatRelativeCountdown: whole days count local midnights between now and `dayBoundary`;
 * the same day gives hours, minutes and, under 12 hours, seconds.
 */
export function relativeCountdown(reference: number, now: number, timeZone: string, dayBoundary = reference): RelativeCountdown {
  const diff = reference - now;
  const future = diff > 0;
  const totalSeconds = Math.floor(Math.abs(diff) / 1000);
  const totalMinutes = Math.floor(totalSeconds / 60);
  const totalHours = Math.floor(totalMinutes / 60);
  const days = Math.abs(daysBetween(zonedISODate(new Date(now), timeZone), zonedISODate(new Date(dayBoundary), timeZone)));
  if (days === 0) {
    return {
      kind: "clock",
      future,
      hours: totalHours,
      minutes: totalMinutes % 60,
      seconds: totalSeconds % 60,
      withSeconds: totalHours < 12,
    };
  }
  if (days === 1) return { kind: "nextDay", future };
  return { kind: "days", future, days };
}

export type ShiftCountdown =
  | { status: "active"; progress: number; finalSeconds: number | null }
  | { status: "upcoming" | "past"; relative: RelativeCountdown };

/** formatShiftCountdown: running shifts report progress; others count to the start or from the end. */
export function shiftCountdown(
  shift: { shift_date: string; start_time: string; end_time: string },
  now: number,
  timeZone: string,
): ShiftCountdown | null {
  const start = at(shift.shift_date, shift.start_time, timeZone);
  const endInstant = shiftEndInstant(shift.shift_date, shift.start_time.slice(0, 5), shift.end_time.slice(0, 5), timeZone);
  if (start === null || endInstant === null) return null;
  const end = endInstant.getTime();
  if (now >= start && now < end) {
    const remaining = Math.ceil((end - now) / 1000);
    return {
      status: "active",
      progress: Math.min(Math.max(((now - start) / (end - start)) * 100, 0), 100),
      finalSeconds: remaining >= 1 && remaining <= 60 ? remaining : null,
    };
  }
  if (now >= end) return { status: "past", relative: relativeCountdown(end, now, timeZone, start) };
  return { status: "upcoming", relative: relativeCountdown(start, now, timeZone, start) };
}

/** Whole percent with its sign; a drop that rounds to zero reads 0, never -0 (MonthlyEarningsChange). */
export function wholePercent(change: number): number {
  const whole = Math.sign(change) * Math.round(Math.abs(change));
  return whole === 0 ? 0 : whole;
}

// MARK: Featured item

export type EventLike = {
  id: string;
  start_date: string;
  end_date: string;
  is_all_day: boolean;
  start_time?: string | null;
  end_time?: string | null;
  note: string;
};

export type FeaturedItem<E extends EventLike> =
  | { kind: "shift"; shift: PricedShift; isBestShift: boolean }
  | { kind: "event"; event: E; coveredDate: string };

/** The date of a multi-day event that today falls on, else its first day. */
export const coveredDate = (event: EventLike, today: string) =>
  event.start_date <= today && today <= event.end_date ? today : event.start_date;

function eventEnd(event: EventLike, timeZone: string): number | null {
  if (event.is_all_day) return midnight(addDays(event.end_date, 1), timeZone);
  return at(event.end_date, event.end_time, timeZone);
}

/**
 * The current month features the next shift or event still to end (an all-day event covering
 * the shift's date gives way to it); other months feature their best-paid shift.
 */
export function selectFeatured<E extends EventLike>(
  shifts: readonly PricedShift[],
  events: readonly E[],
  isViewingCurrentMonth: boolean,
  now: number,
  timeZone: string,
): FeaturedItem<E> | null {
  if (!isViewingCurrentMonth) {
    if (shifts.length === 0) return null;
    const best = shifts.reduce((a, b) => (shiftGrossPay(b) > shiftGrossPay(a) ? b : a));
    return { kind: "shift", shift: best, isBestShift: true };
  }
  const today = zonedISODate(new Date(now), timeZone);

  let nextShift: { shift: PricedShift; start: number } | null = null;
  for (const shift of shifts) {
    const start = at(shift.shift.shift_date, shift.shift.start_time, timeZone);
    const end = shiftEndInstant(shift.shift.shift_date, shift.shift.start_time.slice(0, 5), shift.shift.end_time.slice(0, 5), timeZone);
    if (start === null || end === null || end.getTime() <= now) continue;
    if (!nextShift || start < nextShift.start || (start === nextShift.start && shift.shift.id < nextShift.shift.shift.id)) {
      nextShift = { shift, start };
    }
  }

  let nextEvent: { event: E; sortDate: number; covered: string } | null = null;
  for (const event of events) {
    const end = eventEnd(event, timeZone);
    if (end === null || end <= now) continue;
    const covered = coveredDate(event, today);
    const sortDate = event.is_all_day ? midnight(covered, timeZone) : at(event.start_date, event.start_time, timeZone);
    if (sortDate === null) continue;
    if (!nextEvent || sortDate < nextEvent.sortDate || (sortDate === nextEvent.sortDate && event.id < nextEvent.event.id)) {
      nextEvent = { event, sortDate, covered };
    }
  }

  if (nextShift && nextEvent) {
    const date = nextShift.shift.shift.shift_date;
    const coversShift = nextEvent.event.is_all_day && nextEvent.event.start_date <= date && date <= nextEvent.event.end_date;
    if (coversShift || nextShift.start <= nextEvent.sortDate) return { kind: "shift", shift: nextShift.shift, isBestShift: false };
    return { kind: "event", event: nextEvent.event, coveredDate: nextEvent.covered };
  }
  if (nextShift) return { kind: "shift", shift: nextShift.shift, isBestShift: false };
  if (nextEvent) return { kind: "event", event: nextEvent.event, coveredDate: nextEvent.covered };
  return null;
}

/** An event's countdown, measured on its start date with its own times, as iOS does. */
export function eventCountdown(event: EventLike, now: number, timeZone: string): { countdown: ShiftCountdown; status: "active" | "upcoming" | "past" } | null {
  if (event.is_all_day || !event.start_time || !event.end_time) return null;
  const countdown = shiftCountdown({ shift_date: event.start_date, start_time: event.start_time, end_time: event.end_time }, now, timeZone);
  const start = at(event.start_date, event.start_time, timeZone);
  const end = at(event.end_date, event.end_time, timeZone);
  if (!countdown || start === null || end === null) return null;
  const status = now >= start && now < end ? "active" : now >= end ? "past" : "upcoming";
  return { countdown, status };
}

/** The badge colour of a featured shift: running, ended or ahead. */
export function shiftStatus(shift: { shift_date: string; start_time: string; end_time: string }, now: number, timeZone: string) {
  const countdown = shiftCountdown(shift, now, timeZone);
  if (countdown?.status === "active") return "active" as const;
  return hasShiftEnded(shift, new Date(now), timeZone) ? ("past" as const) : ("upcoming" as const);
}

// MARK: Payout card

export type HomePayout = PayoutCardCurrencyVariant & {
  /** The card shows the default title ("Next payout", ...) instead of workplace badges. */
  usesDefaultTitle: boolean;
};

/** The payday of the displayed month on the account's payroll day, moved off weekends and holidays. */
export function nominalPayrollDate(ym: YearMonth, settings: PaySettingsRow | null): string {
  const day = Math.min(Math.max(settings?.payroll_day ?? 1, 1), daysInMonth(ym.year, ym.month));
  return adjustedPayoutDate(formatYMD(ym.year, ym.month, day));
}

/**
 * The card when no job payout is found: last month's shift pay plus the adjustments paid in the
 * displayed month, on the account's payday (DashboardViewModel+Payroll fallbackVariant).
 */
export function fallbackPayout(input: {
  displayYM: YearMonth;
  previousMonthShifts: PricedShift[];
  adjustments: PayAdjustmentRow[];
  snapshots: PaySnapshotRow[];
  settings: PaySettingsRow | null;
  jobs: PayJobRow[];
  now: Date;
  timeZone: string;
}): HomePayout {
  const { displayYM, settings, jobs, now, timeZone } = input;
  const payoutDate = nominalPayrollDate(displayYM, settings);
  const previousMonth = displayYM.month === 1 ? 12 : displayYM.month - 1;
  const halfTaxMonth = settings?.half_tax_month ?? null;
  const snapshots = input.snapshots.filter((s) => s.deleted_at == null).map(toWageSnapshot);
  const monthKey = payoutDate.slice(0, 7);
  const adjustments = input.adjustments.filter((a) => a.deleted_at == null && a.payout_date.slice(0, 7) === monthKey);
  const shiftTotals = summarizeShiftTotals(input.previousMonthShifts, { halfTaxMonth, earningsMonth: previousMonth, now, timeZone });
  const fallbackTax = payrollTaxSettingsFromShifts(input.previousMonthShifts, payoutDate, snapshots, jobs, null);
  const defaultJobId = jobs.find((j) => j.is_default)?.id ?? null;
  const adjustmentTotals = payrollAdjustmentTotals(
    adjustments,
    (a) => payrollTaxSettingsForAdjustment(a, fallbackTax, snapshots, jobs, a.job_id ?? null, defaultJobId),
    halfTaxMonth,
    displayYM.month,
    jobs,
  );
  const taxEnabled = input.previousMonthShifts.some((s) => s.taxEnabled) || adjustmentTotals.taxEnabled;
  const gross = shiftTotals.gross + adjustmentTotals.gross;
  const net = shiftTotals.net + adjustmentTotals.net;
  return {
    id: "default",
    jobName: null,
    colorHex: null,
    jobIds: [],
    currency: settings?.currency ?? "kr",
    payoutDate,
    gross,
    net: taxEnabled ? net : null,
    tax: taxEnabled ? gross - net : null,
    taxEnabled,
    hasPayrollAdjustments: adjustments.length > 0,
    breakdowns: [],
    usesDefaultTitle: true,
  };
}

export type PayoutLabel = "nextPayout" | "previousPayout" | "earlierPayout" | "futurePayout" | "payroll";

export type PayoutContext = {
  label: PayoutLabel;
  /** Live progress toward the payout, 1-100, or null. */
  progress: number | null;
  /** Payday is today and can still be marked received. */
  showsReceivedToggle: boolean;
  /** The month's payout can be marked received or not (long press menu), until payday ends. */
  canSetReceived: boolean;
  isPayday: boolean;
};

/**
 * The card's title, live progress and received controls (DashboardView+Content payrollLabel,
 * effectivePayrollHasPassed, defaultPayrollProgress, multiWorkplacePayrollProgress).
 */
export function payoutContext(input: {
  payout: HomePayout;
  displayYM: YearMonth;
  jobs: PayJobRow[];
  settings: PaySettingsRow | null;
  markedReceived: boolean;
  now: number;
  timeZone: string;
}): PayoutContext {
  const { payout, displayYM, jobs, settings, markedReceived, now, timeZone } = input;
  const today = zonedISODate(new Date(now), timeZone);
  const currentYM = { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
  const viewingCurrent = currentYM.year === displayYM.year && currentYM.month === displayYM.month;
  const selected = payout.payoutDate;
  const ymIndex = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
  const currentIndex = currentYM.year * 12 + currentYM.month;
  const onOrBeforePayday = today <= selected;
  const isPayday = selected === today;

  const fallbackPayrollDay = settings?.payroll_day ?? 1;
  const sortedJobs = sortedPayrollSelectionJobs(jobs, currentYM, fallbackPayrollDay);
  const currentSelections: PayoutSelection[] = payoutSelections({
    displayYM: currentYM,
    jobs: sortedJobs,
    fallbackPayrollDay,
    today,
    isViewingCurrentMonth: true,
  });
  const firstCurrent = currentSelections[0];
  const isCurrentAdvancedNext =
    !viewingCurrent &&
    firstCurrent !== undefined &&
    (firstCurrent.payoutYear !== currentYM.year || firstCurrent.payoutMonth !== currentYM.month) &&
    firstCurrent.payoutDate === selected;

  const payrollHasPassed = now > midnight(nominalPayrollDate(displayYM, settings), timeZone);
  const effectiveHasPassed = !viewingCurrent ? payrollHasPassed : isPayday ? markedReceived : !onOrBeforePayday;

  let label: PayoutLabel;
  if (viewingCurrent) label = effectiveHasPassed ? "previousPayout" : "nextPayout";
  else if (ymIndex(selected) < currentIndex) label = "earlierPayout";
  else if (isCurrentAdvancedNext) label = "nextPayout";
  else if (ymIndex(selected) > currentIndex) label = "futurePayout";
  else if (effectiveHasPassed) label = "previousPayout";
  else label = "payroll";

  const live = viewingCurrent || isCurrentAdvancedNext;
  const multi = payout.jobName === null && payout.breakdowns.length > 1;
  let progress: number | null = null;
  if (live && (multi ? now < midnight(selected, timeZone) + DAY_MS : !effectiveHasPassed)) {
    const later = laterPayoutSelections({ displayYM: currentYM, jobs: sortedJobs, fallbackPayrollDay });
    const selection = [...currentSelections, ...later].find((s) => s.payoutDate === selected);
    const startDate =
      (selection ? previousPayoutStartDate(selection, sortedJobs, fallbackPayrollDay) : null) ??
      formatYMD(currentYM.year, currentYM.month, 1);
    const start = midnight(startDate, timeZone);
    const total = midnight(selected, timeZone) - start;
    const value = total <= 0 ? 100 : Math.min(Math.max(((now - start) / total) * 100, 1), 100);
    progress = value >= 1 && value <= 100 ? value : null;
  }

  const canSetReceived = viewingCurrent && ymIndex(selected) === currentIndex && onOrBeforePayday;
  return {
    label,
    progress,
    canSetReceived,
    // Like the card's amount, any currency with pay counts; 1000 kr and -$1000 don't cancel out.
    showsReceivedToggle: canSetReceived && isPayday && payoutTotalsByCurrency(payout).some((total) => total.gross > 0),
    isPayday,
  };
}

/** What the payout card shows as its amount: net when taxed. */
export const payoutAmount = (payout: Pick<PayoutCardVariant, "taxEnabled" | "net" | "gross">) =>
  payout.taxEnabled ? (payout.net ?? payout.gross) : payout.gross;

/** Two payouts are the same when their id and first earnings period match; ids alone repeat per job. */
export const samePayout = (a: PayoutCardVariant, b: PayoutCardVariant) =>
  a.id === b.id && a.breakdowns[0]?.earningsPeriodStart === b.breakdowns[0]?.earningsPeriodStart;

export const receivedKey = (userId: string, ym: YearMonth) =>
  `dashboard.payroll.received.${userId}.${ym.year}-${String(ym.month).padStart(2, "0")}`;

/** The shifts a breakdown pays: in its window and on its job, the default job for shifts without one. */
export function breakdownShifts(
  shifts: readonly PricedShift[],
  breakdown: { jobId: string; earningsPeriodStart: string; earningsPeriodEnd: string },
  defaultJobId: string | null,
): PricedShift[] {
  return shifts.filter((s) => {
    const date = s.shift.shift_date;
    if (date < breakdown.earningsPeriodStart || date > breakdown.earningsPeriodEnd) return false;
    const jobId = s.shift.job_id ?? null;
    return jobId === null ? breakdown.jobId === defaultJobId : jobId === breakdown.jobId;
  });
}

/** Whether a pay window is a whole calendar month. */
export function isCalendarMonth(start: string, end: string | null): boolean {
  if (start.slice(8, 10) !== "01") return false;
  if (end === null) return true;
  return end.slice(0, 7) === start.slice(0, 7) && addDays(end, 1).slice(8, 10) === "01";
}

// MARK: Month total and payout

export type TotalFigures = {
  gross: number;
  /** Null when the month's main currency has no tax. */
  net: number | null;
  completedGross: number;
  completedNet: number | null;
  shiftCount: number;
  plannedCount: number;
  taxEnabled: boolean;
  currency: string;
  /** Percent change in gross from the previous month, null when that month earned nothing. */
  change: number | null;
  aggregate: JobCurrencyAggregate;
};

export type HomePay = {
  total: TotalFigures;
  payout: HomePayout;
  /** This month's payouts already paid, latest first, for "See previous". */
  previousPayout: HomePayout | null;
  /** The shifts a payout on this page can pay, without excluded overlaps. */
  payoutShifts: PricedShift[];
};

const withTitle = (variant: PayoutCardCurrencyVariant): HomePayout => ({
  ...variant,
  usesDefaultTitle: variant.jobName === null,
});

/**
 * The months after the displayed one whose shifts Home prices. The current month's card searches
 * three months ahead for a payout with pay. No pay window ends after its payout's month, so these
 * months hold every shift that payout pays.
 */
export function laterMonths(displayYM: YearMonth, isViewingCurrentMonth: boolean): YearMonth[] {
  const months = [nextYearMonth(displayYM)];
  while (isViewingCurrentMonth && months.length < MONTHS_SEARCHED_FOR_NEXT_PAYOUT) months.push(nextYearMonth(months.at(-1)!));
  return months;
}

/**
 * The month total and the payouts. Overlapping shifts count once, and the engine only sees an
 * overlap when it gets both shifts. The payout sums each job on its own and the totals pick a
 * currency first, so the overlaps between jobs are dropped here, before either.
 */
export function homePay(input: {
  settings: PaySettingsRow | null;
  jobs: PayJobRow[];
  snapshots: PaySnapshotRow[];
  adjustments: PayAdjustmentRow[];
  /** Every priced shift of each month: the displayed one, the two before it and those in `laterMonths`. */
  months: { earlier: PricedShift[]; previous: PricedShift[]; current: PricedShift[]; later: PricedShift[][] };
  displayYM: YearMonth;
  now: number;
  timeZone: string;
}): HomePay {
  const { settings, jobs, snapshots, adjustments, displayYM, timeZone } = input;
  const now = new Date(input.now);
  const counted = (shifts: PricedShift[]) => partitionConflicts(shifts).includedShifts;
  const previous = counted(input.months.previous);
  const current = counted(input.months.current);
  const fallbackCurrency = settings?.currency ?? "kr";
  const halfTaxMonth = settings?.half_tax_month ?? null;

  const earnings = earningsTotals([{ month: displayYM.month, shifts: current }], jobs, fallbackCurrency, halfTaxMonth, now, timeZone);
  const primary = earnings.aggregate.primary;
  const taxEnabled = primary.hasTaxEnabled;
  const total: TotalFigures = {
    gross: earnings.totals.gross,
    net: taxEnabled ? earnings.totals.net : null,
    completedGross: earnings.totals.completedGross,
    completedNet: taxEnabled ? earnings.totals.completedNet : null,
    shiftCount: primary.shiftCount,
    plannedCount: primary.plannedShiftCount,
    taxEnabled,
    currency: primary.currency,
    change: monthlyEarningsChange(current, previous, jobs, fallbackCurrency, {
      halfTaxMonth,
      currentMonth: displayYM.month,
      previousMonth: previousYearMonth(displayYM).month,
      now,
      timeZone,
    }),
    aggregate: earnings.aggregate,
  };

  const payoutShifts = [...counted(input.months.earlier), ...previous, ...current, ...input.months.later.flatMap(counted)];
  // A web account may have no settings row yet; it pays on the defaults, like a new iOS install.
  const payoutInput = { shifts: payoutShifts, adjustments, snapshots, settings: settings ?? {}, jobs, displayYM, now, timeZone };
  const upcoming = payoutCardVariantsByCurrency(payoutInput)[0];
  const passed = payoutCardVariantsByCurrency(payoutInput, "previousPassed")[0];
  return {
    total,
    payout: upcoming ? withTitle(upcoming) : fallbackPayout({ displayYM, previousMonthShifts: previous, adjustments, snapshots, settings, jobs, now, timeZone }),
    previousPayout: passed ? withTitle(passed) : null,
    payoutShifts,
  };
}
