// Ports of Models/WageTimelineEntry.swift (WageTimelineProcessor), Models/PayHistoryItem.swift and
// Models/PaySettingsContext.swift. Every function that reads "today" takes it as yyyy-MM-dd.
import { addDays, adjustPayoutTax, isValidISODate, payoutDateForDate } from "@payroll";
import type { WageSnapshotRow } from "@/data/reads";
import { currentLocale, t } from "@/i18n";
import { formatMoney } from "@/ui/format";
import { supplementRates } from "./supplementRates";
import { rowBreakMethod, settingsFromRow, sameValue, snapshotOn } from "./settings";
import type { PaydayTimelineChange, PayoutSchedule } from "./schedule";
import type { PayChangeItem } from "./changeItems";

export type EntryType = "future" | "current" | "past";
export type WageChangeType = "wage" | "tariffLevel" | "tax" | "breaks" | "supplements" | "overtime";

/** A difference between consecutive snapshots. */
export type WageChange = { description: string; type: WageChangeType };

export type WageTimelineEntry = {
  id: string;
  snapshot: WageSnapshotRow;
  type: EntryType;
  title: string;
  dateRange: string;
  /** The last day the entry applies to, or null for the newest. */
  endDate: string | null;
  changes: WageChange[];
};

export const isBaseline = (snapshot: Pick<WageSnapshotRow, "from_date">) => snapshot.from_date == null;

export const wageChangeOf = (entry: WageTimelineEntry): string | null => entry.changes.find((c) => c.type === "wage")?.description ?? null;
export const otherChangesOf = (entry: WageTimelineEntry): string[] => entry.changes.filter((c) => c.type !== "wage").map((c) => c.description);

/** The values a snapshot has when its optional columns are empty (WageSnapshot.effective*). */
export function effectiveValues(row: WageSnapshotRow) {
  return {
    taxEnabled: row.tax_enabled ?? false,
    taxPercentage: row.tax_percentage ?? 0,
    breakEnabled: row.break_enabled ?? true,
    breakMethod: rowBreakMethod(row),
    breakThresholdHours: row.break_threshold_hours ?? 5.5,
    breakDeductionMinutes: row.break_deduction_minutes ?? 30,
    breakOffsetMinutes: row.break_offset_minutes ?? null,
  };
}

/** "kr 276.50/hr" or "$27.50/hr", like formatHourlyAmount. */
export const hourlyAmount = (amount: number, currency: string) => formatMoney(amount, currency, { decimals: true }) + t("common.perHour.short");

const yearOf = (iso: string) => Number(iso.slice(0, 4));

/** "4 Dec", with the year when it is not the year of `today` (WageTimelineProcessor.formatDate). */
export function formatTimelineDate(iso: string, today: string): string {
  if (!isValidISODate(iso)) return iso;
  const withYear = yearOf(iso) !== yearOf(today);
  return new Intl.DateTimeFormat(currentLocale(), {
    day: "numeric",
    month: "short",
    ...(withYear && { year: "numeric" }),
    timeZone: "UTC",
    calendar: "gregory",
  }).format(new Date(`${iso}T00:00:00Z`));
}

export function entryTitle(snapshot: Pick<WageSnapshotRow, "from_date">, today: string): string {
  return snapshot.from_date != null
    ? t("settings.pay.period.from", formatTimelineDate(snapshot.from_date, today))
    : t("settings.pay.history.startingPay");
}

/** The last day `snapshot` applies to: the day before the next entry starts (WageTimelineProcessor.endDate). */
export function endDateOf(snapshot: Pick<WageSnapshotRow, "from_date">, snapshots: readonly Pick<WageSnapshotRow, "from_date">[]): string | null {
  let next: string | null = null;
  for (const { from_date } of snapshots) {
    if (from_date == null) continue;
    if (snapshot.from_date != null && from_date <= snapshot.from_date) continue;
    if (next === null || from_date < next) next = from_date;
  }
  return next === null ? null : addDays(next, -1);
}

export function formatDateRange(fromDate: string | null, endDate: string | null, today: string): string {
  if (fromDate === null) {
    return endDate !== null ? t("settings.pay.period.through", formatTimelineDate(endDate, today)) : t("settings.pay.period.allShifts");
  }
  const from = formatTimelineDate(fromDate, today);
  return endDate !== null ? `${from} – ${formatTimelineDate(endDate, today)}` : t("settings.pay.period.from", from);
}

const percentPoints = (value: number) => new Intl.NumberFormat(currentLocale(), { style: "percent", maximumFractionDigits: 0 }).format(value / 100);

