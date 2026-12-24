// Port of Features/Settings/Pay/Models/WageEditorDraft.swift.
import type { OvertimeConfig, OvertimeDraft, SnapshotSection, SnapshotSettings, SupplementRule, SupplementRuleDraft, TariffVersion } from "./types";
import { PRESET_OVERTIME_CONFIG, roundToCents, WAGE_ADDITION_LIMIT, wageWithAddition } from "@payroll";
import type { WageSnapshotRow } from "@/data/reads";
import { currentLanguage } from "@/i18n";
import { defaultHourlyWage } from "@/ui/currency";
import {
  DEFAULT_WEEKLY_THRESHOLD_HOURS,
  DISABLED_OVERTIME,
  isOvertimeValidForEditing,
  normalizeOvertime,
  ONE_RATE_RULES,
  overtimeConfigFromDraft,
  overtimeDraftFromConfig,
  overtimeRuleDraftFromRule,
} from "./overtime";
import { copySettings, hasSameSettings, sameValue, settingsFromRow } from "./settings";
import { agreementRules, isLocalRule } from "./supplementOrigin";
import { isLocalDraft, supplementDraftFromRule, supplementDraftToRule, withUserCombinations } from "./supplements";
import { SNAPSHOT_SECTIONS } from "./types";

/** The wage editor's working state. Update it only through the functions in this file or plain spreads. */
export type WageDraft = {
  canUseTariff: boolean;
  /** The snapshot the draft started from (WageSnapshotRow), null for a new job. */
  source: WageSnapshotRow | null;
  usePreset: boolean;
  wageLevel: number;
  customWage: number;
  /**
   * On an agreement, the user's own wage above (or below, when negative) the level's table rate,
   * such as a trade certificate supplement. 0 at the table rate. A level change keeps it.
   */
  wageAddition: number;
  usesSavedTariffRates: boolean;
  savedTariffSupplements: { rules: SupplementRule[] };
  tariffTypeId: string | null;
  tariffVersion: TariffVersion | null;
  isLoadingTariff: boolean;
  /** Every row of the entry's rules. On an agreement only the rows tagged `origin: "local"` are saved; the agreement's own rules come from the tariff. */
  supplements: SupplementRuleDraft[];
  overtime: OvertimeDraft;
  breakEnabled: boolean;
  breakMethod: SnapshotSettings["breakMethod"];
  breakThresholdHours: number;
  breakDeductionMinutes: number;
  /** Minutes after the shift starts when the break begins, for the fixed_offset method. */
  breakOffsetMinutes: number | null;
  taxEnabled: boolean;
  taxPercentage: number;
  /** Sections an earlier rebase kept as the person's own, also where one now matches `source`. */
  keptSections: ReadonlySet<SnapshotSection>;
  /** What `load` set, so untouched supplements and overtime save exactly as stored. */
  untouched: {
    supplements: { rows: SupplementRuleDraft[]; saved: { rules: SupplementRule[] } } | null;
    /** The local rows an agreement entry opened with. */
    local: { rows: SupplementRuleDraft[]; saved: SupplementRule[] } | null;
    overtime: { edited: OvertimeDraft; saved: SnapshotSettings["overtime"] } | null;
  };
};


type SnapshotRow = NonNullable<WageDraft["source"]>;

const rateFor = (version: TariffVersion | null, level: number): number | undefined => version?.rates[String(level)];

/** The region the browser's language tag names, as `Locale.current.region`. "en" names none. */
function browserRegion(): string | null {
  try {
    return new Intl.Locale(navigator.language).region ?? null;
  } catch {
    return null;
  }
}

/**
 * Agreements are Norwegian. A job already on one keeps the option (WageEditorDraft.offersAgreements,
 * with `Locale.isNorwegianUser`: a Norwegian region or app language).
 */
export function offersAgreements(
  currency: string,
  existingWageLevel: number | null | undefined,
  language = currentLanguage(),
  region = browserRegion(),
): boolean {
  const norwegian = region === "NO" || ["nb", "nn", "no"].includes(language.toLowerCase().split("-")[0]!);
  return currency === "kr" && (existingWageLevel != null || norwegian);
}

