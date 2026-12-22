import { applyBreakDeduction } from "./breaks";
import {
  applyCustomPauseWindowClipping,
  normalizeCustomPauseWindows,
} from "./pauseWindows";
import { buildWagePeriods } from "./periods";
import { type Instant, instantDate, type PayCalendar, toInstant } from "./dates";
import { DEFAULT_BREAK_MINUTES, DEFAULT_BREAK_THRESHOLD_HOURS, isValidDailyThreshold, isValidDailyThresholdFrom } from "./limits";
import { isNorwegianPublicHolidayDate } from "./norwegianHolidays";
import type {
  BreakMethod,
  CustomSupplementsData,
  Job,
  OvertimeConfig,
  OvertimeRule,
  ShiftComputed,
  ShiftRow,
  ShiftWithComputations,
  SupplementPart,
  SupplementRule,
  UserSettings,
  WagePeriod,
  WageSnapshot,
} from "./types";

const WEEKDAYS = [7, 1, 2, 3, 4, 5, 6]; // JS getDay(): 0=Sun → 7, then 1..6 Mon..Sat
export const PRESET_WAGE_RATES: Record<string, number> = {
  "-1": 129.91,
  "-2": 132.90,
  "1": 184.54,
  "2": 185.38,
  "3": 187.46,
  "4": 193.05,
  "5": 210.81,
  "6": 256.14,
};

const defaultBreakSettings = {
  break_enabled: true,
  break_method: "proportional" as BreakMethod,
  break_threshold_hours: DEFAULT_BREAK_THRESHOLD_HOURS,
  break_deduction_minutes: DEFAULT_BREAK_MINUTES,
};

/**
 * Resolve the base hourly wage rate for a shift
 * Priority order:
 * 1. New wage snapshot system (if provided)
 * 2. Old per-shift snapshot (for backward compatibility)
 * 3. Fallback to default rate (should never happen if snapshots are properly set up)
 */
function resolveBaseRate(
  s: ShiftRow,
  snapshot: WageSnapshot | null,
): number {
  // Priority 1: Use new snapshot system
  if (snapshot?.hourly_wage && Number.isFinite(snapshot.hourly_wage) && snapshot.hourly_wage > 0) {
    return snapshot.hourly_wage;
  }

  // Priority 2: Backward compatibility - old per-shift snapshot
  if (s.hourly_wage_snapshot && Number.isFinite(s.hourly_wage_snapshot) && s.hourly_wage_snapshot > 0) {
    return s.hourly_wage_snapshot;
  }

  // Priority 3: Fallback (should only happen if snapshot system is not configured)
  // This is a safety net - all users should have at least a baseline snapshot
  return PRESET_WAGE_RATES["1"];
}

/**
 * Resolve supplement rules with custom supplements
 *
 * When custom supplements exist, they completely replace predefined rules.
 * The custom supplements array already contains ALL supplements the user wants
 * (both kept tariff supplements and custom-added ones).
 *
 * @param predefinedRules - Rules from snapshot or preset
 * @param customSupplements - Shift-specific custom supplements
 * @returns Final supplement rules to use
 */
function resolveSupplementRules(
  predefinedRules: SupplementRule[],
  customSupplements: CustomSupplementsData | null | undefined,
): SupplementRule[] {
  if (!customSupplements || !customSupplements.rules) {
    return predefinedRules;
  }

  // Empty rules array means "explicitly no supplements" for this shift
  if (customSupplements.rules.length === 0) {
    return [];
  }

  // Custom supplements completely replace predefined rules
  // Convert custom supplement rules to full SupplementRule format (add days field)
  return customSupplements.rules.map((rule) => ({
    ...rule,
    days: [1, 2, 3, 4, 5, 6, 7], // Shift-specific clock windows also apply after midnight.
  }));
}

// Precision constants for payroll calculations
const CURRENCY_PRECISION = 100; // 2 decimal places (cents)

