export type HHMM = `${number}:${number}`;

export type ShiftRow = {
  id: string;
  user_id: string;
  job_id?: string | null;
  shift_date: string; // ISO date
  start_time: string; // "HH:mm"
  end_time: string; // "HH:mm"
  hourly_wage_snapshot?: number | null; // Snapshot of hourly wage at creation time
  supplement_rules_snapshot?: { rules: SupplementRule[] } | null; // Snapshot of supplement rules at creation time
  custom_pause_windows?: CustomPauseWindows | null; // Shift-specific pause overrides
  custom_supplements?: CustomSupplementsData | null; // Shift-specific supplement overrides
  recurring_id?: string; // Links to recurring_shifts if this is a virtual shift
  recurring_anchor_weekday?: number; // Which weekday anchor (0-6) generated this virtual shift
};

export type PauseWindow = {
  start: HHMM;
  end: HHMM;
};

export type CustomPauseWindows = {
  windows: PauseWindow[];
};

/**
 * A single supplement rule with origin tracking
 */
export type CustomSupplementRuleSaved = Omit<SupplementRule, "days"> & {
  isCustom?: boolean; // true = user-added, false/undefined = from tariff
};

/**
 * Custom supplement data for a shift
 * When present, these rules REPLACE all tariff supplements for the shift.
 * The rules array contains ALL supplements the user wants for this shift.
 */
export type CustomSupplementsData = {
  rules: CustomSupplementRuleSaved[];
};

export type UserSettings = {
  // NOTE: Wage-related fields (use_preset, custom_wage, current_wage_level, custom_supplements)
  // have been removed. Wage data is now stored in the wage_snapshots table.
  // See migration: 20251101130000_remove_wage_from_user_settings.sql

  // NOTE: Tax and break deduction settings have been moved to wage_snapshots.
  // See migration: 20251215000000_move_tax_break_to_snapshots.sql

  // Display preferences
  theme?: string | null;
  default_shifts_view?: string | null;
  show_dashboard_clock_buttons?: boolean | null;
  ai_data_sharing_enabled?: boolean | null;

  // App preferences
  default_startup_tab?: string | null;

  // Global calendar preferences (not per-snapshot)
  half_tax_month?: number | null; // Month number (11=November, 12=December) for half tax deduction
  payroll_day?: number | null;
  monthly_goal?: number | null;
  monthly_goals_by_month?: Record<string, number> | null; // YYYY-MM -> goal override
  currency?: string | null;
  profile_picture_url?: string | null;
};

export type Job = {
  id: string;
  user_id: string;
  name: string;
  color?: string | null;
  is_default: boolean;
  sort_order: number;
  payroll_day?: number | null;
  half_tax_month?: number | null;
  monthly_goal?: number | null;
  archived_at?: string | null;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
};

/** Custom rules that add on top of other supplements each get this prefix plus a unique id, so they never compete. */
export const ADD_ON_STACKING_GROUP_PREFIX = "add-on:";

export type SupplementRule = {
  days: number[]; // 1-7 Mon..Sun
  from: HHMM; // inclusive
  to: HHMM; // inclusive
  rate?: number; // Fixed NOK per hour supplement (e.g., 22, 45, 110)
  percent?: number; // Percentage supplement (e.g., 50 for 50% supplement)
  stackingGroup?: string; // Maximum within a group, sum across groups. Missing retains legacy maximum.
  dates?: string[]; // Restrict rule start days to these ISO dates.
  excludedDates?: string[];
  shiftStartDates?: string[];
  excludedShiftStartDates?: string[];
  shiftStartBefore?: HHMM;
  minimumRate?: number; // Floor for a percentage supplement.
  percentageBaseRate?: number; // Fixed tariff basis instead of the personal hourly wage.
  /**
   * "local" marks a rule the user added on top of a collective agreement, such as an
   * employer's own night supplement. Pay ignores it. Tariff updates replace the agreement's
   * rules and keep these. Missing means the agreement's rule on a tariff snapshot, and the
   * user's own rule on custom pay.
   */
  origin?: "local";
};

export type BreakMethod =
  | "proportional"
  | "base_only"
  | "end_of_shift"
  | "fixed_offset"
  | "none";