function load(draft: WageDraft, input: SnapshotSettings): WageDraft {
  // Only the agreement's rules take the user's combinations: a local rule has none to resolve.
  const supplements = [...withUserCombinations(agreementRules(input.supplements.rules)), ...input.supplements.rules.filter(isLocalRule)].map(
    supplementDraftFromRule,
  );
  const localRows = supplements.filter(isLocalDraft);
  const overtime = overtimeDraftFromConfig(input.overtime);
  return {
    ...draft,
    usePreset: draft.canUseTariff && input.wageLevel !== null,
    wageLevel: input.wageLevel ?? 1,
    customWage: input.hourlyWage,
    wageAddition: input.wageAddition ?? 0,
    tariffTypeId: input.tariffTypeId,
    supplements,
    savedTariffSupplements: input.supplements,
    overtime,
    taxEnabled: input.taxEnabled,
    taxPercentage: input.taxPercentage,
    breakEnabled: input.breakEnabled,
    breakMethod: input.breakMethod,
    breakThresholdHours: input.breakThresholdHours,
    breakDeductionMinutes: input.breakDeductionMinutes,
    breakOffsetMinutes: input.breakOffsetMinutes,
    untouched: {
      // Switching an agreement entry to custom pay saves the rows, which carry the user's combinations.
      supplements: input.wageLevel === null ? { rows: supplements, saved: input.supplements } : null,
      local: { rows: localRows, saved: input.supplements.rules.filter(isLocalRule) },
      overtime: { edited: overtime, saved: input.overtime },
    },
  };
}

/** `WageEditorDraft.init(source:canUseTariff:)`. */
export function createDraft(source: SnapshotRow | null, canUseTariff: boolean): WageDraft {
  const empty: WageDraft = {
    canUseTariff,
    source,
    usePreset: canUseTariff,
    wageLevel: 1,
    customWage: 200,
    wageAddition: 0,
    usesSavedTariffRates: false,
    savedTariffSupplements: { rules: [] },
    tariffTypeId: null,
    tariffVersion: null,
    isLoadingTariff: false,
    supplements: [],
    overtime: overtimeDraftFromConfig(canUseTariff ? PRESET_OVERTIME_CONFIG : DISABLED_OVERTIME),
    breakEnabled: true,
    breakMethod: "proportional",
    breakThresholdHours: 5.5,
    breakDeductionMinutes: 30,
    breakOffsetMinutes: null,
    taxEnabled: false,
    taxPercentage: 0,
    keptSections: new Set(),
    untouched: { supplements: null, local: null, overtime: null },
  };
  if (source === null) return empty;
  return { ...load(empty, settingsFromRow(source)), usesSavedTariffRates: source.wage_level != null };
}

export const overtimeConfig = (draft: WageDraft) => overtimeConfigFromDraft(draft.overtime);

export function resolvedSupplements(draft: WageDraft): { rules: SupplementRule[] } {
  if (!(draft.canUseTariff && draft.usePreset)) {
    const untouched = draft.untouched.supplements;
    if (untouched !== null && sameValue(untouched.rows, draft.supplements)) return untouched.saved;
    return { rules: draft.supplements.map(supplementDraftToRule) };
  }
  // The agreement's rules follow the tariff level and version. The user's local rules stay.
  const agreement = draft.usesSavedTariffRates ? draft.savedTariffSupplements : (draft.tariffVersion?.supplements ?? { rules: [] });
  const rows = draft.supplements.filter(isLocalDraft);
  const untouched = draft.untouched.local;
  const local = untouched !== null && sameValue(untouched.rows, rows) ? untouched.saved : rows.map(supplementDraftToRule);
  return { ...agreement, rules: [...agreementRules(agreement.rules), ...local] };
}

export type BreakPatch = { enabled?: boolean; method?: SnapshotSettings["breakMethod"]; thresholdHours?: number; deductionMinutes?: number; offsetMinutes?: number | null };

/** The offset the fixed_offset method starts at, in minutes after the shift starts. */
export const DEFAULT_BREAK_OFFSET_MINUTES = 120;