/**
 * Compute payroll for a single shift
 *
 * @param shift - The shift data
 * @param _settings - User's current settings (deprecated, kept for compatibility)
 * @param presetRules - Preset supplement rules (fallback if no snapshot)
 * @param snapshot - Wage snapshot containing wage, supplement, tax, and break settings
 * @returns Computed payroll data including gross pay, hours, and breakdown
 *
 * NOTE: Break deduction settings are now read from the snapshot, not UserSettings.
 * The settings parameter is kept for backward compatibility but is no longer used.
 */
export function computeShift(
  shift: ShiftRow,
  _settings: UserSettings,
  presetRules: SupplementRule[],
  snapshot: WageSnapshot | null = null,
  _job: Job | null = null,
): ShiftComputed {
  const s = { ...shift };
  const st = s.start_time;
  const et = s.end_time;
  const normalizedPauseWindows = normalizeCustomPauseWindows(
    s.custom_pause_windows,
  );

  const date = new Date(s.shift_date + "T00:00:00Z");
  const weekday = WEEKDAYS[date.getUTCDay()]; // 1-7

  const baseRate = resolveBaseRate(s, snapshot);

  // Supplement rules resolution priority:
  // 1. New snapshot system (if provided) - use rules even if empty (user explicitly has no supplements)
  // 2. Old per-shift snapshot (backward compatibility)
  // 3. Fallback to preset rules (should never happen if snapshots are properly set up)
  const predefinedRules: SupplementRule[] = snapshot?.supplements?.rules
    ? snapshot.supplements.rules
    : s.supplement_rules_snapshot?.rules
    ? s.supplement_rules_snapshot.rules
    : presetRules;

  // Apply custom supplements (merge or replace based on mode)
  const rules = resolveSupplementRules(
    predefinedRules,
    s.custom_supplements,
  );

  let periods: WagePeriod[] = buildWagePeriods(
    st,
    et,
    weekday,
    baseRate,
    rules,
    s.shift_date,
  );

  // duration
  const totalMinutes = periods.reduce(
    (sum, p) => sum + (p.toMin - p.fromMin),
    0,
  );
  const durationHours = totalMinutes / 60;

  // Store original periods before break deduction (for display purposes)
  const originalWagePeriods = periods.map((p) => ({ ...p }));

  // Resolve break settings from snapshot (with defaults for backward compatibility)
  const breakEnabled = snapshot?.break_enabled ??
    defaultBreakSettings.break_enabled;
  const method = snapshot?.break_method ?? defaultBreakSettings.break_method;
  const savedThreshold = snapshot?.break_threshold_hours;
  const threshold = savedThreshold != null && Number.isFinite(savedThreshold) && savedThreshold >= 0
    ? savedThreshold
    : defaultBreakSettings.break_threshold_hours;
  const breakMinutes = breakEnabled
    ? (snapshot?.break_deduction_minutes ??
      defaultBreakSettings.break_deduction_minutes)
    : 0;
  const breakHours = breakMinutes / 60;

  // Apply automatic break deduction
  let breakAudit;
  if (normalizedPauseWindows) {
    const afterPause = applyCustomPauseWindowClipping(
      periods,
      normalizedPauseWindows,
      st,
      et,
    );
    periods = afterPause.periods;
    breakAudit = {
      method: "none" as BreakMethod,
      thresholdHours: 0,
      deductedHours: afterPause.deductedHours,
      source: "custom_pause_windows" as const,
      appliedPauseWindows: afterPause.appliedPauseWindows,
      notes: afterPause.appliedPauseWindows?.length
        ? ["Deducted using custom pause windows"]
        : [],
    };
  } else {
    const afterBreak = applyBreakDeduction(
      periods,
      method,
      threshold,
      breakHours,
      snapshot?.break_offset_minutes,
    );
    periods = afterBreak.periods;
    breakAudit = afterBreak.audit;
  }

  const paidMinutes = periods.reduce(
    (sum, p) => sum + (p.toMin - p.fromMin),
    0,
  );
  const paidHours = paidMinutes / 60;

  // pay
  const { basePay, supplementPay, gross } = payTotals(periods);

  return {
    id: s.id,
    durationHours,
    paidHours,
    basePay,
    supplementPay,
    gross,
    wagePeriods: periods,
    originalWagePeriods,
    breakAudit,
    overtimeApplied: false,
    overtimeMinutes: 0,
  };
}

