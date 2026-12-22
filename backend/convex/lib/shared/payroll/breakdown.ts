import { payTotals } from "./calc";
import type { PricedShift } from "./engine";
import type { SupplementPart, WagePeriod } from "./types";
import { WAGE_ADDITION_GROUP } from "./wageAddition";

// Port of the Home payout sheet's derivation in the iOS app (DashboardViewModel+Payroll.swift,
// ShiftBreakdown.swift, Shift.swift). Keep rounding points, merge keys and sort order identical.

/** One supplement over adjacent minutes at one rate. `group` is its stacking group ("" for none). */
export type SupplementSegment = {
  id: string;
  fromMin: number;
  toMin: number;
  rate: number;
  hours: number;
  isOvertime: boolean;
  group: string;
};

export type PayoutSupplementLine = SupplementSegment & { amount: number };

export type PostDeductionPart = {
  id: string;
  kind: "base" | "supplement";
  hours: number;
  rate: number | null;
  amount: number;
  segment: SupplementSegment | null;
};

export type PayoutShiftBreakdown = {
  basePay: number;
  supplementPay: number;
  postDeductions: number;
  supplementLines: PayoutSupplementLine[];
  postDeductionParts: PostDeductionPart[];
};

type Computed = Pick<PricedShift, "computed">;

const durationMinutes = (period: WagePeriod) => period.toMin - period.fromMin;
const durationHours = (period: WagePeriod) => durationMinutes(period) / 60;

/** Swift prints whole doubles as "22.0"; ids and their sort order depend on it. */
function swiftDouble(value: number): string {
  return Number.isInteger(value) ? value.toFixed(1) : String(value);
}

function segmentId(fromMin: number, toMin: number, rate: number, isOvertime: boolean, group: string): string {
  return `${swiftDouble(fromMin)}-${swiftDouble(toMin)}-${swiftDouble(rate)}-${isOvertime}-${group}`;
}

/** A period's supplement parts. Older shared periods without parts count as one part. */
export function periodSupplementParts(period: WagePeriod): SupplementPart[] {
  if (period.supplements) return period.supplements;
  if (!(period.supplementRate > 0)) return [];
  return [{ group: "", rate: period.supplementRate, ...(period.isOvertime === true ? { overtime: true as const } : {}) }];
}

const laneOf = (part: SupplementPart) => `${part.overtime === true}|${part.group}`;

/** Sorts rows by time, then rate, then id, as the payout sheet lists them. */
/** The own-wage addition over the agreement's table rate, shown as «Fast tillegg» without times. */
export const isWageAddition = (segment: Pick<SupplementSegment, "group">) => segment.group === WAGE_ADDITION_GROUP;

/** The payout sheet's merge key: the wage addition by rate alone, as its times follow each shift. */
const payoutKey = (segment: SupplementSegment) =>
  isWageAddition(segment) ? `${WAGE_ADDITION_GROUP}-${swiftDouble(segment.rate)}` : segment.id;

