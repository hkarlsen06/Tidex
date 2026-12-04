import { payTotals } from "./calc";
import type { PricedShift } from "./engine";
import type { WagePeriod } from "./types";

// Port of the Home payout sheet's derivation in the iOS app (DashboardViewModel+Payroll.swift,
// ShiftBreakdown.swift, Shift.swift). Keep rounding points, merge keys and sort order identical.

export type SupplementSegment = {
  id: string;
  fromMin: number;
  toMin: number;
  rate: number;
  hours: number;
  isOvertime: boolean;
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

const durationMinutes = (period: WagePeriod) => period.toMin - period.fromMin;
const durationHours = (period: WagePeriod) => durationMinutes(period) / 60;

/** Swift prints whole doubles as "22.0"; ids and their sort order depend on it. */
function swiftDouble(value: number): string {
  return Number.isInteger(value) ? value.toFixed(1) : String(value);
}

function segmentId(fromMin: number, toMin: number, rate: number, isOvertime: boolean): string {
  return `${swiftDouble(fromMin)}-${swiftDouble(toMin)}-${swiftDouble(rate)}-${isOvertime}`;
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
export function classifiedWagePeriods(shift: PricedShift): WagePeriod[] {
  const { wagePeriods, overtimeApplied, overtimeMinutes } = shift.computed;
  if (!overtimeApplied || !(overtimeMinutes > 0) || wagePeriods.some((period) => period.isOvertime != null)) {
    return wagePeriods;
  }

  let remaining = overtimeMinutes;
  const result: WagePeriod[] = [];
  for (const period of [...wagePeriods].reverse()) {
    const overtime = Math.min(Math.max(0, durationMinutes(period)), remaining);
    if (overtime > 0) {
      result.push({ ...period, fromMin: period.toMin - overtime, isOvertime: true });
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
export function preBreakWagePeriods(shift: PricedShift): WagePeriod[] {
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
      return slice;
    });
  });
}

export function groupedSupplementSegments(periods: WagePeriod[]): SupplementSegment[] {
  const result: SupplementSegment[] = [];
  for (const period of periods) {
    if (!(durationMinutes(period) > 0 && period.supplementRate > 0)) continue;
    const isOvertime = period.isOvertime === true;
    const last = result[result.length - 1];
    if (last && last.toMin === period.fromMin && last.rate === period.supplementRate && last.isOvertime === isOvertime) {
      last.toMin = period.toMin;
      last.hours += durationHours(period);
      last.id = segmentId(last.fromMin, last.toMin, last.rate, isOvertime);
    } else {
      result.push({
        id: segmentId(period.fromMin, period.toMin, period.supplementRate, isOvertime),
        fromMin: period.fromMin,
        toMin: period.toMin,
        rate: period.supplementRate,
        hours: durationHours(period),
        isOvertime,
      });
    }
  }
  return result;
}

function formatTime(minutes: number): string {
  const dayOffset = Math.trunc(minutes / 1440);
  const remainder = Math.trunc(minutes) % 1440;
  const normalized = remainder < 0 ? remainder + 1440 : remainder;
  const base = `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(normalized % 60).padStart(2, "0")}`;
  if (dayOffset > 0) return `${base} (+${dayOffset})`;
  if (dayOffset < 0) return `${base} (${dayOffset})`;
  return base;
}

/** "HH:mm – HH:mm", with a " (+1)" style day offset past midnight. */
export function supplementSegmentTimeRange(segment: Pick<SupplementSegment, "fromMin" | "toMin">): string {
  return `${formatTime(segment.fromMin)} – ${formatTime(segment.toMin)}`;
}

function overlappingMetrics(periods: WagePeriod[], from: number, to: number, supplementRate: number) {
  let hours = 0;
  let pay = 0;
  for (const period of periods) {
    if (period.supplementRate !== supplementRate) continue;
    const overlapStart = Math.max(period.fromMin, from);
    const overlapEnd = Math.min(period.toMin, to);
    if (!(overlapEnd > overlapStart)) continue;
    const overlapHours = (overlapEnd - overlapStart) / 60;
    hours += overlapHours;
    pay += overlapHours * supplementRate;
  }
  return { hours, pay };
}

function supplementPart(
  original: WagePeriod[],
  adjusted: WagePeriod[],
  groupStart: number,
  groupEnd: number,
  rate: number,
): PostDeductionPart | null {
  const originalMetrics = overlappingMetrics(original, groupStart, groupEnd, rate);
  const adjustedMetrics = overlappingMetrics(adjusted, groupStart, groupEnd, rate);
  const deductedHours = Math.max(0, originalMetrics.hours - adjustedMetrics.hours);
  const amount = roundedCurrency(Math.max(0, originalMetrics.pay - adjustedMetrics.pay));
  if (!(deductedHours > 0)) return null;
  return {
    id: `supplement-${swiftDouble(groupStart)}-${swiftDouble(groupEnd)}-${swiftDouble(rate)}`,
    kind: "supplement",
    hours: deductedHours,
    rate,
    amount,
    segment: {
      id: segmentId(groupStart, groupEnd, rate, false),
      fromMin: groupStart,
      toMin: groupEnd,
      rate,
      hours: deductedHours,
      isOvertime: false,
    },
  };
}

/** The visible deduction must equal the difference of the rounded pay components, so the remainder lands on the last part. */
function allocatingRemainder(parts: PostDeductionPart[], original: WagePeriod[], adjusted: WagePeriod[]): PostDeductionPart[] {
  let remaining = roundedCurrency(
    Math.max(0, payTotals(original).supplementPay - payTotals(adjusted).supplementPay),
  );
  const result: PostDeductionPart[] = [];
  parts.forEach((part, index) => {
    const amount = index === parts.length - 1 ? remaining : Math.min(part.amount, remaining);
    remaining = roundedCurrency(remaining - amount);
    if (isDisplayable(amount)) result.push({ ...part, amount });
  });
  return result;
}

function supplementParts(original: WagePeriod[], adjusted: WagePeriod[]): PostDeductionPart[] {
  const parts: PostDeductionPart[] = [];
  let index = 0;
  while (index < original.length) {
    const period = original[index];
    if (!(period.supplementRate > 0)) {
      index += 1;
      continue;
    }
    const groupStart = period.fromMin;
    let groupEnd = period.toMin;
    const rate = period.supplementRate;
    let next = index + 1;
    while (next < original.length && original[next].supplementRate === rate) {
      groupEnd = original[next].toMin;
      next += 1;
    }
    const part = supplementPart(original, adjusted, groupStart, groupEnd, rate);
    if (part) parts.push(part);
    index = next;
  }
  return allocatingRemainder(parts, original, adjusted);
}

export function breakDeductionBreakdown(
  original: WagePeriod[],
  adjusted: WagePeriod[],
): { totalAmount: number; parts: PostDeductionPart[] } | null {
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
  parts.push(...supplementParts(original, adjusted));

  if (parts.length === 0) return null;
  return { totalAmount: parts.reduce((total, part) => total + part.amount, 0), parts };
}

function deductionFor(shift: PricedShift) {
  if (!(shift.computed.breakAudit.deductedHours > 0)) return null;
  return breakDeductionBreakdown(preBreakWagePeriods(shift), shift.computed.wagePeriods);
}

const breakDeductionAmount = (shift: PricedShift) => deductionFor(shift)?.totalAmount ?? 0;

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
  for (const part of shifts.flatMap((shift) => deductionFor(shift)?.parts ?? [])) {
    const key = part.kind === "base" ? "base" : `supplement-${part.segment?.id ?? swiftDouble(part.rate ?? 0)}`;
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
      // iOS rebuilds the merged segment without its overtime flag.
      segment: existing.segment && {
        id: segmentId(existing.segment.fromMin, existing.segment.toMin, existing.segment.rate, false),
        fromMin: existing.segment.fromMin,
        toMin: existing.segment.toMin,
        rate: existing.segment.rate,
        hours,
        isOvertime: false,
      },
    });
  }
  return [...grouped.values()].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "base" ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

function supplementLines(shifts: PricedShift[]): PayoutSupplementLine[] {
  const grouped = new Map<string, SupplementSegment>();
  for (const shift of shifts) {
    const periods = shift.computed.breakAudit.deductedHours > 0 ? preBreakWagePeriods(shift) : classifiedWagePeriods(shift);
    for (const segment of groupedSupplementSegments(periods)) {
      const existing = grouped.get(segment.id);
      if (existing) existing.hours += segment.hours;
      else grouped.set(segment.id, { ...segment });
    }
  }
  return [...grouped.values()]
    .map((segment) => ({ ...segment, amount: segment.hours * segment.rate }))
    .sort((a, b) => a.fromMin - b.fromMin || a.toMin - b.toMin || a.rate - b.rate);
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