type WeeklyOvertimeOptions = {
  snapshotForShift: (shift: ShiftWithComputations) => WageSnapshot | null;
  effectiveJobIdForShift: (shift: ShiftWithComputations) => string | null;
  /** Days, weeks and holidays. UTC unless given. */
  calendar?: PayCalendar;
  /** Orders segments that start at the same moment. localeCompare unless given. */
  compareShiftIds?: (a: string, b: string) => number;
};

const UTC_CALENDAR: PayCalendar = {
  dateStart: (dateISO) => {
    const date = parseISODateUTC(dateISO);
    return date === null ? null : toInstant(date);
  },
  dayStart: (instant) => toInstant(startOfUTCDay(instantDate(instant))),
  addDays: (instant, days) => addMinutes(instant, days * 24 * 60),
  isoDate: (instant) => formatISODate(instantDate(instant)),
  weekday: (instant) => WEEKDAYS[instantDate(instant).getUTCDay()],
  isoWeekStart,
};

type OvertimeSegment = {
  shift: ShiftWithComputations;
  period: WagePeriod;
  absoluteStart: Instant;
  absoluteEnd: Instant;
  shiftDayStart: Instant;
  config: OvertimeConfig | null;
};

type OvertimePiece = {
  shiftId: string;
  start: Instant;
  period: WagePeriod;
  overtimeMinutes: number;
};

/**
 * Minutes worked so far in one job's week. `week` leaves out minutes that are overtime only because
 * of the daily threshold, so they never count toward the weekly one too. `days` holds each calendar
 * day's ordinary minutes.
 */
type OvertimeCounters = { week: number; days: Map<string, number> };

export function applyWeeklyOvertime(
  shifts: ShiftWithComputations[],
  options: WeeklyOvertimeOptions,
): ShiftWithComputations[] {
  if (!shifts.length) return shifts;
  const calendar = options.calendar ?? UTC_CALENDAR;
  const compareShiftIds = options.compareShiftIds ?? ((a: string, b: string) => a.localeCompare(b));

  const grouped = new Map<string, OvertimeSegment[]>();
  const fallbackPieces = new Map<string, OvertimePiece[]>();

  for (const shift of shifts) {
    const snapshot = options.snapshotForShift(shift);
    const config = runtimeOvertimeConfig(snapshot?.overtime ?? null);
    const shiftDayStart = calendar.dateStart(shift.shift_date);
    if (shiftDayStart === null) continue;

    for (const period of shift.computed.wagePeriods) {
      const absoluteStart = addMinutes(shiftDayStart, period.fromMin);
      const absoluteEnd = addMinutes(shiftDayStart, period.toMin);
      if (absoluteEnd <= absoluteStart) continue;

      for (
        const [partStart, partEnd] of splitByISOWeek(absoluteStart, absoluteEnd, calendar)
      ) {
        const partPeriod = makePeriod(
          minutesBetween(shiftDayStart, partStart),
          minutesBetween(shiftDayStart, partEnd),
          period.baseRate,
          period.supplementRate,
          undefined,
          period.supplements,
        );
        const groupKey = [
          options.effectiveJobIdForShift(shift) ?? "__nil__",
          calendar.isoDate(calendar.isoWeekStart(partStart)),
        ].join("|");
        const segment: OvertimeSegment = {
          shift,
          period: partPeriod,
          absoluteStart: partStart,
          absoluteEnd: partEnd,
          shiftDayStart,
          config,
        };
        grouped.set(groupKey, [...(grouped.get(groupKey) ?? []), segment]);
        pushPiece(fallbackPieces, {
          shiftId: shift.id,
          start: partStart,
          period: partPeriod,
          overtimeMinutes: 0,
        });
      }
    }
  }

  const pieces = new Map<string, OvertimePiece[]>();

  for (const segments of grouped.values()) {
    const counters: OvertimeCounters = { week: 0, days: new Map() };
    const sorted = [...segments].sort((a, b) => {
      const dateDiff = a.absoluteStart - b.absoluteStart;
      if (dateDiff !== 0) return dateDiff;
      return compareShiftIds(a.shift.id, b.shift.id);
    });

    for (const segment of sorted) {
      for (const piece of applyOvertimeToSegment(segment, counters, calendar)) {
        pushPiece(pieces, piece);
      }
    }
  }

  return shifts.map((shift) => {
    const shiftPieces = pieces.get(shift.id) ?? fallbackPieces.get(shift.id) ??
      [];
    if (!shiftPieces.length) return shift;

    const sortedPieces = [...shiftPieces].sort((a, b) => {
      const dateDiff = a.start - b.start;
      if (dateDiff !== 0) return dateDiff;
      return a.period.fromMin - b.period.fromMin;
    });
    const periods = mergeAdjacentPeriods(
      sortedPieces.map((piece) => piece.period),
    );
    const overtimeMinutes = sortedPieces.reduce(
      (sum, piece) => sum + piece.overtimeMinutes,
      0,
    );

    return {
      ...shift,
      computed: recomputeWithPeriods(shift.computed, periods, overtimeMinutes),
    };
  });
}