/** The wage addition first, as it spans the shift, then by time. */
function compareSegments(a: SupplementSegment, b: SupplementSegment): number {
  const addition = Number(b.group === WAGE_ADDITION_GROUP) - Number(a.group === WAGE_ADDITION_GROUP);
  return addition || a.fromMin - b.fromMin || a.toMin - b.toMin || a.rate - b.rate || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Swift's rounded(): halves away from zero. */
function roundedCurrency(amount: number): number {
  const cents = Math.sign(amount) * Math.round(Math.abs(amount) * 100);
  return cents / 100;
}

const isDisplayable = (amount: number) => roundedCurrency(amount) > 0;

/**
 * Preserve explicit overtime intervals. Older shared payloads only supply a total, so
 * retain their trailing-hours fallback.
 */
export function classifiedWagePeriods(shift: Computed): WagePeriod[] {
  const { wagePeriods, overtimeApplied, overtimeMinutes } = shift.computed;
  if (!overtimeApplied || !(overtimeMinutes > 0) || wagePeriods.some((period) => period.isOvertime != null)) {
    return wagePeriods;
  }

  let remaining = overtimeMinutes;
  const result: WagePeriod[] = [];
  for (const period of [...wagePeriods].reverse()) {
    const overtime = Math.min(Math.max(0, durationMinutes(period)), remaining);
    if (overtime > 0) {
      // The total is all that says what overtime paid here, so it shows as one overtime part.
      const { supplements: _, ...rates } = period;
      result.push({ ...rates, fromMin: period.toMin - overtime, isOvertime: true });
      remaining -= overtime;
    }
    if (durationMinutes(period) > overtime) {
      result.push({ ...period, toMin: period.toMin - overtime, isOvertime: false });
    }
  }
  return result.reverse();
}

/**
 * Rates actually earned on paid intervals, with unpaid intervals restored at their original
 * rates. The displayed break deduction then excludes supplements replaced by overtime.
 */
export function preBreakWagePeriods(shift: Computed): WagePeriod[] {
  const { originalWagePeriods, overtimeApplied } = shift.computed;
  if (!overtimeApplied) return originalWagePeriods;

  const paidPeriods = classifiedWagePeriods(shift);
  return originalWagePeriods.flatMap((original) => {
    const overlapping = paidPeriods.filter((period) => period.toMin > original.fromMin && period.fromMin < original.toMin);
    const points = new Set([original.fromMin, original.toMin]);
    for (const period of overlapping) {
      points.add(Math.max(original.fromMin, period.fromMin));
      points.add(Math.min(original.toMin, period.toMin));
    }
    const sorted = [...points].sort((a, b) => a - b);
    return sorted.slice(1).map((to, index): WagePeriod => {
      const from = sorted[index];
      const earned = overlapping.find((period) => period.fromMin <= from && period.toMin >= to) ?? original;
      const slice: WagePeriod = {
        fromMin: from,
        toMin: to,
        baseRate: earned.baseRate,
        supplementRate: earned.supplementRate,
        totalRate: earned.totalRate,
      };
      if (earned.isOvertime != null) slice.isOvertime = earned.isOvertime;
      if (earned.supplements != null) slice.supplements = earned.supplements;
      return slice;
    });
  });
}

/**
 * One row per supplement: each part continues its own row while the next minutes pay it at the same
 * rate, so supplements that overlap stay apart instead of showing as their sum.
 */
export function groupedSupplementSegments(periods: WagePeriod[]): SupplementSegment[] {
  const result: SupplementSegment[] = [];
  const open = new Map<string, SupplementSegment>();
  for (const period of periods) {
    if (!(durationMinutes(period) > 0)) continue;
    for (const part of periodSupplementParts(period)) {
      if (!(part.rate > 0)) continue;
      const isOvertime = part.overtime === true;
      const last = open.get(laneOf(part));
      if (last && last.toMin === period.fromMin && last.rate === part.rate) {
        last.toMin = period.toMin;
        last.hours += durationHours(period);
        last.id = segmentId(last.fromMin, last.toMin, last.rate, isOvertime, part.group);
        continue;
      }
      const segment: SupplementSegment = {
        id: segmentId(period.fromMin, period.toMin, part.rate, isOvertime, part.group),
        fromMin: period.fromMin,
        toMin: period.toMin,
        rate: part.rate,
        hours: durationHours(period),
        isOvertime,
        group: part.group,
      };
      result.push(segment);
      open.set(laneOf(part), segment);
    }
  }
  // The wage addition spans the shift, so it leads; the rest keep their time order.
  return result.sort((a, b) => Number(b.group === WAGE_ADDITION_GROUP) - Number(a.group === WAGE_ADDITION_GROUP));
}

const SUPERSCRIPT_DIGITS = "⁰¹²³⁴⁵⁶⁷⁸⁹";

/** A day offset as a superscript, such as "⁺¹". */
function superscriptOffset(offset: number): string {
  const digits = String(Math.abs(offset)).replace(/\d/g, (digit) => SUPERSCRIPT_DIGITS[Number(digit)]);
  return `${offset < 0 ? "⁻" : "⁺"}${digits}`;
}

/**
 * "21:00", or "01:00⁺¹" past midnight. An end on a midnight reads 24:00 of the day before,
 * so a row that runs to the end of the shift day ends at 24:00 instead of 00:00⁺¹.
 */
function segmentClock(minutes: number, isEnd = false): string {
  const whole = Math.trunc(minutes);
  const endsOnMidnight = isEnd && whole > 0 && whole % 1440 === 0;
  const dayOffset = endsOnMidnight ? whole / 1440 - 1 : Math.floor(whole / 1440);
  const clock = endsOnMidnight ? 1440 : whole - dayOffset * 1440;
  const base = `${String(Math.floor(clock / 60)).padStart(2, "0")}:${String(clock % 60).padStart(2, "0")}`;
  return dayOffset === 0 ? base : `${base}${superscriptOffset(dayOffset)}`;
}

/** "HH:mm – HH:mm", with a superscript day offset past midnight and 24:00 for the end of the day. */
export function supplementSegmentTimeRange(segment: Pick<SupplementSegment, "fromMin" | "toMin">): string {
  return `${segmentClock(segment.fromMin)} – ${segmentClock(segment.toMin, true)}`;
}

/** Hours and pay of one row's supplement in [from, to). */
function overlappingMetrics(periods: WagePeriod[], from: number, to: number, row: SupplementSegment) {
  let hours = 0;
  let pay = 0;
  const supplementRate = row.rate;
  for (const period of periods) {
    const paysRow = periodSupplementParts(period).some((part) =>
      part.rate === row.rate && part.group === row.group && (part.overtime === true) === row.isOvertime
    );
    if (!paysRow) continue;
    const overlapStart = Math.max(period.fromMin, from);
    const overlapEnd = Math.min(period.toMin, to);
    if (!(overlapEnd > overlapStart)) continue;
    const overlapHours = (overlapEnd - overlapStart) / 60;
    hours += overlapHours;
    pay += overlapHours * supplementRate;
  }
  return { hours, pay };
}

function supplementPart(original: WagePeriod[], adjusted: WagePeriod[], row: SupplementSegment): PostDeductionPart | null {
  const { fromMin, toMin, rate, isOvertime, group } = row;
  const originalMetrics = overlappingMetrics(original, fromMin, toMin, row);
  const adjustedMetrics = overlappingMetrics(adjusted, fromMin, toMin, row);
  const deductedHours = Math.max(0, originalMetrics.hours - adjustedMetrics.hours);
  const amount = roundedCurrency(Math.max(0, originalMetrics.pay - adjustedMetrics.pay));
  if (!(deductedHours > 0)) return null;
  const id = segmentId(fromMin, toMin, rate, isOvertime, group);
  return {
    id: `supplement-${id}`,
    kind: "supplement",
    hours: deductedHours,
    rate,
    amount,
    segment: { id, fromMin, toMin, rate, hours: deductedHours, isOvertime, group },
  };
}

/**
 * The visible deduction must equal the difference of the rounded pay components, so the remainder
 * lands on the last part. The shift's own supplement pay is the component to land on: an own-wage
 * addition makes it gross minus base pay, which can be a cent off the rounded sum of its periods.
 */
function allocatingRemainder(parts: PostDeductionPart[], original: WagePeriod[], paidSupplementPay: number): PostDeductionPart[] {
  let remaining = roundedCurrency(Math.max(0, payTotals(original).supplementPay - paidSupplementPay));
  const result: PostDeductionPart[] = [];
  parts.forEach((part, index) => {
    const amount = index === parts.length - 1 ? remaining : Math.min(part.amount, remaining);
    remaining = roundedCurrency(remaining - amount);
    if (isDisplayable(amount)) result.push({ ...part, amount });
  });
  return result;
}

function supplementParts(original: WagePeriod[], adjusted: WagePeriod[], paidSupplementPay: number): PostDeductionPart[] {
  const parts = groupedSupplementSegments(original).flatMap((row) => supplementPart(original, adjusted, row) ?? []);
  return allocatingRemainder(parts, original, paidSupplementPay);
}

/** What the break took, from base pay and each supplement. Null when it took nothing. */
export function breakDeductionBreakdown(shift: Computed): { totalAmount: number; parts: PostDeductionPart[] } | null {
  if (!(shift.computed.breakAudit.deductedHours > 0)) return null;
  const original = preBreakWagePeriods(shift);
  const adjusted = shift.computed.wagePeriods;
  const parts: PostDeductionPart[] = [];
  const baseAmount = roundedCurrency(Math.max(0, payTotals(original).basePay - payTotals(adjusted).basePay));
  const sumHours = (periods: WagePeriod[]) => periods.reduce((total, period) => total + Math.max(0, durationHours(period)), 0);
  const baseHours = Math.max(0, sumHours(original) - sumHours(adjusted));

  if (isDisplayable(baseAmount)) {
    parts.push({
      id: "base",
      kind: "base",
      hours: baseHours,
      rate: baseHours > 0 ? baseAmount / baseHours : null,
      amount: baseAmount,
      segment: null,
    });
  }
  parts.push(...supplementParts(original, adjusted, shift.computed.supplementPay));

  if (parts.length === 0) return null;
  return { totalAmount: parts.reduce((total, part) => total + part.amount, 0), parts };
}

const breakDeductionAmount = (shift: PricedShift) => breakDeductionBreakdown(shift)?.totalAmount ?? 0;

function displayedBasePay(shift: PricedShift): number {
  return breakDeductionAmount(shift) > 0 ? payTotals(preBreakWagePeriods(shift)).basePay : shift.computed.basePay;
}

function displayedSupplementPay(shift: PricedShift): number {
  return breakDeductionAmount(shift) > 0
    ? payTotals(preBreakWagePeriods(shift)).supplementPay
    : shift.computed.supplementPay;
}

function mergedPostDeductionParts(shifts: PricedShift[]): PostDeductionPart[] {
  const grouped = new Map<string, PostDeductionPart>();
  for (const part of shifts.flatMap((shift) => breakDeductionBreakdown(shift)?.parts ?? [])) {
    const key = part.kind === "base"
      ? "base"
      : `supplement-${part.segment ? payoutKey(part.segment) : swiftDouble(part.rate ?? 0)}`;
    const existing = grouped.get(key);
    if (!existing) {
      grouped.set(key, { ...part, id: key });
      continue;
    }
    const hours = existing.hours + part.hours;
    const amount = existing.amount + part.amount;
    grouped.set(key, {
      id: key,
      kind: existing.kind,
      hours,
      rate: hours > 0 ? amount / hours : existing.rate,
      amount,
      segment: existing.segment && { ...existing.segment, hours },
    });
  }
  return [...grouped.values()].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "base" ? -1 : 1;
    if (a.segment && b.segment) return compareSegments(a.segment, b.segment);
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

function supplementLines(shifts: PricedShift[]): PayoutSupplementLine[] {
  const grouped = new Map<string, SupplementSegment>();
  for (const shift of shifts) {
    const periods = shift.computed.breakAudit.deductedHours > 0 ? preBreakWagePeriods(shift) : classifiedWagePeriods(shift);
    for (const segment of groupedSupplementSegments(periods)) {
      const existing = grouped.get(payoutKey(segment));
      if (existing) existing.hours += segment.hours;
      else grouped.set(payoutKey(segment), { ...segment });
    }
  }
  return [...grouped.values()]
    .sort(compareSegments)
    .map((segment) => ({ ...segment, amount: segment.hours * segment.rate }));
}

export function payoutShiftBreakdown(shifts: PricedShift[]): PayoutShiftBreakdown {
  return {
    basePay: shifts.reduce((total, shift) => total + displayedBasePay(shift), 0),
    supplementPay: shifts.reduce((total, shift) => total + displayedSupplementPay(shift), 0),
    postDeductions: shifts.reduce((total, shift) => total + breakDeductionAmount(shift), 0),
    supplementLines: supplementLines(shifts),
    postDeductionParts: mergedPostDeductionParts(shifts),
  };
}
