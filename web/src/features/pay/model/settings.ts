// Port of Features/Settings/Pay/WageSnapshotEditorInput.swift: one snapshot's settings, compared
// and copied per section, so a dated change only touches the parts the user edited.
import { PRESET_SUPPLEMENT_RULES, snapshotForDate } from "@payroll";
import type { WageSnapshotRow } from "@/data/reads";
import type { NewRow, RowChanges, ClearableColumn } from "@/data/writes";
import { DISABLED_OVERTIME, normalizeOvertime } from "./overtime";
import { agreementRules, localRules } from "./supplementOrigin";
import { SNAPSHOT_SECTIONS, type BreakMethod, type SnapshotSection, type SnapshotSettings } from "./types";

const BREAK_METHODS = new Set<BreakMethod>(["proportional", "base_only", "end_of_shift", "fixed_offset", "none"]);

/** The snapshot's break method, proportional when missing or unknown (BreakMethod decoding). */
export function rowBreakMethod(row: Pick<WageSnapshotRow, "break_method">): BreakMethod {
  const method = row.break_method as BreakMethod | null | undefined;
  return method != null && BREAK_METHODS.has(method) ? method : "proportional";
}

/** `WageSnapshotEditorInput(from:)`. */
export function settingsFromRow(row: WageSnapshotRow): SnapshotSettings {
  const breakMethod = rowBreakMethod(row);
  return {
    fromDate: row.from_date ?? null,
    hourlyWage: row.hourly_wage,
    wageLevel: row.wage_level ?? null,
    wageAddition: row.wage_level != null && row.tariff_type_id != null ? (row.wage_addition ?? null) : null,
    supplements: { rules: row.supplements?.rules ?? [] },
    overtime: normalizeOvertime(row.overtime),
    taxEnabled: row.tax_enabled ?? false,
    taxPercentage: row.tax_percentage ?? 0,
    breakEnabled: (row.break_enabled ?? true) && breakMethod !== "none",
    breakMethod,
    breakThresholdHours: row.break_threshold_hours ?? 5.5,
    breakDeductionMinutes: row.break_deduction_minutes ?? 30,
    breakOffsetMinutes: breakMethod === "fixed_offset" ? (row.break_offset_minutes ?? null) : null,
    tariffTypeId: row.tariff_type_id ?? null,
  };
}

/** `WageSnapshotEditorInput(prefillFrom: nil)`: what a brand-new snapshot starts with. */
export function defaultSettings(fromDate: string | null): SnapshotSettings {
  return {
    fromDate,
    hourlyWage: 184.54,
    wageLevel: 1,
    wageAddition: null,
    supplements: { rules: PRESET_SUPPLEMENT_RULES },
    overtime: DISABLED_OVERTIME,
    taxEnabled: false,
    taxPercentage: 0,
    breakEnabled: true,
    breakMethod: "proportional",
    breakThresholdHours: 5.5,
    breakDeductionMinutes: 30,
    breakOffsetMinutes: null,
    tariffTypeId: null,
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

/** The snapshot row a write sends, without id and job. Nil columns are left out (insert) or cleared (update). */
export function snapshotColumns(settings: SnapshotSettings) {
  return {
    from_date: settings.fromDate ?? undefined,
    hourly_wage: settings.hourlyWage,
    wage_level: settings.wageLevel ?? undefined,
    tariff_type_id: settings.tariffTypeId ?? undefined,
    // Sent, or cleared, with every write: the server drops a saved addition when a write changes the
    // wage without it, as older builds do.
    wage_addition: settings.wageLevel != null && settings.tariffTypeId != null ? (settings.wageAddition ?? undefined) : undefined,
    supplements: settings.supplements,
    overtime: settings.overtime,
    tax_enabled: settings.taxEnabled,
    tax_percentage: settings.taxPercentage,
    break_enabled: settings.breakEnabled,
    break_method: settings.breakMethod,
    break_threshold_hours: settings.breakThresholdHours,
    break_deduction_minutes: Math.round(settings.breakDeductionMinutes),
    break_offset_minutes: settings.breakMethod === "fixed_offset" ? (settings.breakOffsetMinutes ?? undefined) : undefined,
  };
}

export function snapshotInsertRow(jobId: string, settings: SnapshotSettings): NewRow<"wage_snapshots"> {
  return { job_id: jobId, ...snapshotColumns(settings) } as NewRow<"wage_snapshots">;
}

export function snapshotUpdate(settings: SnapshotSettings): {
  set: RowChanges<"wage_snapshots">;
  clear: ClearableColumn<"wage_snapshots">[];
} {
  const columns = snapshotColumns(settings);
  const clear = (["from_date", "wage_level", "tariff_type_id", "wage_addition", "break_offset_minutes"] as const).filter((k) => columns[k] === undefined);
  return { set: columns as RowChanges<"wage_snapshots">, clear: clear as ClearableColumn<"wage_snapshots">[] };
}
