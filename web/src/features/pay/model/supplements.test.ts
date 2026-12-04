import { expect, test } from "bun:test";
import type { SupplementRule } from "@payroll";
import {
  combinationOf,
  newSupplementDraft,
  setDraftCombination,
  settingAddsOnTop,
  supplementDraftFromRule,
  supplementDraftToRule,
  withUserCombinations,
} from "./supplements";

const rule = (stackingGroup?: string, extra: Partial<SupplementRule> = {}): SupplementRule => ({
  days: [1, 2],
  from: "18:00",
  to: "21:00",
  rate: 22,
  ...(stackingGroup ? { stackingGroup } : {}),
  ...extra,
});

test("withUserCombinations keeps ungrouped rules competing and lets every agreement group add on top", () => {
  const out = withUserCombinations([rule(), rule("night"), rule("night"), rule("weekend")]);
  expect(out[0].stackingGroup).toBeUndefined();
  expect(out[1].stackingGroup).toBe("add-on:agreement-night");
  expect(out[2].stackingGroup).toBe("add-on:agreement-night");
  expect(out[3].stackingGroup).toBe("add-on:agreement-weekend");
});

test("withUserCombinations lets the largest agreement group compete when no rule is ungrouped", () => {
  const out = withUserCombinations([rule("a"), rule("b"), rule("b"), rule("c")]);
  expect(out.map((r) => r.stackingGroup)).toEqual([
    "add-on:agreement-a",
    undefined,
    undefined,
    "add-on:agreement-c",
  ]);
  expect("stackingGroup" in out[1]).toBe(false);
});

test("withUserCombinations breaks a size tie with the smaller key", () => {
  const out = withUserCombinations([rule("z"), rule("a")]);
  expect(out[1].stackingGroup).toBeUndefined();
  expect(out[0].stackingGroup).toBe("add-on:agreement-z");
});

test("withUserCombinations leaves add-on rules alone and does not mutate the input", () => {
  const input = [rule("add-on:x"), rule("team")];
  const out = withUserCombinations(input);
  expect(out[0].stackingGroup).toBe("add-on:x");
  expect(out[1].stackingGroup).toBeUndefined();
  expect(input[1].stackingGroup).toBe("team");
});

test("settingAddsOnTop never changes an agreement group and keeps an add-on group while it stays on", () => {
  const agreement = combinationOf("team");
  expect(settingAddsOnTop(agreement, true)).toBe(agreement);
  expect(settingAddsOnTop(agreement, false)).toBe(agreement);
  const addOn = combinationOf("add-on:1");
  expect(settingAddsOnTop(addOn, true)).toBe(addOn);
  expect(settingAddsOnTop(addOn, false)).toEqual({ kind: "highestWins" });
  const fresh = settingAddsOnTop({ kind: "highestWins" }, true);
  expect(fresh.kind).toBe("addsOnTop");
  expect(fresh.kind === "addsOnTop" && fresh.group.startsWith("add-on:")).toBe(true);
});

test("a new draft has the iOS defaults", () => {
  const draft = newSupplementDraft();
  expect(draft).toMatchObject({ days: [], fromTime: "18:00", toTime: "21:00", type: "fixed", value: 22 });
  expect(draft.id).toMatch(/^[0-9a-f-]{36}$/);
});

test("a stored rule round-trips through a draft and keeps its agreement fields", () => {
  const stored = rule("team", { days: [0, 6], dates: ["2026-12-24"], minimumRate: 30, percentageBaseRate: 184.54, rate: undefined, percent: 50 });
  const draft = supplementDraftFromRule(stored);
  expect(draft.days).toEqual([6, 7]);
  expect(draft.type).toBe("percent");
  expect(draft.value).toBe(50);
  const back = supplementDraftToRule({ ...draft, value: 60 });
  expect(back).toEqual({ days: [6, 7], from: "18:00", to: "21:00", percent: 60, stackingGroup: "team", dates: ["2026-12-24"], minimumRate: 30, percentageBaseRate: 184.54 });
  expect(Object.values(back).some((v) => v === null || v === undefined)).toBe(false);
});

test("switching a draft's type drops the other amount key", () => {
  const draft = { ...newSupplementDraft(), days: [5, 1] };
  expect(supplementDraftToRule(draft)).toEqual({ days: [1, 5], from: "18:00", to: "21:00", rate: 22 });
  expect(supplementDraftToRule({ ...draft, type: "percent", value: 25 })).toEqual({ days: [1, 5], from: "18:00", to: "21:00", percent: 25 });
});

test("setDraftCombination writes the group into the source rule and clears it again", () => {
  const draft = { ...newSupplementDraft(), days: [1] };
  const on = setDraftCombination(draft, settingAddsOnTop({ kind: "highestWins" }, true));
  const saved = supplementDraftToRule(on);
  expect(saved.stackingGroup?.startsWith("add-on:")).toBe(true);
  const off = setDraftCombination(on, settingAddsOnTop(combinationOf(saved.stackingGroup), false));
  expect("stackingGroup" in supplementDraftToRule(off)).toBe(false);
  expect(setDraftCombination(draft, { kind: "highestWins" })).toBe(draft);
});
