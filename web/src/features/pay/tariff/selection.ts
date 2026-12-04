// Port of Models/TariffSelection.swift. A selection is a plain value; every change returns a new one.
import type { TariffType } from "../model/types";
import { presentationOf, type TariffPresentationOption, typeDisplayName } from "./catalogueModel";

/** The types that share a `presentation.family_id`: one agreement with several variants (TariffFamily). */
export type TariffFamily = { id: string; types: TariffType[] };

export type TariffSelection = {
  families: TariffFamily[];
  selectedFamilyId: string | null;
  /** The chosen option value per dimension id. */
  selectedValues: Record<string, string>;
};

/** One question of the selected family, such as the contractual full-time week (TariffSelectionDimension). */
export type TariffDimension = {
  id: string;
  label: string;
  help: string | null;
  options: TariffPresentationOption[];
  /** False until every earlier dimension has an answer. */
  isEnabled: boolean;
};

const optionsOf = (type: TariffType) => presentationOf(type)?.options ?? [];

export function familiesOf(types: readonly TariffType[]): TariffFamily[] {
  const families = new Map<string, TariffFamily>();
  for (const type of types) {
    const id = presentationOf(type)?.family_id ?? type.id;
    const family = families.get(id);
    if (family) family.types.push(type);
    else families.set(id, { id, types: [type] });
  }
  return [...families.values()];
}

export function familyName(family: TariffFamily, norwegian: boolean): string {
  const first = family.types[0];
  if (!first) return family.id;
  const presentation = presentationOf(first);
  const named = presentation && (norwegian ? presentation.name_nb : presentation.name_en);
  return named || typeDisplayName(first, norwegian);
}

export const familyKind = (family: TariffFamily) => (family.types[0] ? (presentationOf(family.types[0])?.kind ?? null) : null);

export const familySearchTerms = (family: TariffFamily, norwegian: boolean) =>
  family.types.flatMap((type) => [typeDisplayName(type, norwegian), ...(presentationOf(type)?.search_terms ?? [])]);

function dimensionIds(family: TariffFamily): string[] {
  const ids: string[] = [];
  for (const option of family.types.flatMap(optionsOf)) if (!ids.includes(option.dimension_id)) ids.push(option.dimension_id);
  return ids;
}

function optionsIn(types: readonly TariffType[], dimensionId: string): TariffPresentationOption[] {
  const result: TariffPresentationOption[] = [];
  for (const option of types.flatMap(optionsOf)) {
    if (option.dimension_id === dimensionId && !result.some((r) => r.value === option.value)) result.push(option);
  }
  return result;
}

const matching = (types: readonly TariffType[], dimensionId: string, value: string) =>
  types.filter((type) => optionsOf(type).some((o) => o.dimension_id === dimensionId && o.value === value));

/** TariffSelection.init(types:selectedTypeID:). A selected id missing from `types` still gets a family. */
export function createSelection(types: readonly TariffType[], selectedTypeId?: string | null): TariffSelection {
  const id = selectedTypeId || null;
  const available = id && !types.some((type) => type.id === id)
    ? [...types, { id, display_name: id, description: null, country: "", is_default: false }]
    : types;
  const families = familiesOf(available);
  const empty: TariffSelection = { families, selectedFamilyId: null, selectedValues: {} };
  if (!id) return empty;
  const family = families.find((f) => f.types.some((type) => type.id === id));
  const type = family?.types.find((candidate) => candidate.id === id);
  if (!family || !type) return empty;
  return {
    families,
    selectedFamilyId: family.id,
    selectedValues: Object.fromEntries(optionsOf(type).map((o) => [o.dimension_id, o.value])),
  };
}

export const selectedFamily = (selection: TariffSelection) =>
  selection.families.find((f) => f.id === selection.selectedFamilyId) ?? null;

export function dimensionsOf(selection: TariffSelection, norwegian: boolean): TariffDimension[] {
  const family = selectedFamily(selection);
  if (!family) return [];
  let candidates = family.types;
  let priorAnswersComplete = true;
  const result: TariffDimension[] = [];
  for (const id of dimensionIds(family)) {
    const options = optionsIn(candidates, id);
    const first = options[0];
    if (!first) continue;
    result.push({
      id,
      label: norwegian ? first.label_nb : first.label_en,
      help: (norwegian ? first.help_nb : first.help_en) ?? null,
      options,
      isEnabled: priorAnswersComplete,
    });
    const value = selection.selectedValues[id];
    if (value !== undefined) candidates = matching(candidates, id, value);
    else priorAnswersComplete = false;
  }
  return result;
}

export const optionLabel = (option: TariffPresentationOption, norwegian: boolean) => (norwegian ? option.value_nb : option.value_en);

/** The type id once every dimension has an answer and exactly one type fits. */
export function resolvedTypeId(selection: TariffSelection): string | null {
  const family = selectedFamily(selection);
  if (!family || !dimensionIds(family).every((id) => selection.selectedValues[id] !== undefined)) return null;
  const matches = family.types.filter((type) => optionsOf(type).every((o) => selection.selectedValues[o.dimension_id] === o.value));
  return matches.length === 1 ? matches[0].id : null;
}

/** Keeps answers that still fit and fills a dimension that has one option left. */
function reconcile(selection: TariffSelection): TariffSelection {
  const family = selectedFamily(selection);
  if (!family) return selection;
  const values: Record<string, string> = {};
  let candidates = family.types;
  for (const id of dimensionIds(family)) {
    const options = optionsIn(candidates, id);
    const kept = selection.selectedValues[id];
    const chosen = kept !== undefined && options.some((o) => o.value === kept) ? kept : options.length === 1 ? options[0].value : undefined;
    if (chosen === undefined) continue;
    values[id] = chosen;
    candidates = matching(candidates, id, chosen);
  }
  return { ...selection, selectedValues: values };
}

export function selectFamily(selection: TariffSelection, id: string): TariffSelection {
  if (id === selection.selectedFamilyId || !selection.families.some((f) => f.id === id)) return selection;
  return reconcile({ ...selection, selectedFamilyId: id, selectedValues: {} });
}

export function selectOption(selection: TariffSelection, dimensionId: string, value: string): TariffSelection {
  const dimension = dimensionsOf(selection, false).find((d) => d.id === dimensionId);
  if (!dimension?.isEnabled || !dimension.options.some((o) => o.value === value)) return selection;
  return reconcile({ ...selection, selectedValues: { ...selection.selectedValues, [dimensionId]: value } });
}

/** Whether a wage level keeps its meaning when the agreement changes: same family and category group. */
export function canPreserveCategory(from: TariffType | null | undefined, to: TariffType | null | undefined): boolean {
  if (!from || !to) return false;
  if (from.id === to.id) return true;
  const a = presentationOf(from);
  const b = presentationOf(to);
  if (!a || !b) return false;
  return a.family_id === b.family_id && a.category_group !== "" && a.category_group === b.category_group;
}
