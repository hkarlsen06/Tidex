import { DEFAULT_BREAK_MINUTES, DEFAULT_BREAK_THRESHOLD_HOURS } from "./limits";
import { snapshotForDate } from "./snapshots";
import type { BreakMethod, OvertimeConfig, OvertimeRule, SupplementRule } from "./types";

// What a change to one pay entry does to the entries after it. Port of WageSnapshotEditorInput.swift
// and the carry-forward in WageChangePlanner.swift, which decide which entry prices which shift. The
// web pay editor and the MCP tool `set_pay` both use it, so they follow the Swift line by line.

/** One entry's settings, as the editor writes them. Dates are yyyy-MM-dd. */
export type SnapshotSettings = {
  /** null for the job's baseline. */
  fromDate: string | null;
  hourlyWage: number;
  /** null for a custom wage. */
  wageLevel: number | null;
  /** hourlyWage minus the agreement level's table rate. null at the table rate and on custom pay. */
  wageAddition: number | null;
  supplements: { rules: SupplementRule[] };
  overtime: OvertimeConfig;
  taxEnabled: boolean;
  taxPercentage: number;
  breakEnabled: boolean;
  breakMethod: BreakMethod;
  breakThresholdHours: number;
  breakDeductionMinutes: number;
  /** Minutes after the shift starts when the break begins. Set only with the fixed_offset method. */
  breakOffsetMinutes: number | null;
  tariffTypeId: string | null;
};

/** `supplements` holds the rules without `origin`, `localSupplements` the ones the user added on top of an agreement. */
export type SnapshotSection = "wage" | "supplements" | "localSupplements" | "overtime" | "tax" | "breaks";
export const SNAPSHOT_SECTIONS: readonly SnapshotSection[] = ["wage", "supplements", "localSupplements", "overtime", "tax", "breaks"];

/** The stored columns the settings come from. A row may leave any optional one out. */
export type SettingsRow = {
  from_date?: string | null;
  hourly_wage: number;
  wage_level?: number | null;
  wage_addition?: number | null;
  tariff_type_id?: string | null;
  supplements?: unknown;
  overtime?: unknown;
  tax_enabled?: boolean | null;
  tax_percentage?: number | null;
  break_enabled?: boolean | null;
  break_method?: string | null;
  break_threshold_hours?: number | null;
  break_deduction_minutes?: number | null;
  break_offset_minutes?: number | null;
};

// ---------- Overtime and supplements ----------

export const DISABLED_OVERTIME: OvertimeConfig = { enabled: false, weeklyThresholdHours: 40, rules: [], retainSupplements: false };

const stringArray = (value: unknown) => Array.isArray(value) && value.every((item) => typeof item === "string");

/** OvertimeRule's decoder: days, appliesOnHolidays, from, to and percent are required; dates lists are optional. */
function decodesAsRule(rule: OvertimeRule): boolean {
  return (
    Array.isArray(rule?.days) &&
    rule.days.every((day) => typeof day === "number") &&
    typeof rule.appliesOnHolidays === "boolean" &&
    typeof rule.from === "string" &&
    typeof rule.to === "string" &&
    typeof rule.percent === "number" &&
    (rule.dates == null || stringArray(rule.dates)) &&
    (rule.excludedDates == null || stringArray(rule.excludedDates))
  );
}

/** What the Swift decoder does with a stored overtime column: null is disabled, retainSupplements defaults to false. */
export function normalizeOvertime(config: OvertimeConfig | null | undefined): OvertimeConfig {
  // WageSnapshot decodes overtime with `try?`: a value missing a required field, here or in any rule, reads as disabled.
  if (!config || typeof config.enabled !== "boolean" || typeof config.weeklyThresholdHours !== "number" || !Array.isArray(config.rules)) {
    return DISABLED_OVERTIME;
  }
  if (!config.rules.every(decodesAsRule)) return DISABLED_OVERTIME;
  return { ...config, retainSupplements: config.retainSupplements ?? false };
}

/** The rules the user added on top of an agreement (`origin: "local"`). */
export const isLocalRule = (rule: Pick<SupplementRule, "origin">) => rule.origin === "local";

