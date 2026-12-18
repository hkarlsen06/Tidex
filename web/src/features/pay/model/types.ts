import type { BreakMethod, OvertimeConfig, SupplementRule } from "@payroll";

export type { BreakMethod, OvertimeConfig, OvertimeRule, SupplementRule } from "@payroll";

/** One snapshot's settings, as the editor writes them (WageSnapshotEditorInput.swift). Dates are yyyy-MM-dd. */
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

/** A custom supplement row in the editor (OnboardingSupplementRule.swift). */
export type SupplementRuleDraft = {
  id: string;
  /** 1 (Monday) to 7 (Sunday). */
  days: number[];
  fromTime: string;
  toTime: string;
  type: "fixed" | "percent";
  value: number;
  /** The saved rule this row came from; carries stackingGroup and agreement-only fields. */
  sourceRule?: SupplementRule;
};

/** An overtime rule in the editor (OvertimeRuleDraft in OvertimeRates.swift). */
export type OvertimeRuleDraft = {
  id: string;
  days: number[];
  appliesOnHolidays: boolean;
  from: string;
  to: string;
  percent: number;
  dates?: string[];
  excludedDates?: string[];
};

/** The overtime part of the editor draft. */
export type OvertimeDraft = {
  enabled: boolean;
  thresholdHours: number;
  /** Absent when only the weekly limit applies. */
  dailyThresholdHours?: number;
  /**
   * The agreement's first day for its daily limit, saved only while the limit keeps the agreement's
   * hours. A limit of other hours is the user's own and counts on every day.
   */
  dailyThresholdStart?: { hours: number; from: string };
  rules: OvertimeRuleDraft[];
  retainSupplements: boolean;
  premiumBaseMultiplier?: number;
  baseRate?: number;
  retainedSupplements?: SupplementRule[];
};

/** A tariff catalogue category (TariffCategory in Models/TariffVersion.swift). */
export type TariffCategory = { level: number; label_en: string; label_nb: string };

/** A row of `tariffs:types` (TariffType). */
export type TariffType = {
  id: string;
  display_name: string;
  description?: string | null;
  country: string;
  is_default: boolean;
  display_name_en?: string | null;
  display_name_nb?: string | null;
  presentation?: unknown;
};

/** A row of `tariffs:versions` (TariffVersion). */
export type TariffVersion = {
  id: string;
  tariff_type_id: string;
  effective_date: string;
  name?: string | null;
  rates: Record<string, number>;
  supplements: { rules: SupplementRule[] };
  overtime?: OvertimeConfig | null;
  categories?: TariffCategory[] | null;
  source_url?: string | null;
  verified_on?: string | null;
  coverage_note?: string | null;
  coverage_note_en?: string | null;
  coverage_note_nb?: string | null;
  valid_through?: string | null;
  legal_effective_date?: string | null;
};
