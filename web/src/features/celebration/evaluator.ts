import { hasShiftEnded, type PricedShift, shiftEndInstant, shiftGrossPay } from "@payroll";

// CelebrationDetector and CelebrationEvaluator (ios/TidexApp/Features/Celebration). Pure: storage
// and timers stay in the overlay.

export type CelebrationMessage =
  | "firstShiftThisMonth"
  | "bestShiftThisMonth"
  | "greatJob"
  | "niceWork"
  | "wellEarned"
  | "keepItUp"
  | "payday";

const ROTATING: CelebrationMessage[] = ["greatJob", "niceWork", "wellEarned", "keepItUp"];

/** What the sheet shows. */
export type CelebrationData = {
  previousDisplayValue: number;
  newDisplayValue: number;
  featuredShift: PricedShift | null;
  completedShiftCount: number;
  currency: string;
  /** Set when the tax basis changed: the amount then starts here instead of counting up. */
  animateFrom: number | null;
  message: CelebrationMessage;
};

/** Saved per user and month under `celebration_state.<userId>.<year>.<month>`. */
export type CelebrationState = {
  lastDisplayValue: number;
  completedShiftIds: string[];
  displayTaxEnabled: boolean;
};

export type CelebrationResult =
  | { kind: "show"; data: CelebrationData; state: CelebrationState }
  | { kind: "store"; state: CelebrationState };

export const celebrationStateKey = (userId: string, year: number, month: number) =>
  `celebration_state.${userId}.${year}.${month}`;
export const paydayStateKey = (userId: string) => `payday_celebrated.${userId}`;

export function parseCelebrationState(raw: string | null): CelebrationState | null {
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as Partial<CelebrationState>;
    if (
      typeof value.lastDisplayValue === "number" &&
      Array.isArray(value.completedShiftIds) &&
      value.completedShiftIds.every((id) => typeof id === "string") &&
      typeof value.displayTaxEnabled === "boolean"
    ) {
      return value as CelebrationState;
    }
  } catch {}
  return null;
}

const isVirtual = (shift: PricedShift) => shift.shift.recurring_id != null;
const considered = (shift: PricedShift, includeVirtual: boolean) => includeVirtual || !isVirtual(shift);

export function completedShiftIds(shifts: PricedShift[], now: Date, timeZone: string, includeVirtual = true): Set<string> {
  return new Set(
    shifts.filter((s) => considered(s, includeVirtual) && hasShiftEnded(s.shift, now, timeZone)).map((s) => s.shift.id),
  );
}

/**
 * True when a stored shift took the place of a repeating occurrence that already counted as ended.
 * Editing an occurrence gives it a new id, and correcting its hours is not a newly finished shift.
 */
function replacesCounted(shift: PricedShift, completed: Set<string>, previousIds: Set<string>): boolean {
  if (isVirtual(shift)) return false;
  const suffix = `-${shift.shift.shift_date}`;
  return [...previousIds].some((id) => id.startsWith("virtual-") && id.endsWith(suffix) && !completed.has(id));
}

/** The highest gross, earliest date on ties; the earliest when all earned nothing. */
export function selectHighestEarningShift(shifts: PricedShift[]): PricedShift | null {
  if (shifts.length === 0) return null;
  const maxGross = Math.max(...shifts.map(shiftGrossPay));
  const pool = maxGross === 0 ? shifts : shifts.filter((s) => shiftGrossPay(s) === maxGross);
  return pool.reduce((best, s) => (s.shift.shift_date < best.shift.shift_date ? s : best));
}

export function celebrationMessage(
  featured: PricedShift,
  earlierCompleted: PricedShift[],
  newlyCompletedCount: number,
): CelebrationMessage {
  if (earlierCompleted.length === 0) return "firstShiftThisMonth";
  if (earlierCompleted.length >= 2 && shiftGrossPay(featured) > Math.max(...earlierCompleted.map(shiftGrossPay))) {
    return "bestShiftThisMonth";
  }
  return ROTATING[(earlierCompleted.length + newlyCompletedCount) % ROTATING.length]!;
}