/**
 * A count this close to a limit has reached it. Fractional break ends leave float residue, and a
 * step that small can't move an instant, so the limit would never start.
 */
const LIMIT_TOLERANCE_MINUTES = 1e-6;

function applyOvertimeToSegment(
  segment: OvertimeSegment,
  counters: OvertimeCounters,
  calendar: PayCalendar,
): OvertimePiece[] {
  if (!segment.config) {
    countOrdinaryMinutes(segment, counters, calendar);
    return [{
      shiftId: segment.shift.id,
      start: segment.absoluteStart,
      period: segment.period,
      overtimeMinutes: 0,
    }];
  }

  const weeklyMinutes = segment.config.weeklyThresholdHours * 60;
  const dailyMinutes = segment.config.dailyThresholdHours == null
    ? Infinity
    : segment.config.dailyThresholdHours * 60;
  const dailyFrom = segment.config.dailyThresholdFrom;
  const pieces: OvertimePiece[] = [];
  const retainedPeriods = buildWagePeriods(
    segment.shift.start_time, segment.shift.end_time, calendar.weekday(segment.shiftDayStart),
    segment.config.baseRate ?? segment.period.baseRate,
    segment.shift.custom_supplements?.rules.length === 0 ? [] : segment.config.retainedSupplements ?? [],
    segment.shift.shift_date,
  );
  let cursor = segment.absoluteStart;

  while (cursor < segment.absoluteEnd) {
    const day = calendar.isoDate(cursor);
    const dayMinutes = counters.days.get(day) ?? 0;
    // Days before the daily threshold's first day count weekly overtime only.
    const dayLimit = dailyFrom != null && day < dailyFrom ? Infinity : dailyMinutes;
    const weeklyOvertime = counters.week >= weeklyMinutes - LIMIT_TOLERANCE_MINUTES;
    const isOvertime = weeklyOvertime || dayMinutes >= dayLimit - LIMIT_TOLERANCE_MINUTES;
    let next = nextOvertimeBoundary(
      cursor,
      segment.absoluteEnd,
      segment.config,
      isOvertime ? 0 : Math.min(weeklyMinutes - counters.week, dayLimit - dayMinutes),
      calendar,
    );
    for (const period of retainedPeriods) {
      for (const minute of [period.fromMin, period.toMin]) {
        const boundary = addMinutes(segment.shiftDayStart, minute);
        if (boundary > cursor && boundary < next) next = boundary;
      }
    }
    const durationMinutes = minutesBetween(cursor, next);
    if (durationMinutes <= 0) break;

    const percent = isOvertime ? overtimePercent(segment.config, cursor, calendar) : null;
    const minute = minutesBetween(segment.shiftDayStart, cursor);
    const retainedPeriod = segment.config.retainedSupplements != null
      ? retainedPeriods.find((period) => period.fromMin <= minute && minute < period.toMin)
      : segment.config.retainSupplements ? segment.period : undefined;
    const retained = retainedPeriod?.supplementRate ?? 0;
    const baseRate = percent == null ? segment.period.baseRate : segment.config.baseRate ?? segment.period.baseRate;
    const premium = percent == null ? 0 : baseRate * (segment.config.premiumBaseMultiplier ?? 1) * percent / 100;
    const supplementRate = percent == null ? segment.period.supplementRate : premium + retained;
    const supplements = percent == null
      ? segment.period.supplements
      : overtimeParts(premium, retainedPeriod);

    pieces.push({
      shiftId: segment.shift.id,
      start: cursor,
      period: makePeriod(
        minutesBetween(segment.shiftDayStart, cursor),
        minutesBetween(segment.shiftDayStart, next),
        baseRate,
        supplementRate,
        percent != null,
        supplements,
      ),
      overtimeMinutes: percent == null ? 0 : durationMinutes,
    });

    if (!isOvertime) counters.days.set(day, dayMinutes + durationMinutes);
    if (!isOvertime || weeklyOvertime) counters.week += durationMinutes;
    cursor = next;
  }

  return pieces;
}

