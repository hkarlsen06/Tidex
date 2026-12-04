import { describe, expect, test } from "bun:test";
import { tariffCatalogue } from "@convex/lib/tariffCatalogue";
import type { TariffType } from "../model/types";
import { canPreserveCategory, createSelection, dimensionsOf, resolvedTypeId, selectedFamily, selectFamily, selectOption } from "./selection";

// The real 2026-11 catalogue, as `tariffs:types` returns it.
const types = tariffCatalogue.map((entry) => entry.type) as unknown as TariffType[];
const familyOf = (type: TariffType) => (type.presentation as { family_id: string }).family_id;
const inFamily = (id: string) => types.filter((type) => familyOf(type) === id);
// "riksavtalen" asks the full-time week, then whether the person is a night guard.
const RIKSAVTALEN = "riksavtalen";
const SINGLE = "hk_retail";

describe("selection", () => {
  test("every catalogue type resolves back to itself from its saved id", () => {
    for (const type of types) {
      const selection = createSelection(types, type.id);
      expect(selectedFamily(selection)?.id).toBe(familyOf(type));
      expect(resolvedTypeId(selection)).toBe(type.id);
    }
  });

  test("an agreement with one variant resolves as soon as it is chosen", () => {
    const selection = selectFamily(createSelection(types), SINGLE);
    expect(dimensionsOf(selection, false)).toEqual([]);
    expect(resolvedTypeId(selection)).toBe(inFamily(SINGLE)[0].id);
  });

  test("a family with questions resolves only after each is answered, in order", () => {
    let selection = selectFamily(createSelection(types), RIKSAVTALEN);
    expect(resolvedTypeId(selection)).toBeNull();
    const [week, nightRole] = dimensionsOf(selection, false);
    expect(week.id).toBe("week");
    expect(week.isEnabled).toBe(true);
    expect(nightRole.isEnabled).toBe(false);

    expect(selectOption(selection, nightRole.id, nightRole.options[0].value)).toBe(selection);

    selection = selectOption(selection, week.id, week.options[0].value);
    expect(resolvedTypeId(selection)).toBeNull();
    const second = dimensionsOf(selection, false)[1];
    expect(second.isEnabled).toBe(true);
    selection = selectOption(selection, second.id, second.options[0].value);
    expect(inFamily(RIKSAVTALEN).map((t) => t.id)).toContain(resolvedTypeId(selection) ?? "");
  });

  test("answers that no longer fit are dropped when an earlier answer changes", () => {
    const guard = inFamily(RIKSAVTALEN).find((t) =>
      (t.presentation as { options: { dimension_id: string; value: string }[] }).options.some((o) => o.dimension_id === "night_role" && o.value === "manual"),
    )!;
    let selection = createSelection(types, guard.id);
    const week = dimensionsOf(selection, false)[0];
    const other = week.options.find((o) => o.value !== selection.selectedValues.week)!;
    selection = selectOption(selection, "week", other.value);
    const reachable = inFamily(RIKSAVTALEN).filter((t) =>
      (t.presentation as { options: { dimension_id: string; value: string }[] }).options.some((o) => o.dimension_id === "week" && o.value === other.value),
    );
    const roles = dimensionsOf(selection, false)[1].options.map((o) => o.value);
    expect(roles.length).toBe(reachable.length);
  });

  test("choosing another agreement clears the answers and choosing the same one changes nothing", () => {
    const selection = createSelection(types, inFamily(RIKSAVTALEN)[0].id);
    expect(selectFamily(selection, RIKSAVTALEN)).toBe(selection);
    expect(selectFamily(selection, "security")).toMatchObject({ selectedFamilyId: "security" });
    expect(resolvedTypeId(selectFamily(selection, "security"))).toBeNull();
  });

  test("a saved id the catalogue no longer lists still shows as its own agreement", () => {
    const selection = createSelection(types, "retired_agreement");
    expect(selection.selectedFamilyId).toBe("retired_agreement");
    expect(resolvedTypeId(selection)).toBe("retired_agreement");
  });
});

describe("canPreserveCategory", () => {
  const [first, second] = inFamily(RIKSAVTALEN);

  test("the same type keeps the category", () => {
    expect(canPreserveCategory(first, first)).toBe(true);
  });

  test("variants of one agreement keep it, other agreements do not", () => {
    expect(canPreserveCategory(first, second)).toBe(true);
    expect(canPreserveCategory(first, inFamily(SINGLE)[0])).toBe(false);
  });

  test("a missing type never keeps it", () => {
    expect(canPreserveCategory(null, first)).toBe(false);
    expect(canPreserveCategory(first, undefined)).toBe(false);
  });
});