/** The draft with the break fields the section changed. Picking fixed_offset with no saved offset starts at two hours. */
export function applyBreakPatch(draft: WageDraft, patch: BreakPatch): WageDraft {
  const method = patch.method ?? draft.breakMethod;
  return {
    ...draft,
    breakEnabled: patch.enabled ?? draft.breakEnabled,
    breakMethod: method,
    breakThresholdHours: patch.thresholdHours ?? draft.breakThresholdHours,
    breakDeductionMinutes: patch.deductionMinutes ?? draft.breakDeductionMinutes,
    breakOffsetMinutes: patch.offsetMinutes ?? (method === "fixed_offset" ? (draft.breakOffsetMinutes ?? DEFAULT_BREAK_OFFSET_MINUTES) : draft.breakOffsetMinutes),
  };
}

export function canSaveDraft(draft: WageDraft): boolean {
  if (!isOvertimeValidForEditing(overtimeConfig(draft))) return false;
  if (draft.canUseTariff && draft.usePreset) {
    const wage = draftHourlyWage(draft);
    const rated = draft.usesSavedTariffRates || (!draft.isLoadingTariff && rateFor(draft.tariffVersion, draft.wageLevel) !== undefined);
    return rated && Number.isFinite(wage) && wage > 0 && Math.abs(draft.wageAddition) <= WAGE_ADDITION_LIMIT;
  }
  return Number.isFinite(draft.customWage) && draft.customWage > 0;
}

/**
 * The agreement's table rate the entry's wage builds on: the selected level's, or while the entry
 * keeps its saved rates, the saved wage less its addition. undefined off an agreement or before the
 * rates load.
 */
export function draftTableRate(draft: WageDraft): number | undefined {
  if (!(draft.canUseTariff && draft.usePreset)) return undefined;
  if (draft.usesSavedTariffRates) return roundToCents(draft.customWage - draft.wageAddition);
  return rateFor(draft.tariffVersion, draft.wageLevel);
}

/** The hourly wage this entry saves. On an agreement, the table rate plus the user's addition. */
export function draftHourlyWage(draft: WageDraft): number {
  if (!(draft.canUseTariff && draft.usePreset) || draft.usesSavedTariffRates) return draft.customWage;
  const rate = rateFor(draft.tariffVersion, draft.wageLevel);
  return rate === undefined ? draft.customWage : wageWithAddition(rate, draft.wageAddition);
}

/** The addition this entry saves: null off an agreement, at the table rate, or before the rates load. */
function draftWageAddition(draft: WageDraft): number | null {
  if (draftTableRate(draft) === undefined) return null;
  return draft.wageAddition === 0 ? null : draft.wageAddition;
}

/** The draft with the agreement wage the person typed. A wage below the table is allowed. */
export function setAgreementWage(draft: WageDraft, wage: number): WageDraft {
  const rate = draftTableRate(draft);
  if (rate === undefined || !Number.isFinite(wage)) return draft;
  const wageAddition = roundToCents(wage - rate);
  return draft.usesSavedTariffRates ? { ...draft, wageAddition, customWage: roundToCents(wage) } : { ...draft, wageAddition };
}

/** Use agreement rate: the table rate with no addition. */
export function resetWageAddition(draft: WageDraft): WageDraft {
  const rate = draftTableRate(draft);
  if (rate === undefined) return { ...draft, wageAddition: 0 };
  return draft.usesSavedTariffRates ? { ...draft, wageAddition: 0, customWage: rate } : { ...draft, wageAddition: 0 };
}

/** Another level on the same agreement. The wage follows the new level's rate and keeps the addition. */
export const selectWageLevel = (draft: WageDraft, wageLevel: number): WageDraft =>
  draft.wageLevel === wageLevel ? draft : { ...draft, wageLevel, usesSavedTariffRates: false };

/**
 * The agreement the picker resolved to, or null while its questions are open. `previousId` is the
 * last one it resolved to. Another agreement has another table, so the addition starts over at 0.
 * `keepLevel` is false when the level means something else there.
 */