/** What changed from `previous` (the next older snapshot) to `current`. */
function detectChanges(current: WageSnapshotRow, previous: WageSnapshotRow | null, currency: string): WageChange[] {
  if (previous === null) return [];
  const changes: WageChange[] = [];
  const now = effectiveValues(current);
  const before = effectiveValues(previous);

  if (current.hourly_wage !== previous.hourly_wage) {
    changes.push({ description: `${hourlyAmount(previous.hourly_wage, currency)} → ${hourlyAmount(current.hourly_wage, currency)}`, type: "wage" });
  }

  const level = current.wage_level ?? null;
  const previousLevel = previous.wage_level ?? null;
  if (level !== previousLevel) {
    if (level === null) changes.push({ description: t("timeline.switchedToCustom"), type: "tariffLevel" });
    else if (previousLevel === null) changes.push({ description: t("timeline.switchedToTariff"), type: "tariffLevel" });
    else changes.push({ description: t("timeline.levelChange", previousLevel, level), type: "tariffLevel" });
  }

  if (now.taxEnabled !== before.taxEnabled) {
    changes.push({ description: now.taxEnabled ? t("timeline.taxEnabled") : t("timeline.taxDisabled"), type: "tax" });
  } else if (now.taxEnabled && now.taxPercentage !== before.taxPercentage) {
    changes.push({ description: t("timeline.taxChange", percentPoints(before.taxPercentage), percentPoints(now.taxPercentage)), type: "tax" });
  }

  if (now.breakEnabled !== before.breakEnabled) {
    changes.push({ description: now.breakEnabled ? t("timeline.breakEnabled") : t("timeline.breakDisabled"), type: "breaks" });
  } else if (
    now.breakEnabled &&
    (now.breakMethod !== before.breakMethod ||
      now.breakThresholdHours !== before.breakThresholdHours ||
      now.breakDeductionMinutes !== before.breakDeductionMinutes ||
      (now.breakMethod === "fixed_offset" && now.breakOffsetMinutes !== before.breakOffsetMinutes))
  ) {
    changes.push({ description: t("timeline.breakSettingsChanged"), type: "breaks" });
  }

  const rules = settingsFromRow(current).supplements.rules;
  const previousRules = settingsFromRow(previous).supplements.rules;
  const diff = supplementRates(rules).length - supplementRates(previousRules).length;
  if (diff !== 0) {
    changes.push({ description: diff > 0 ? t("timeline.supplementsAdded", diff) : t("timeline.supplementsRemoved", -diff), type: "supplements" });
  } else if (!sameValue(rules, previousRules)) {
    changes.push({ description: t("timeline.supplementsChanged"), type: "supplements" });
  }

  if (!sameValue(settingsFromRow(current).overtime, settingsFromRow(previous).overtime)) {
    changes.push({ description: t("timeline.overtimeChanged"), type: "overtime" });
  }

  if ((current.tariff_type_id ?? null) !== (previous.tariff_type_id ?? null) && level !== null && previousLevel !== null) {
    changes.push({ description: t("timeline.tariffChanged"), type: "tariffLevel" });
  }
  return changes;
}

/** `WageTimelineProcessor.processSnapshots`: entries from the newest to the oldest, the first one in force marked current. */
export function processSnapshots(snapshots: readonly WageSnapshotRow[], currency: string, today: string): WageTimelineEntry[] {
  const sorted = [...snapshots].sort((a, b) => (b.from_date ?? "").localeCompare(a.from_date ?? ""));
  let foundCurrent = false;
  return sorted.map((snapshot, index): WageTimelineEntry => {
    const newer = index > 0 ? sorted[index - 1]! : null;
    const older = index < sorted.length - 1 ? sorted[index + 1]! : null;

    let type: EntryType;
    if (snapshot.from_date != null && snapshot.from_date > today) {
      type = "future";
    } else if (foundCurrent) {
      type = "past";
    } else {
      type = "current";
      foundCurrent = true;
    }

    const newerStart = newer?.from_date;
    const endDate = newerStart != null ? addDays(newerStart, -1) : null;
    return {
      id: snapshot.id,
      snapshot,
      type,
      title: entryTitle(snapshot, today),
      dateRange: formatDateRange(snapshot.from_date ?? null, endDate, today),
      endDate,
      changes: detectChanges(snapshot, older, currency),
    };
  });
}

// MARK: - How long one setting keeps its value

/** Whether two snapshots hold the same value for one part of pay. Payday and pay period never merge. */
export function sameSetting(item: PayChangeItem, a: WageSnapshotRow, b: WageSnapshotRow): boolean {
  switch (item) {
    case "supplements":
      return sameValue(settingsFromRow(a).supplements, settingsFromRow(b).supplements);
    case "overtime":
      return sameValue(settingsFromRow(a).overtime, settingsFromRow(b).overtime);
    case "breaks": {
      const x = effectiveValues(a);
      const y = effectiveValues(b);
      return (
        x.breakEnabled === y.breakEnabled &&
        x.breakMethod === y.breakMethod &&
        x.breakThresholdHours === y.breakThresholdHours &&
        x.breakDeductionMinutes === y.breakDeductionMinutes &&
        x.breakOffsetMinutes === y.breakOffsetMinutes
      );
    }
    case "tax": {
      const x = effectiveValues(a);
      const y = effectiveValues(b);
      return x.taxEnabled === y.taxEnabled && x.taxPercentage === y.taxPercentage;
    }
    case "wage":
      return (
        a.hourly_wage === b.hourly_wage &&
        (a.wage_level ?? null) === (b.wage_level ?? null) &&
        (a.wage_addition ?? null) === (b.wage_addition ?? null) &&
        (a.tariff_type_id ?? null) === (b.tariff_type_id ?? null)
      );
    default:
      return false;
  }
}

