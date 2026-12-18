import type { DateSpecificPauseWindows, DateSpecificSupplements, EndCondition, SelectedDays } from "../recurring/types";
import type { CustomPauseWindows, CustomSupplementsData, OvertimeConfig, SupplementRule } from "./types";

// The synced rows the engine prices, in the shape the app pulls them. Convex documents fit
// these types as they are. Optional columns may be missing or null.

export type PaySettingsRow = {
  payroll_day?: number | null;
  half_tax_month?: number | null;
  currency?: string | null;
  monthly_goal?: number | null;
  monthly_goals_by_month?: Record<string, number> | null;
};

export type PayJobRow = {
  id: string;
  name: string;
  color?: string | null;
  currency: string;
  is_default: boolean;
  sort_order: number;
  payroll_day?: number | null;
  half_tax_month?: number | null;
  pay_period?: unknown;
  pay_period_history?: unknown;
  payday_history?: unknown;
  archived_at?: string | null;
  deleted_at?: string | null;
};

export type PaySnapshotRow = {
  id: string;
  user_id?: string;
  job_id?: string | null;
  /** Missing for the job's base snapshot. */
  from_date?: string | null;
  hourly_wage: number;
  /** The part of `hourly_wage` over the agreement's table rate. */
  wage_addition?: number | null;
  wage_level?: number | null;
  tariff_type_id?: string | null;
  supplements: { rules: SupplementRule[] };
  overtime?: OvertimeConfig | null;
  tax_enabled?: boolean | null;
  tax_percentage?: number | null;
  break_enabled?: boolean | null;
  break_method?: string | null;
  break_threshold_hours?: number | null;
  break_deduction_minutes?: number | null;
  break_offset_minutes?: number | null;
  deleted_at?: string | null;
};

export type PayShiftRow = {
  id: string;
  user_id?: string;
  job_id?: string | null;
  shift_date: string;
  start_time: string;
  end_time: string;
  custom_pause_windows?: CustomPauseWindows | null;
  custom_supplements?: CustomSupplementsData | null;
  recurring_id?: string | null;
  recurring_anchor_weekday?: number | null;
  deleted_at?: string | null;
};

export type PayRecurringRow = {
  id: string;
  user_id?: string;
  job_id?: string | null;
  /** `time with time zone` as stored, for example "08:00:00+00". */
  start_time: string;
  end_time: string;
  repeat_interval_weeks: number;
  selected_days: SelectedDays;
  end_condition?: EndCondition | null;
  exclusions?: string[] | null;
  date_specific_pause_windows?: DateSpecificPauseWindows | null;
  date_specific_supplements?: DateSpecificSupplements | null;
  deleted_at?: string | null;
};

export type PayrollAdjustmentTaxTreatment = "gross_taxable" | "net_manual" | "excluded_from_tax_estimate";

export type PayAdjustmentRow = {
  id: string;
  /** Missing means the default job. */
  job_id?: string | null;
  /** In the row's currency, any sign. */
  amount: number;
  currency: string;
  category: "retro_pay" | "bonus" | "correction" | "other";
  tax_treatment: PayrollAdjustmentTaxTreatment;
  description?: string;
  payout_date: string;
  deleted_at?: string | null;
};

/** Everything the app loads to price a user's shifts. Deleted rows are skipped. */
export type PayrollInput = {
  settings: PaySettingsRow | null;
  jobs: PayJobRow[];
  snapshots: PaySnapshotRow[];
  shifts: PayShiftRow[];
  recurring: PayRecurringRow[];
};
