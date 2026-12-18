import {
  breakDeductionBreakdown,
  groupedSupplementSegments,
  payTotals,
  type PricedShift,
  shiftGrossPay,
  shiftNetPay,
  shiftTaxAmount,
  type SupplementSegment,
  type WagePeriod,
} from "@payroll";

// How the details sheet splits a priced shift's pay into rows: ShiftBreakdown.swift and the
// computed properties of ShiftDetailsSheet.swift. Every amount comes from the engine's wage
// periods and `payTotals`; this file only groups them for display.

export type { SupplementSegment };
export { isWageAddition } from "@payroll";

const roundCents = (amount: number) => Math.round(amount * 100) / 100;

/** SupplementSegment.grouped: one row per supplement, so overlapping ones never show as their sum. */
export const groupSupplementSegments = (periods: readonly WagePeriod[]) => groupedSupplementSegments([...periods]);

export type BreakDeductionPart =
  | { kind: "base"; hours: number; rate: number | null; amount: number }
  | { kind: "supplement"; segment: SupplementSegment; hours: number; rate: number; amount: number };

/** BreakDeductionBreakdown.make: what the break took, from base pay and each supplement. */
export function breakDeductionParts(original: readonly WagePeriod[], adjusted: readonly WagePeriod[]): BreakDeductionPart[] | null {
  const parts = breakDeductionBreakdown([...original], [...adjusted])?.parts ?? [];
  const rows = parts.flatMap((part): BreakDeductionPart[] => {
    if (part.kind === "base") return [{ kind: "base", hours: part.hours, rate: part.rate, amount: part.amount }];
    return part.segment && part.rate != null
      ? [{ kind: "supplement", segment: part.segment, hours: part.hours, rate: part.rate, amount: part.amount }]
      : [];
  });
  return rows.length > 0 ? rows : null;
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
  // The overtime premium alone. The supplements kept during overtime show with the others.
  const overtimeSegments = groupSupplementSegments(computed.wagePeriods).filter((segment) => segment.isOvertime);
  const overtimeAmount = roundCents(overtimeSegments.reduce((sum, segment) => sum + segment.hours * segment.rate, 0));

  const parts = computed.breakAudit.deductedHours > 0 ? breakDeductionParts(computed.originalWagePeriods, computed.wagePeriods) : null;
  const preBreak = parts ? payTotals(computed.originalWagePeriods) : null;
  const totalSupplement = preBreak ? preBreak.supplementPay : computed.supplementPay;
  const supplementSegments = groupSupplementSegments(parts ? computed.originalWagePeriods : computed.wagePeriods)
    .filter((segment) => !segment.isOvertime);
  const supplementAmount = roundCents(Math.max(0, totalSupplement - overtimeAmount));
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
