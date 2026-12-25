import { type JobCurrencyAggregate, type JobCurrencyAggregateEntry, type PricedShift, type PayJobRow, resolveJobCurrencyAggregate } from "@payroll";
import type { PreviewDay } from "./copyPreview";

export type HeaderStyle = "detail" | "delta" | "selection";

/** CalendarHeaderTotals: the amount on the leading side and what sits opposite it. */
export type HeaderTotals = {
  currency: string;
  primary: number | null;
  secondary: number | null;
  secondaryCurrency: string;
  style: HeaderStyle;
  /** Selected days, shown before the selection total once there are two or more. */
  selectionCount: number | null;
  /** Whether `primary` is after tax; labels the amount a copy adds. */
  primaryIsAfterTax: boolean;
  /** The month holds more than one currency, so the amounts are the primary currency's. */
  mixedCurrency: boolean;
  /** The other currencies' totals the header opens on tap: the selection's while days are selected, else the month's. */
  breakdown: readonly JobCurrencyAggregateEntry[];
};

type Input = {
  /** The month's shifts that count toward totals. */
  monthShifts: readonly PricedShift[];
  /** The counting shifts on the selected dates; ignored while `selectedCount` is 0. */
  selectedShifts: readonly PricedShift[];
  selectedCount: number;
  /** Copy targets inside the month with their priced stand-ins, while copying. */
  copyPreview: ReadonlyMap<string, PreviewDay> | null;
  /** The saved shifts as priced beside the copies, by id. */
  copyRepriced?: ReadonlyMap<string, PricedShift>;
  jobs: readonly PayJobRow[];
  fallbackCurrency: string;
  now: Date;
  timeZone: string;
};

/** What an aggregate holds in one currency. Amounts in different currencies are never added together. */
function inCurrency({ primary, secondary }: JobCurrencyAggregate, currency: string) {
  const entries = [primary, ...secondary].filter((entry) => entry.currency === currency);
  return { amount: entries.reduce((sum, entry) => sum + entry.displayAmount, 0), hasTaxEnabled: entries.some((entry) => entry.hasTaxEnabled) };
}

const positive = (amount: number) => (amount > 0 ? amount : null);

/**
 * What the calendar header shows. The month total stays leading. Opposite it: the before-tax
 * amount, else the selection total, else (while copying) the amount the copies add, which
 * includes the overtime they cause on saved shifts and is in their own job's currency
 * (DraftShiftPricing). Dates the
 * copy would overlap add nothing; iOS keeps the lower-paying of the two there, which the
 * preview doesn't price separately.
 */
export function headerTotals(input: Input): HeaderTotals {
  const { jobs, fallbackCurrency, now, timeZone } = input;
  const aggregate = (shifts: readonly PricedShift[]) => resolveJobCurrencyAggregate([...shifts], [...jobs], fallbackCurrency, now, timeZone);
  const month = aggregate(input.monthShifts);
  const base = { currency: month.primary.currency, secondaryCurrency: month.primary.currency, mixedCurrency: month.hasMixedCurrency, selectionCount: null, breakdown: month.hasMixedCurrency ? month.secondary : [] };

  if (input.copyPreview) {
    const copies = [...input.copyPreview.values()].filter((day) => !day.conflict).map((day) => day.shift);
    // A target outside the month can still move the month's shifts into overtime.
    const after = aggregate([...input.monthShifts.map((shift) => input.copyRepriced?.get(shift.shift.id) ?? shift), ...copies]);
    const copyCurrency = copies.length > 0 ? aggregate(copies).primary.currency : after.primary.currency;
    const added = inCurrency(after, copyCurrency);
    const change = added.amount - inCurrency(month, copyCurrency).amount;
    if (input.copyPreview.size > 0 || change !== 0) {
      return {
        currency: after.primary.currency,
        primary: positive(after.primary.displayAmount),
        secondary: positive(change),
        secondaryCurrency: copyCurrency,
        style: "delta",
        selectionCount: null,
        primaryIsAfterTax: added.hasTaxEnabled,
        mixedCurrency: after.hasMixedCurrency,
        breakdown: after.hasMixedCurrency ? after.secondary : [],
      };
    }
  }

  if (input.selectedCount > 0) {
    const selection = aggregate(input.selectedShifts);
    return {
      ...base,
      primary: positive(month.primary.displayAmount),
      secondary: positive(selection.primary.displayAmount),
      secondaryCurrency: selection.primary.currency,
      style: "selection",
      selectionCount: input.selectedCount >= 2 ? input.selectedCount : null,
      breakdown: selection.hasMixedCurrency ? selection.secondary : [],
      primaryIsAfterTax: month.primary.hasTaxEnabled,
    };
  }

  const { primary } = month;
  const showGross = !month.hasMixedCurrency && primary.hasTaxEnabled && primary.grossAmount > 0 && primary.grossAmount !== primary.displayAmount;
  return { ...base, primary: positive(primary.displayAmount), secondary: showGross ? primary.grossAmount : null, style: "detail", primaryIsAfterTax: primary.hasTaxEnabled };
}
