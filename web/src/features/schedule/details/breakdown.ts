import { payTotals, type PricedShift, shiftGrossPay, shiftNetPay, shiftTaxAmount, type WagePeriod } from "@payroll";

// How the details sheet splits a priced shift's pay into rows: ShiftBreakdown.swift and the
// computed properties of ShiftDetailsSheet.swift. Every amount comes from the engine's wage
// periods and `payTotals`; this file only groups them for display.

export type SupplementSegment = { fromMin: number; toMin: number; rate: number; hours: number };

const minutes = (period: WagePeriod) => period.toMin - period.fromMin;
const roundCents = (amount: number) => Math.round(amount * 100) / 100;

/** SupplementSegment.grouped: adjacent periods with the same supplement rate, as one row. */
export function groupSupplementSegments(periods: readonly WagePeriod[]): SupplementSegment[] {
  const result: (SupplementSegment & { overtime: boolean })[] = [];
  for (const period of periods) {
    if (minutes(period) <= 0 || period.supplementRate <= 0) continue;
    const overtime = period.isOvertime === true;
    const last = result.at(-1);
    if (last && last.toMin === period.fromMin && last.rate === period.supplementRate && last.overtime === overtime) {
      last.toMin = period.toMin;
      last.hours += minutes(period) / 60;
    } else {
      result.push({ fromMin: period.fromMin, toMin: period.toMin, rate: period.supplementRate, hours: minutes(period) / 60, overtime });
    }
  }
  return result.map(({ overtime: _, ...segment }) => segment);
}

export type BreakDeductionPart =
  | { kind: "base"; hours: number; rate: number | null; amount: number }
  | { kind: "supplement"; segment: SupplementSegment; hours: number; rate: number; amount: number };

function overlapping(periods: readonly WagePeriod[], from: number, to: number, rate: number) {
  let hours = 0;
  let pay = 0;
  for (const period of periods) {
    if (period.supplementRate !== rate) continue;
    const overlap = (Math.min(period.toMin, to) - Math.max(period.fromMin, from)) / 60;
    if (overlap <= 0) continue;
    hours += overlap;
    pay += overlap * rate;
  }
  return { hours, pay };
}

/** BreakDeductionBreakdown.make: what the break took, from base pay and each supplement band. */
export function breakDeductionParts(original: readonly WagePeriod[], adjusted: readonly WagePeriod[]): BreakDeductionPart[] | null {
  const before = payTotals([...original]);
  const after = payTotals([...adjusted]);
  const parts: BreakDeductionPart[] = [];

  const baseAmount = roundCents(Math.max(0, before.basePay - after.basePay));
  const hoursOf = (periods: readonly WagePeriod[]) => periods.reduce((sum, p) => sum + Math.max(0, minutes(p) / 60), 0);
  const baseHours = Math.max(0, hoursOf(original) - hoursOf(adjusted));
  if (roundCents(baseAmount) > 0) parts.push({ kind: "base", hours: baseHours, rate: baseHours > 0 ? baseAmount / baseHours : null, amount: baseAmount });

  const supplementParts: Extract<BreakDeductionPart, { kind: "supplement" }>[] = [];
  for (let index = 0; index < original.length; ) {
    const period = original[index]!;
    if (period.supplementRate <= 0) {
      index++;
      continue;
    }
    const rate = period.supplementRate;
    let end = period.toMin;
    let next = index + 1;
    while (next < original.length && original[next]!.supplementRate === rate) end = original[next++]!.toMin;
    const was = overlapping(original, period.fromMin, end, rate);
    const now = overlapping(adjusted, period.fromMin, end, rate);
    const hours = Math.max(0, was.hours - now.hours);
    if (hours > 0) {
      supplementParts.push({
        kind: "supplement",
        segment: { fromMin: period.fromMin, toMin: end, rate, hours },
        hours,
        rate,
        amount: roundCents(Math.max(0, was.pay - now.pay)),
      });
    }
    index = next;
  }

  // The rows must add up to the difference of the rounded totals, so the last row takes the remainder.
  let remaining = roundCents(Math.max(0, before.supplementPay - after.supplementPay));
  supplementParts.forEach((part, index) => {
    const amount = index === supplementParts.length - 1 ? remaining : Math.min(part.amount, remaining);
    remaining = roundCents(remaining - amount);
    if (roundCents(amount) > 0) parts.push({ ...part, amount });
  });

  return parts.length > 0 ? parts : null;
}

export type ShiftBreakdown = {
  headline: { amount: number; net: boolean };
  base: number;
  supplement: { amount: number; segments: SupplementSegment[] };
  overtime: { amount: number; segments: SupplementSegment[] };
  breakDeduction: { amount: number; parts: BreakDeductionPart[] } | null;
  tax: { gross: number; amount: number } | null;
  /** Whether any of base/supplement/overtime/break rows show. */
  hasComponents: boolean;
};

export function shiftBreakdown(priced: PricedShift): ShiftBreakdown {
  const computed = priced.computed;
  const taxAmount = shiftTaxAmount(priced);
  const showsTax = priced.taxEnabled && taxAmount > 0;
  const overtimePeriods = computed.wagePeriods.filter((period) => period.isOvertime === true);
  const overtimeAmount = payTotals(overtimePeriods).supplementPay;

  const parts = computed.breakAudit.deductedHours > 0 ? breakDeductionParts(computed.originalWagePeriods, computed.wagePeriods) : null;
  const preBreak = parts ? payTotals(computed.originalWagePeriods) : null;
  const totalSupplement = preBreak ? preBreak.supplementPay : computed.supplementPay;
  const supplementSegments = groupSupplementSegments(
    (parts ? computed.originalWagePeriods : computed.wagePeriods).filter((period) => period.isOvertime !== true),
  );
  const supplementAmount = roundCents(Math.max(0, totalSupplement - overtimeAmount));
  const overtimeSegments = groupSupplementSegments(overtimePeriods);
  const hasSupplement = supplementAmount > 0 && supplementSegments.length > 0;
  const hasOvertime = overtimeAmount > 0 && overtimeSegments.length > 0;

  return {
    headline: { amount: showsTax ? shiftNetPay(priced) : shiftGrossPay(priced), net: showsTax },
    base: preBreak ? preBreak.basePay : computed.basePay,
    supplement: { amount: hasSupplement ? supplementAmount : 0, segments: hasSupplement ? supplementSegments : [] },
    overtime: { amount: hasOvertime ? overtimeAmount : 0, segments: hasOvertime ? overtimeSegments : [] },
    breakDeduction: parts ? { amount: parts.reduce((sum, part) => sum + part.amount, 0), parts } : null,
    tax: showsTax ? { gross: shiftGrossPay(priced), amount: taxAmount } : null,
    hasComponents: hasSupplement || hasOvertime || parts !== null,
  };
}

/** "21:00", or "01:00 (+1)" past midnight, as SupplementSegment.formatTime. */
export function segmentClock(totalMinutes: number): string {
  const dayOffset = Math.trunc(totalMinutes / 1440);
  const remainder = Math.trunc(totalMinutes) % 1440;
  const normalized = remainder < 0 ? remainder + 1440 : remainder;
  const base = `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(normalized % 60).padStart(2, "0")}`;
  return dayOffset > 0 ? `${base} (+${dayOffset})` : dayOffset < 0 ? `${base} (${dayOffset})` : base;
}
