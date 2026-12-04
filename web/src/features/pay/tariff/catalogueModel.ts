// Pure tariff catalogue logic from Models/TariffVersion.swift, Models/TariffSelection.swift
// (presentation types) and TariffVersionService.applicableVersion. No i18n import, so bun test loads it.
import { type OvertimeConfig, PRESET_OVERTIME_CONFIG } from "@payroll";
import type { TariffCategory, TariffType, TariffVersion } from "../model/types";

/** The catalogue revision every tariff query is pinned to. */
export const CATALOGUE_REVISION = "2026-11";

/** One answer to a dimension question, such as the contractual full-time week (TariffPresentationOption). */
export type TariffPresentationOption = {
  dimension_id: string;
  label_en: string;
  label_nb: string;
  help_en?: string | null;
  help_nb?: string | null;
  value: string;
  value_en: string;
  value_nb: string;
};

/** The `presentation` object of a catalogue type (TariffPresentation). */
export type TariffPresentation = {
  family_id: string;
  name_en: string;
  name_nb: string;
  kind: "agreement" | "statutory";
  search_terms: string[];
  category_group: string;
  options: TariffPresentationOption[];
};

/** `TariffType.presentation` is typed `unknown` in the shared model, so read it here. */
export function presentationOf(type: TariffType): TariffPresentation | null {
  const value = type.presentation;
  if (!value || typeof value !== "object") return null;
  const p = value as Partial<TariffPresentation>;
  if (typeof p.family_id !== "string") return null;
  return {
    family_id: p.family_id,
    name_en: p.name_en ?? "",
    name_nb: p.name_nb ?? "",
    kind: p.kind === "statutory" ? "statutory" : "agreement",
    search_terms: p.search_terms ?? [],
    category_group: p.category_group ?? "",
    options: p.options ?? [],
  };
}

/** Norwegian tags (nb, nn, no) get the Norwegian text; everything else gets English. */
export const isNorwegianLanguage = (language: string) => ["nb", "nn", "no"].includes(language.toLowerCase().split("-")[0]);

/** TariffType.displayName. */
export function typeDisplayName(type: TariffType, norwegian: boolean): string {
  return (norwegian ? type.display_name_nb : type.display_name_en) ?? type.display_name;
}

/** TariffCategory.label. */
export const categoryText = (category: TariffCategory, norwegian: boolean) => (norwegian ? category.label_nb : category.label_en);

/** TariffVersion.coverageNote: the language's note, else the language-free one. */
export function coverageNoteOf(version: TariffVersion, norwegian: boolean): string | null {
  const own = norwegian ? version.coverage_note_nb : version.coverage_note_en;
  return own ?? version.coverage_note ?? null;
}

/** TariffVersion.isApplicable(on:). ISO dates compare as strings. */
export const isApplicable = (version: TariffVersion, date: string) =>
  version.effective_date <= date && (version.valid_through == null || date <= version.valid_through);

/**
 * TariffVersionService.applicableVersion: the newest version effective on `date`, and only
 * when it has not run out. An expired newest version does not fall back to an older one.
 */
export function versionForDate(versions: readonly TariffVersion[], date: string): TariffVersion | null {
  let newest: TariffVersion | null = null;
  for (const version of versions) {
    if (version.effective_date > date) continue;
    if (newest === null || newest.effective_date < version.effective_date) newest = version;
  }
  return newest && isApplicable(newest, date) ? newest : null;
}

/** TariffVersion.rate(forLevel:). */
export const rateForLevel = (version: TariffVersion, level: number): number | undefined => version.rates[String(level)];

/** TariffVersion.availableLevels: the numeric rate keys, ascending. */
export function availableLevels(version: TariffVersion): number[] {
  return Object.keys(version.rates)
    .filter((key) => /^-?\d+$/.test(key))
    .map(Number)
    .sort((a, b) => a - b);
}

/** TariffVersion.effectiveOvertime. */
export const effectiveOvertime = (version: TariffVersion): OvertimeConfig => version.overtime ?? PRESET_OVERTIME_CONFIG;

/** A pay category of a version with its rate (TariffLevel). `label` is the catalogue's name for it. */
export type TariffLevel = { level: number; rate: number; label?: string };

/** TariffLevel.from(tariffVersion:): the catalogue categories in order, then the remaining rate keys. */
export function levelsOf(version: TariffVersion, norwegian: boolean): TariffLevel[] {
  const categories = version.categories ?? [];
  const order = categories.map((c) => c.level);
  const remaining = availableLevels(version).filter((level) => !order.includes(level));
  return [...order, ...remaining].flatMap((level) => {
    const rate = rateForLevel(version, level);
    if (rate === undefined) return [];
    const category = categories.find((c) => c.level === level);
    return [{ level, rate, label: category ? categoryText(category, norwegian) : undefined }];
  });
}