/** The rules without `origin`: an agreement's, or the user's own on custom pay. */
export const agreementRules = (rules: readonly SupplementRule[]): SupplementRule[] => rules.filter((rule) => !isLocalRule(rule));

export const localRules = (rules: readonly SupplementRule[]): SupplementRule[] => rules.filter(isLocalRule);

// ---------- Settings of one entry ----------

const BREAK_METHODS = new Set<BreakMethod>(["proportional", "base_only", "end_of_shift", "fixed_offset", "none"]);

/** The entry's break method, proportional when missing or unknown (BreakMethod decoding). */
export function rowBreakMethod(row: Pick<SettingsRow, "break_method">): BreakMethod {
  const method = row.break_method as BreakMethod | null | undefined;
  return method != null && BREAK_METHODS.has(method) ? method : "proportional";
}

/** `WageSnapshotEditorInput(from:)`. */
export function settingsFromRow(row: SettingsRow): SnapshotSettings {
  const breakMethod = rowBreakMethod(row);
  return {
    fromDate: row.from_date ?? null,
    hourlyWage: row.hourly_wage,
    wageLevel: row.wage_level ?? null,
    wageAddition: row.wage_level != null && row.tariff_type_id != null ? (row.wage_addition ?? null) : null,
    supplements: { rules: (row.supplements as { rules?: SupplementRule[] } | null | undefined)?.rules ?? [] },
    overtime: normalizeOvertime(row.overtime as OvertimeConfig | null | undefined),
    taxEnabled: row.tax_enabled ?? false,
    taxPercentage: row.tax_percentage ?? 0,
    breakEnabled: (row.break_enabled ?? true) && breakMethod !== "none",
    breakMethod,
    breakThresholdHours: row.break_threshold_hours ?? DEFAULT_BREAK_THRESHOLD_HOURS,
    breakDeductionMinutes: row.break_deduction_minutes ?? DEFAULT_BREAK_MINUTES,
    breakOffsetMinutes: breakMethod === "fixed_offset" ? (row.break_offset_minutes ?? null) : null,
    tariffTypeId: row.tariff_type_id ?? null,
  };
}

/** Structural equality like Swift's synthesized `==`: a missing optional equals nil, arrays keep order. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null || b == null) return a == null && b == null;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => sameValue(v, b[i]));
  }
  if (typeof a === "object" && typeof b === "object") {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) {
      if (!sameValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) return false;
    }
    return true;
  }
  return false;
}

/** The overtime values without the marker, which says who owns them. */
function withoutMarker(overtime: SnapshotSettings["overtime"]) {
  const { followsAgreement: _marker, ...rest } = normalizeOvertime(overtime);
  return rest;
}

/** Who owns the rule is state too, so a marker change counts. Custom pay has no marker. */
function sameOvertime(a: SnapshotSettings, b: SnapshotSettings) {
  if (!sameValue(withoutMarker(a.overtime), withoutMarker(b.overtime))) return false;
  return a.tariffTypeId == null || b.tariffTypeId == null || sameValue(a.overtime.followsAgreement, b.overtime.followsAgreement);
}

/**
 * Whether the later entry still has `other`'s settings, so a change to them carries forward. An
 * older build saves overtime without its owner, so a missing owner matches either.
 */
export function sharesSettings(later: SnapshotSettings, other: SnapshotSettings, section: SnapshotSection): boolean {
  if (section !== "overtime" || later.overtime.followsAgreement != null) return hasSameSettings(later, other, section);
  const owner = other.overtime.followsAgreement;
  return hasSameSettings({ ...later, overtime: { ...later.overtime, ...(owner == null ? {} : { followsAgreement: owner }) } }, other, section);
}