export function selectAgreement(draft: WageDraft, tariffTypeId: string | null, previousId: string | null, keepLevel: boolean): WageDraft {
  return {
    ...draft,
    tariffTypeId,
    tariffVersion: null,
    isLoadingTariff: false,
    wageLevel: tariffTypeId !== null && !keepLevel ? 0 : draft.wageLevel,
    wageAddition: tariffTypeId === null || tariffTypeId === previousId ? draft.wageAddition : 0,
    usesSavedTariffRates: false,
  };
}

/** True when the edited overtime is the agreement version's own, so the server may keep it current. False with no version loaded. */
function followsAgreement(draft: WageDraft, overtime: OvertimeConfig): boolean {
  if (draft.tariffVersion === null) return false;
  const { followsAgreement: _marker, ...agreement } = normalizeOvertime(draft.tariffVersion.overtime ?? PRESET_OVERTIME_CONFIG);
  return sameValue(agreement, overtime);
}

/** `WageEditorDraft.input(fromDate:)`. */
export function draftSettings(draft: WageDraft, fromDate: string | null): SnapshotSettings {
  const usesTariff = draft.canUseTariff && draft.usePreset;
  let overtime = overtimeConfig(draft);
  const untouched = draft.untouched.overtime;
  if (untouched !== null && sameValue(overtimeConfigFromDraft(untouched.edited), overtime)) overtime = untouched.saved;
  else if (usesTariff) overtime = { ...overtime, followsAgreement: followsAgreement(draft, overtime) };
  if (!usesTariff) {
    const { followsAgreement: _dropped, ...custom } = overtime;
    overtime = custom;
  }
  return {
    fromDate,
    hourlyWage: draftHourlyWage(draft),
    wageLevel: usesTariff ? draft.wageLevel : null,
    wageAddition: usesTariff ? draftWageAddition(draft) : null,
    supplements: resolvedSupplements(draft),
    overtime,
    taxEnabled: draft.taxEnabled,
    taxPercentage: draft.taxPercentage,
    breakEnabled: draft.breakEnabled,
    breakMethod: draft.breakEnabled && draft.breakMethod === "none" ? "proportional" : draft.breakMethod,
    breakThresholdHours: draft.breakThresholdHours,
    breakDeductionMinutes: draft.breakDeductionMinutes,
    breakOffsetMinutes: draft.breakMethod === "fixed_offset" ? (draft.breakOffsetMinutes ?? DEFAULT_BREAK_OFFSET_MINUTES) : null,
    tariffTypeId: usesTariff ? (draft.usesSavedTariffRates ? (draft.source?.tariff_type_id ?? null) : draft.tariffTypeId) : null,
  };
}

/**
 * The sections the person changed since the draft loaded `draft.source`, or every section when it
 * started empty. A section set back to how it opened counts as unchanged.
 */
export function editedSections(draft: WageDraft): Set<SnapshotSection> {
  if (draft.source === null) return new Set(SNAPSHOT_SECTIONS);
  const current = draftSettings(draft, null);
  const opening = draftSettings(createDraft(draft.source, draft.canUseTariff), null);
  return new Set(SNAPSHOT_SECTIONS.filter((section) => draft.keptSections.has(section) || !hasSameSettings(current, opening, section)));
}

/**
 * `row`'s settings now, with each of `sections` the person changed taken from the draft. The rest
 * keep what another device saved after the editor opened, instead of the values it showed.
 */
export function draftOver(draft: WageDraft, row: SnapshotRow, fromDate: string | null, sections: Iterable<SnapshotSection>): SnapshotSettings {
  const edited = draftSettings(draft, fromDate);
  const changed = editedSections(draft);
  let result: SnapshotSettings = { ...settingsFromRow(row), fromDate };
  for (const section of sections) if (changed.has(section)) result = copySettings(result, section, edited);
  return result;
}

/** True when `section` of `current` still has `original`'s settings. */
function isUnedited(current: SnapshotSettings, original: SnapshotSettings, section: SnapshotSection): boolean {
  return (
    hasSameSettings(current, original, section) ||
    // A custom job's editor shows copied agreement rules with the user's combinations.
    (section === "supplements" &&
      sameValue(agreementRules(current.supplements.rules), withUserCombinations(agreementRules(original.supplements.rules))))
  );
}

