// The job columns the pay editor writes, as `jobs:update` and `wageSnapshots:applyChange` take them.
import type { PayPeriods, StoredPayPeriod } from "@payroll";
import type { ClearableColumn, RowChanges } from "@/data/writes";
import { isCalendarMonth, type PaydayTimeline } from "../model/schedule";

export type JobColumns = { set: RowChanges<"jobs">; clear: ClearableColumn<"jobs">[] };

/** LocalStoreActor.updateJobPayday: payday and history sync as one value. */
export const paydayColumns = (timeline: PaydayTimeline): JobColumns =>
  timeline.paydayHistory.length > 0
    ? { set: { payroll_day: timeline.payrollDay, payday_history: timeline.paydayHistory }, clear: [] }
    : { set: { payroll_day: timeline.payrollDay }, clear: ["payday_history"] };

/** LocalStoreActor.changeJobPayPeriod with the periods already worked out. The calendar month is stored as no value. */
function payPeriodColumns(periods: PayPeriods): JobColumns {
  const columns: JobColumns = { set: {}, clear: [] };
  if (isCalendarMonth(periods.period)) columns.clear.push("pay_period");
  else columns.set.pay_period = periods.period as StoredPayPeriod;
  if (periods.periodHistory.length > 0) columns.set.pay_period_history = periods.periodHistory;
  else columns.clear.push("pay_period_history");
  return columns;
}

/**
 * The half-tax month a save of the pay editor writes. It writes one only when the person picked
 * another month than the editor opened with, so a month another device chose meanwhile stays.
 */
export const halfTaxMonthEdit = (opening: number | null, selected: number | null): { halfTaxMonth?: number | null } =>
  selected === opening ? {} : { halfTaxMonth: selected };

/**
 * The job update one save in the pay editor makes, or null when it leaves the job alone. The
 * half-tax month rides in the same update: saved on its own first, it raised the job's revision
 * under the payday's write, which then failed as a conflict.
 */
export function payChangeJobColumns(change: {
  payday: PaydayTimeline | null;
  periods: PayPeriods | null;
  /** Absent when unchanged; null turns it off. */
  halfTaxMonth?: number | null;
}): JobColumns | null {
  const parts: JobColumns[] = [];
  if (change.payday) parts.push(paydayColumns(change.payday));
  if (change.periods) parts.push(payPeriodColumns(change.periods));
  if (change.halfTaxMonth === null) parts.push({ set: {}, clear: ["half_tax_month"] });
  else if (change.halfTaxMonth !== undefined) parts.push({ set: { half_tax_month: change.halfTaxMonth }, clear: [] });
  if (parts.length === 0) return null;
  return { set: Object.assign({}, ...parts.map((p) => p.set)) as RowChanges<"jobs">, clear: parts.flatMap((p) => p.clear) };
}