/**
 * One supplement's share of a period's `supplementRate`: the winning rate of one stacking group
 * ("" for rules without a group), or the overtime premium. Display only; pay reads the total.
 */
export type SupplementPart = { group: string; rate: number; overtime?: true };

export type WagePeriod = {
  fromMin: number;
  toMin: number; // exclusive
  baseRate: number;
  supplementRate: number; // supplement per hour
  totalRate: number; // base + supplement
  isOvertime?: boolean;
  /** The parts of `supplementRate`, sorted by group with the overtime premium first. Missing on older shared data. */
  supplements?: SupplementPart[];
};

export type BreakAudit = {
  method: BreakMethod;
  thresholdHours: number;
  deductedHours: number;
  source: "none" | "automatic_break" | "custom_pause_windows";
  appliedPauseWindows?: PauseWindow[];
  notes?: string[];
};

export type ShiftComputed = {
  id: string;
  durationHours: number; // raw
  paidHours: number; // after break
  basePay: number; // NOK
  supplementPay: number; // NOK
  gross: number; // NOK
  wagePeriods: WagePeriod[]; // after break deduction
  originalWagePeriods: WagePeriod[]; // before break deduction (for display)
  breakAudit: BreakAudit;
  overtimeApplied: boolean;
  overtimeMinutes: number;
};

export type ShiftWithComputations = ShiftRow & {
  computed: ShiftComputed;
  /**
   * Tax settings from the snapshot that applies to this shift
   * Used for calculating after-tax earnings display
   */
  tax_enabled?: boolean;
  tax_percentage?: number;
};

/**
 * WageSnapshot from the wage_snapshots table
 * Represents a point-in-time capture of wage, supplement, tax, and break settings
 *
 * Note: from_date can be NULL for the baseline snapshot, which serves as
 * the fallback for all shifts that don't match any dated snapshot
 */
export type WageSnapshot = {
  id: string;
  user_id: string;
  job_id?: string | null;
  from_date: string | null; // ISO date (YYYY-MM-DD) or NULL for baseline
  hourly_wage: number;
  /** The part of `hourly_wage` over the agreement's table rate. Pay ignores it; display shows it as a supplement. */
  wage_addition?: number | null;
  wage_level: number | null; // NULL = custom wage, NUMBER (1-9) = tariff level
  tariff_type_id: string | null; // e.g., "hk_retail", NULL for custom wage
  supplements: { rules: SupplementRule[] };
  overtime?: OvertimeConfig | null;
  created_at?: string;

  // Tax settings (per-snapshot)
  tax_enabled: boolean;
  tax_percentage: number;

  // Break deduction settings (per-snapshot)
  break_enabled: boolean;
  break_method: BreakMethod;
  break_threshold_hours: number;
  break_deduction_minutes: number;
  /** Minutes after the shift starts when a `fixed_offset` break begins. */
  break_offset_minutes?: number | null;
};

export type OvertimeConfig = {
  enabled: boolean;
  weeklyThresholdHours: number;
  /**
   * Hours of work in one calendar day, per job, after which the rest of that day is overtime.
   * Absent means only the weekly threshold applies.
   */
  dailyThresholdHours?: number;
  /**
   * The first day (YYYY-MM-DD) the daily threshold counts. Earlier days count weekly overtime only.
   * Absent means every day. An agreement sets it where its daily rule is confirmed only from a date.
   */
  dailyThresholdFrom?: string;
  /**
   * On an agreement entry, true when these settings are the agreement's own and false when the
   * user changed them. The server keeps agreement settings current and leaves the user's alone.
   * Missing on rows older builds saved, where the server compares against the agreement's
   * known definitions instead. Pay ignores it.
   */
  followsAgreement?: boolean;
  retainSupplements?: boolean;
  premiumBaseMultiplier?: number;
  baseRate?: number;
  retainedSupplements?: SupplementRule[];
  rules: OvertimeRule[];
};

export type OvertimeRule = {
  days: number[];
  appliesOnHolidays: boolean;
  from: HHMM;
  to: HHMM;
  percent: number;
  dates?: string[];
  excludedDates?: string[];
};