/** Counts a segment without overtime settings as ordinary work, day by day. */
function countOrdinaryMinutes(segment: OvertimeSegment, counters: OvertimeCounters, calendar: PayCalendar): void {
  for (let cursor = segment.absoluteStart; cursor < segment.absoluteEnd;) {
    const next = Math.min(segment.absoluteEnd, calendar.addDays(calendar.dayStart(cursor), 1));
    const minutes = minutesBetween(cursor, next);
    if (minutes <= 0) break;
    const day = calendar.isoDate(cursor);
    counters.week += minutes;
    counters.days.set(day, (counters.days.get(day) ?? 0) + minutes);
    cursor = next;
  }
}

/** `minutesToThreshold` is how much more ordinary work reaches the weekly or daily threshold, 0 when past it. */
function nextOvertimeBoundary(
  date: Instant,
  segmentEnd: Instant,
  config: OvertimeConfig,
  minutesToThreshold: number,
  calendar: PayCalendar,
): Instant {
  let boundary = segmentEnd;
  const dayStart = calendar.dayStart(date);
  const nextDay = calendar.addDays(dayStart, 1);
  if (nextDay > date) boundary = Math.min(boundary, nextDay);

  if (minutesToThreshold > 0) {
    const thresholdDate = addMinutes(date, minutesToThreshold);
    if (thresholdDate > date) boundary = Math.min(boundary, thresholdDate);
  }

  const minuteOfDay = minutesBetween(dayStart, date);
  for (const rule of config.rules) {
    if (!overtimeRuleCanMatch(rule, date, calendar)) continue;
    const from = timeToMinutes(rule.from);
    const to = timeToMinutes(rule.to);
    if (from == null || to == null) continue;
    for (const value of [from, to]) {
      if (value <= minuteOfDay) continue;
      const candidate = addMinutes(dayStart, value);
      if (candidate > date) boundary = Math.min(boundary, candidate);
    }
  }

  return boundary;
}

function recomputeWithPeriods(
  computed: ShiftComputed,
  periods: WagePeriod[],
  overtimeMinutes: number,
): ShiftComputed {
  return {
    ...computed,
    ...payTotals(periods),
    wagePeriods: periods,
    overtimeApplied: overtimeMinutes > 0,
    overtimeMinutes: Math.round(overtimeMinutes * 100) / 100,
  };
}

/**
 * A sum on exactly half a cent rounds up. Overtime takes the periods through absolute seconds and
 * back, which leaves about 1e-9 minutes on each edge, so such a sum can land just below the half.
 */
const HALF_CENT_TOLERANCE = 1e-5;