/**
 * The first day the snapshot's `item` has its value and the last one, or null when it still has it
 * (a baseline starts with null). Neighbours with an equal setting extend the stretch both ways.
 */
export function settingSpan(snapshots: readonly WageSnapshotRow[], snapshotId: string, item: PayChangeItem): { from: string | null; end: string | null } | null {
  const sorted = [...snapshots].sort((a, b) => (a.from_date ?? "").localeCompare(b.from_date ?? ""));
  const index = sorted.findIndex((row) => row.id === snapshotId);
  if (index < 0) return null;
  const shown = sorted[index]!;
  let first = index;
  while (first > 0 && sameSetting(item, sorted[first - 1]!, shown)) first -= 1;
  let next = index + 1;
  while (next < sorted.length && sameSetting(item, sorted[next]!, shown)) next += 1;
  const nextStart = sorted[next]?.from_date;
  return { from: sorted[first]!.from_date ?? null, end: nextStart != null ? addDays(nextStart, -1) : null };
}

/** The "Applies to" text for one setting of a snapshot, formatted like a history entry's dates. */
export function settingRangeText(snapshots: readonly WageSnapshotRow[], snapshotId: string, item: PayChangeItem, today: string): string | null {
  const span = settingSpan(snapshots, snapshotId, item);
  return span && formatDateRange(span.from, span.end, today);
}

// MARK: - Pay history

export type PayHistoryItem =
  | { kind: "wage"; id: string; entry: WageTimelineEntry }
  | { kind: "payday"; id: string; change: PaydayTimelineChange; type: EntryType };

const startOf = (item: PayHistoryItem): string => (item.kind === "wage" ? (item.entry.snapshot.from_date ?? "") : item.change.firstWindowStart);

/** Wage entries and payday changes, newest first. At the same start the wage entry comes first. */
export function mergeHistory(entries: readonly WageTimelineEntry[], changes: readonly PaydayTimelineChange[], today: string): PayHistoryItem[] {
  // Only the wage entry in use today gets the Current tag, so the list has one.
  const wage = entries.map((entry): PayHistoryItem => ({ kind: "wage", id: entry.id, entry }));
  const payday = changes.map(
    (change): PayHistoryItem => ({
      kind: "payday",
      id: `payday-${change.lastWindowEnd}`,
      change,
      type: change.firstWindowStart > today ? "future" : "past",
    }),
  );
  return [...wage, ...payday].sort((a, b) => {
    const left = startOf(a);
    const right = startOf(b);
    if (left !== right) return left < right ? 1 : -1;
    return Number(b.kind === "wage") - Number(a.kind === "wage") || 0;
  });
}

// MARK: - Settings on a date

/** Work settings on the shift date and tax settings on the payday of its pay period (PaySettingsContext). */
export type PaySettingsContext = {
  workDate: string;
  /** The nominal payout date of the window holding the work date. */
  taxDate: string;
  wageSnapshot: WageSnapshotRow | null;
  taxSnapshot: WageSnapshotRow | null;
  appliesHalfTax: boolean;
  /** The tax rate the payout uses, halved in the half-tax month. */
  effectiveTaxPercentage: number;
};

export function paySettingsContext(
  workDate: string,
  snapshots: readonly WageSnapshotRow[],
  schedule: PayoutSchedule,
  halfTaxMonth: number | null,
): PaySettingsContext {
  const taxDate = payoutDateForDate(schedule, workDate);
  const wageSnapshot = snapshotOn(workDate, [...snapshots]);
  const taxSnapshot = snapshotOn(taxDate, [...snapshots]);
  const payoutMonth = Number(taxDate.slice(5, 7)) || 1;
  const appliesHalfTax = halfTaxMonth === payoutMonth;
  const tax = taxSnapshot ? effectiveValues(taxSnapshot) : null;
  const effectiveTaxPercentage =
    tax && tax.taxEnabled ? adjustPayoutTax({ enabled: true, percentage: tax.taxPercentage }, payoutMonth, appliesHalfTax ? payoutMonth : null).percentage : 0;
  return { workDate, taxDate, wageSnapshot, taxSnapshot, appliesHalfTax, effectiveTaxPercentage };
}