export function hasSameSettings(a: SnapshotSettings, b: SnapshotSettings, section: SnapshotSection): boolean {
  switch (section) {
    case "wage":
      return a.hourlyWage === b.hourlyWage && a.wageLevel === b.wageLevel && a.tariffTypeId === b.tariffTypeId && a.wageAddition === b.wageAddition;
    case "supplements":
      return sameValue(agreementRules(a.supplements.rules), agreementRules(b.supplements.rules));
    case "localSupplements":
      return sameValue(localRules(a.supplements.rules), localRules(b.supplements.rules));
    case "overtime":
      return sameOvertime(a, b);
    case "tax":
      return a.taxEnabled === b.taxEnabled && (!a.taxEnabled || a.taxPercentage === b.taxPercentage);
    case "breaks":
      return (
        a.breakEnabled === b.breakEnabled &&
        a.breakMethod === b.breakMethod &&
        a.breakThresholdHours === b.breakThresholdHours &&
        a.breakDeductionMinutes === b.breakDeductionMinutes &&
        (a.breakMethod !== "fixed_offset" || a.breakOffsetMinutes === b.breakOffsetMinutes)
      );
  }
}

/** `copySettings(in:from:)`: `target` with `section` taken from `source`. */
export function copySettings(target: SnapshotSettings, section: SnapshotSection, source: SnapshotSettings): SnapshotSettings {
  switch (section) {
    case "wage": {
      const wage = { ...target, hourlyWage: source.hourlyWage, wageLevel: source.wageLevel, tariffTypeId: source.tariffTypeId, wageAddition: source.wageAddition };
      // Custom pay has no marker, and the server would strip the agreement's daily limit if one stayed.
      if (wage.tariffTypeId != null) return wage;
      const { followsAgreement: _dropped, ...overtime } = wage.overtime;
      return { ...wage, overtime };
    }
    case "supplements":
      return { ...target, supplements: { ...source.supplements, rules: [...agreementRules(source.supplements.rules), ...localRules(target.supplements.rules)] } };
    case "localSupplements":
      return { ...target, supplements: { ...target.supplements, rules: [...agreementRules(target.supplements.rules), ...localRules(source.supplements.rules)] } };
    case "overtime": {
      if (target.tariffTypeId != null) return { ...target, overtime: source.overtime };
      const { followsAgreement: _dropped, ...overtime } = source.overtime;
      return { ...target, overtime };
    }
    case "tax":
      return { ...target, taxEnabled: source.taxEnabled, taxPercentage: source.taxPercentage };
    case "breaks":
      return {
        ...target,
        breakEnabled: source.breakEnabled,
        breakMethod: source.breakMethod,
        breakThresholdHours: source.breakThresholdHours,
        breakDeductionMinutes: source.breakDeductionMinutes,
        breakOffsetMinutes: source.breakOffsetMinutes,
      };
  }
}

export function sectionsDiffering(a: SnapshotSettings, b: SnapshotSettings): SnapshotSection[] {
  return SNAPSHOT_SECTIONS.filter((section) => !hasSameSettings(a, b, section));
}

/** The snapshot in effect on a day: the newest dated one on or before it, else the baseline. */
export function snapshotOn<S extends { from_date?: string | null }>(dateISO: string, snapshots: S[]): S | null {
  return snapshotForDate(dateISO, snapshots);
}

// ---------- Entries after the changed one ----------

/** A later entry a change reached: the sections it took and its settings with them. */
export type CarriedChange<S> = { snapshot: S; sections: SnapshotSection[]; settings: SnapshotSettings };

/**
 * Later entries take the edit for each section they still had the old value in, until one changed it
 * on purpose. `afterDate` is the changed entry's start, null for the baseline, and `others` leaves that
 * entry out.
 */
export function carryForward<S extends SettingsRow>(
  sections: readonly SnapshotSection[],
  oldSettings: SnapshotSettings,
  newSettings: SnapshotSettings,
  afterDate: string | null,
  others: readonly S[],
): CarriedChange<S>[] {
  const later = others
    .filter((s) => s.from_date != null && (afterDate === null || s.from_date > afterDate))
    .sort((a, b) => (a.from_date ?? "").localeCompare(b.from_date ?? ""));
  let carrying = [...sections];
  const carried: CarriedChange<S>[] = [];
  for (const snapshot of later) {
    let settings = settingsFromRow(snapshot);
    carrying = carrying.filter((section) => sharesSettings(settings, oldSettings, section));
    if (carrying.length === 0) break;
    for (const section of carrying) settings = copySettings(settings, section, newSettings);
    carried.push({ snapshot, sections: carrying, settings });
  }
  return carried;
}
