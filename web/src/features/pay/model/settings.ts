// Port of Features/Settings/Pay/WageSnapshotEditorInput.swift: one snapshot's settings, compared
// and copied per section, so a dated change only touches the parts the user edited. The comparing and
// copying is in @payroll, which the MCP server's set_pay shares.
import { DISABLED_OVERTIME, PRESET_SUPPLEMENT_RULES } from "@payroll";
import type { NewRow, RowChanges, ClearableColumn } from "@/data/writes";
import type { SnapshotSettings } from "./types";

export { copySettings, hasSameSettings, rowBreakMethod, sameValue, sectionsDiffering, settingsFromRow, snapshotOn } from "@payroll";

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