// Round once per pay component, never round hours or intermediate period amounts.
export function payTotals(periods: WagePeriod[]) {
  let basePay = 0;
  let supplementPay = 0;
  for (const period of periods) {
    const hours = Math.max(0, period.toMin - period.fromMin) / 60;
    basePay += hours * period.baseRate;
    supplementPay += hours * period.supplementRate;
  }
  const roundPay = (amount: number) => {
    const cents = amount * CURRENCY_PRECISION;
    return Math.round(cents + HALF_CENT_TOLERANCE) / CURRENCY_PRECISION;
  };
  basePay = roundPay(basePay);
  supplementPay = roundPay(supplementPay);
  return {
    basePay,
    supplementPay,
    gross: Math.round((basePay + supplementPay) * CURRENCY_PRECISION) / CURRENCY_PRECISION,
  };
}

function runtimeOvertimeConfig(
  config: OvertimeConfig | null,
): OvertimeConfig | null {
  if (!config?.enabled) return null;
  if (
    !Number.isFinite(config.weeklyThresholdHours) ||
    config.weeklyThresholdHours <= 0
  ) {
    return null;
  }
  if (config.dailyThresholdHours != null && !isValidDailyThreshold(config.dailyThresholdHours)) return null;
  if (config.dailyThresholdFrom != null && !isValidDailyThresholdFrom(config.dailyThresholdFrom)) return null;
  if (config.baseRate != null && (!Number.isFinite(config.baseRate) || config.baseRate <= 0)) return null;
  if (config.premiumBaseMultiplier != null &&
    (!Number.isFinite(config.premiumBaseMultiplier) || config.premiumBaseMultiplier <= 0)) return null;
  if (!config.rules.length || !config.rules.every(isValidOvertimeRule)) {
    return null;
  }
  if (!rulesCoverFullDay(config.rules, false)) return null;
  if (!rulesCoverFullDay(config.rules, true)) return null;
  return config;
}

function isValidOvertimeRule(rule: OvertimeRule): boolean {
  const from = timeToMinutes(rule.from);
  const to = timeToMinutes(rule.to);
  return rule.days.length > 0 &&
    rule.days.every((day) => Number.isInteger(day) && day >= 1 && day <= 7) &&
    Number.isFinite(rule.percent) &&
    rule.percent > 0 &&
    from != null &&
    to != null &&
    from < to &&
    to <= 24 * 60;
}

function rulesCoverFullDay(rules: OvertimeRule[], holiday: boolean): boolean {
  for (let day = 1; day <= 7; day++) {
    const intervals = rules
      .filter((rule) =>
        rule.dates == null && rule.days.includes(day) &&
        (holiday ? rule.appliesOnHolidays : !isHolidayOnlyRule(rule))
      )
      .map((rule) =>
        [timeToMinutes(rule.from), timeToMinutes(rule.to)] as const
      )
      .filter((interval): interval is readonly [number, number] =>
        interval[0] != null && interval[1] != null
      );
    if (!intervalsCoverFullDay(intervals)) return false;
  }
  return true;
}

function intervalsCoverFullDay(
  intervals: readonly (readonly [number, number])[],
): boolean {
  let coveredUntil = 0;
  for (const [from, to] of [...intervals].sort((a, b) => a[0] - b[0])) {
    if (from > coveredUntil) return false;
    coveredUntil = Math.max(coveredUntil, to);
    if (coveredUntil >= 24 * 60) return true;
  }
  return false;
}

function overtimePercent(config: OvertimeConfig, date: Instant, calendar: PayCalendar): number | null {
  const minute = minutesBetween(calendar.dayStart(date), date);
  const matches = config.rules
    .filter((rule) => overtimeRuleCanMatch(rule, date, calendar))
    .filter((rule) => {
      const from = timeToMinutes(rule.from);
      const to = timeToMinutes(rule.to);
      return from != null && to != null && minute >= from && minute < to;
    })
    .map((rule) => rule.percent);
  return matches.length ? Math.max(...matches) : null;
}

