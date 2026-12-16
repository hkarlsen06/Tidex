import { describe, expect, test } from "bun:test";
import { supplementStackingConflicts } from "../convex/lib/shared/payroll";
import { buildSupplementStackingVectors, STACKING_CASES, SUPPLEMENT_STACKING_VECTORS_PATH } from "./supplement-stacking-vectors";

test("the committed supplement stacking vectors are what the function produces", async () => {
  // Rewrite them with: bun backend/scripts/supplement-stacking-vectors.ts
  expect(await Bun.file(SUPPLEMENT_STACKING_VECTORS_PATH).json()).toEqual(buildSupplementStackingVectors());
});

describe("supplementStackingConflicts", () => {
  for (const { name, rules, expected } of STACKING_CASES) {
    test(name, () => {
      expect(supplementStackingConflicts(rules)).toEqual(expected);
    });
  }
});