/**
 * `rebasingUneditedSettings(from:onto:)`: when a new change moves to another entry's dates, the
 * sections the user has not touched follow that entry. The `kept` ones are the user's.
 */
function rebasingUneditedSettings(current: SnapshotSettings, next: SnapshotRow, kept: ReadonlySet<SnapshotSection>): SnapshotSettings {
  const replacement = settingsFromRow(next);
  let result = current;
  for (const section of SNAPSHOT_SECTIONS) {
    if (!kept.has(section)) result = copySettings(result, section, replacement);
  }
  return result;
}

/**
 * OnboardingData's pay answers, for a job that has no pay yet. Tax starts at 22 % for when the user
 * turns it on, and WageScreen starts the wage at the default of the currency's range: 200 is a
 * krone wage, and 200 euros an hour saves as typed.
 */
export function newPayDraft(currency: string, canUseTariff = offersAgreements(currency, null)): WageDraft {
  // OnboardingData.wageType starts as custom, also where agreements are offered.
  return { ...createDraft(null, canUseTariff), usePreset: false, customWage: defaultHourlyWage(currency), taxPercentage: 22 };
}

/** `WageEditorDraft.rebase(onto:)`. */
export function rebaseDraft(draft: WageDraft, next: SnapshotRow): WageDraft {
  const previous = draft.source;
  if (previous === null || previous.id === next.id) return draft;
  const current = draftSettings(draft, null);
  // A date typed segment by segment passes through other entries, one of which may have the very
  // value the person typed. Once theirs, a section stays theirs.
  const original = settingsFromRow(previous);
  const keptSections = new Set(SNAPSHOT_SECTIONS.filter((section) => draft.keptSections.has(section) || !isUnedited(current, original, section)));
  const inheritsWage =
    !keptSections.has("wage") &&
    current.hourlyWage === previous.hourly_wage &&
    current.wageLevel === (previous.wage_level ?? null) &&
    current.tariffTypeId === (previous.tariff_type_id ?? null) &&
    current.wageAddition === (previous.wage_addition ?? null);
  const loaded = load({ ...draft, source: next, keptSections }, rebasingUneditedSettings(current, next, keptSections));
  return inheritsWage ? { ...loaded, usesSavedTariffRates: loaded.usePreset } : loaded;
}

/**
 * `WageEditorDraft.setOvertimeEnabled`. Turning overtime on for the first time starts from the
 * agreement's overtime on an agreement, else from one rate for every hour.
 */
export function setOvertimeEnabled(draft: WageDraft, enabled: boolean): WageDraft {
  if (!enabled || draft.overtime.rules.length > 0) return { ...draft, overtime: { ...draft.overtime, enabled } };
  const agreement = draft.canUseTariff && draft.usePreset ? draft.tariffVersion?.overtime : undefined;
  if (agreement && agreement.rules.length > 0) {
    const { followsAgreement: _marker, ...rest } = agreement;
    return { ...draft, overtime: overtimeDraftFromConfig({ ...rest, enabled: true }) };
  }
  const { dailyThresholdHours: _, dailyThresholdStart: _start, ...fresh } = draft.overtime;
  const rules = ONE_RATE_RULES.map((rule) => overtimeRuleDraftFromRule(rule));
  return { ...draft, overtime: { ...fresh, enabled, thresholdHours: DEFAULT_WEEKLY_THRESHOLD_HOURS, rules } };
}

/** `WageEditorDraft.applyTariffOvertimeDefault(force:)`. */
export function applyTariffOvertimeDefault(draft: WageDraft, force: boolean): WageDraft {
  if (!draft.canUseTariff || !draft.usePreset || !(force || draft.source === null)) return draft;
  const config = draft.tariffVersion?.overtime ?? PRESET_OVERTIME_CONFIG;
  // Picking the agreement's overtime makes the entry follow it, even where the saved copy matched.
  return { ...draft, overtime: overtimeDraftFromConfig(config), untouched: { ...draft.untouched, overtime: null } };
}