function overtimeRuleCanMatch(rule: OvertimeRule, date: Instant, calendar: PayCalendar): boolean {
  if (!rule.days.includes(calendar.weekday(date))) return false;
  const iso = calendar.isoDate(date);
  if (rule.excludedDates?.includes(iso)) return false;
  if (rule.dates != null) return rule.dates.includes(iso);
  if (isNorwegianPublicHolidayDate(iso)) return rule.appliesOnHolidays;
  return !isHolidayOnlyRule(rule);
}

function isHolidayOnlyRule(rule: OvertimeRule): boolean {
  return rule.appliesOnHolidays && rule.days.length === 7 &&
    new Set(rule.days).size === 7;
}

function timeToMinutes(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return null;
  if (minutes < 0 || minutes >= 60 || hours < 0 || hours > 24) return null;
  if (hours === 24 && minutes !== 0) return null;
  return hours * 60 + minutes;
}

function splitByISOWeek(start: Instant, end: Instant, calendar: PayCalendar): Array<[Instant, Instant]> {
  const result: Array<[Instant, Instant]> = [];
  let cursor = start;
  while (cursor < end) {
    const weekEnd = calendar.addDays(calendar.isoWeekStart(cursor), 7);
    const partEnd = Math.min(end, weekEnd);
    result.push([cursor, partEnd]);
    cursor = partEnd;
  }
  return result;
}

function isoWeekStart(instant: Instant): Instant {
  const start = startOfUTCDay(instantDate(instant));
  const mondayOffset = (start.getUTCDay() + 6) % 7;
  return addMinutes(toInstant(start), -mondayOffset * 24 * 60);
}

function parseISODateUTC(value: string): Date | null {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function startOfUTCDay(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

function formatISODate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addMinutes(instant: Instant, minutes: number): Instant {
  return instant + minutes * 60;
}

function minutesBetween(start: Instant, end: Instant): number {
  return (end - start) / 60;
}

function makePeriod(
  fromMin: number,
  toMin: number,
  baseRate: number,
  supplementRate: number,
  isOvertime?: boolean,
  supplements?: SupplementPart[],
): WagePeriod {
  return {
    fromMin,
    toMin,
    baseRate,
    supplementRate,
    totalRate: baseRate + supplementRate,
    ...(isOvertime == null ? {} : { isOvertime }),
    ...(supplements == null ? {} : { supplements }),
  };
}

/**
 * An overtime period's parts: the premium, then the supplements kept on top of it. Older shared
 * periods without parts keep their kept supplements as one part.
 */
function overtimeParts(premium: number, retained: WagePeriod | undefined): SupplementPart[] {
  const kept = retained == null || !(retained.supplementRate > 0)
    ? []
    : retained.supplements ?? [{ group: "", rate: retained.supplementRate }];
  return [...(premium > 0 ? [{ group: "", rate: premium, overtime: true as const }] : []), ...kept];
}

export function sameSupplementParts(a: SupplementPart[] | undefined, b: SupplementPart[] | undefined): boolean {
  if (a === b) return true;
  if (a == null || b == null || a.length !== b.length) return false;
  return a.every((part, index) =>
    part.group === b[index].group && part.rate === b[index].rate && part.overtime === b[index].overtime
  );
}

function mergeAdjacentPeriods(periods: WagePeriod[]): WagePeriod[] {
  const merged: WagePeriod[] = [];
  for (const period of periods) {
    if (period.toMin <= period.fromMin) continue;
    const last = merged.at(-1);
    if (
      last &&
      Math.abs(last.toMin - period.fromMin) < 0.0001 &&
      last.baseRate === period.baseRate &&
      last.supplementRate === period.supplementRate &&
      last.isOvertime === period.isOvertime &&
      sameSupplementParts(last.supplements, period.supplements)
    ) {
      merged[merged.length - 1] = makePeriod(
        last.fromMin,
        period.toMin,
        last.baseRate,
        last.supplementRate,
        last.isOvertime,
        last.supplements,
      );
    } else {
      merged.push(period);
    }
  }
  return merged;
}

function pushPiece(
  map: Map<string, OvertimePiece[]>,
  piece: OvertimePiece,
): void {
  map.set(piece.shiftId, [...(map.get(piece.shiftId) ?? []), piece]);
}