/** The next end of a shift still running or ahead, for the timed re-check. */
export function nextShiftEnd(shifts: PricedShift[], now: Date, timeZone: string, includeVirtual = true): Date | null {
  let next: Date | null = null;
  for (const s of shifts) {
    if (!considered(s, includeVirtual)) continue;
    const end = shiftEndInstant(s.shift.shift_date, s.shift.start_time, s.shift.end_time, timeZone);
    if (end !== null && end > now && (next === null || end < next)) next = end;
  }
  return next;
}

/** Wake 5 s after the end, so the shift reads as ended when the check runs. */
export const recheckDelayMs = (nextEnd: Date, now: Date) => Math.max(nextEnd.getTime() - now.getTime(), 0) + 5000;

/** The month's earned-to-date figure the sheet counts to: net when the month shows tax, else gross. */
export function celebrationDisplayValue(
  totals: { completedGross: number; completedNet: number },
  taxEnabled: boolean,
): number {
  return taxEnabled ? totals.completedNet : totals.completedGross;
}

/**
 * The first look at a month, and a look with nothing newly ended, only store a baseline. Newly
 * ended shifts show the sheet; its baseline is saved when the sheet closes.
 */
export function evaluateCelebration(input: {
  /** The current month's priced shifts. */
  shifts: PricedShift[];
  previous: CelebrationState | null;
  displayValue: number;
  displayTaxEnabled: boolean;
  currency: string;
  now: Date;
  timeZone: string;
  includeVirtual?: boolean;
}): CelebrationResult {
  const includeVirtual = input.includeVirtual ?? true;
  const completed = completedShiftIds(input.shifts, input.now, input.timeZone, includeVirtual);
  const state: CelebrationState = {
    lastDisplayValue: input.displayValue,
    completedShiftIds: [...completed].sort(),
    displayTaxEnabled: input.displayTaxEnabled,
  };
  const previous = input.previous;
  if (previous === null) return { kind: "store", state };
  const previousIds = new Set(previous.completedShiftIds);
  const newlyCompleted = input.shifts.filter(
    (s) => completed.has(s.shift.id) && !previousIds.has(s.shift.id) && !replacesCounted(s, completed, previousIds),
  );
  const featured = selectHighestEarningShift(newlyCompleted);
  if (featured === null) return { kind: "store", state };
  const newIds = new Set(newlyCompleted.map((s) => s.shift.id));
  const earlier = input.shifts.filter((s) => completed.has(s.shift.id) && !newIds.has(s.shift.id));
  return {
    kind: "show",
    state,
    data: {
      previousDisplayValue: previous.lastDisplayValue,
      newDisplayValue: input.displayValue,
      featuredShift: featured,
      completedShiftCount: newlyCompleted.length,
      currency: input.currency,
      animateFrom: previous.displayTaxEnabled !== input.displayTaxEnabled ? input.displayValue : null,
      message: celebrationMessage(featured, earlier, newlyCompleted.length),
    },
  };
}

/** The payday sheet shows once per payout date, on that date, for a payout with pay. */
export function paydayCelebrationEligible(input: {
  userId: string;
  amount: number;
  payoutDate: string;
  today: string;
  lastCelebrated: string | null;
  busy: boolean;
}): boolean {
  return (
    input.userId !== "" &&
    input.amount > 0 &&
    !input.busy &&
    input.payoutDate === input.today &&
    input.lastCelebrated !== input.payoutDate
  );
}

export function paydayCelebration(amount: number, currency: string): CelebrationData {
  return {
    previousDisplayValue: 0,
    newDisplayValue: amount,
    featuredShift: null,
    completedShiftCount: 0,
    currency,
    animateFrom: null,
    message: "payday",
  };
}

/** Where the count-up starts. */
export function initialCountUpValue(
  data: Pick<CelebrationData, "previousDisplayValue" | "newDisplayValue" | "animateFrom">,
): number {
  if (data.animateFrom !== null) return data.animateFrom;
  return Math.abs(data.previousDisplayValue - data.newDisplayValue) <= 0.01 ? 0 : data.previousDisplayValue;
}
