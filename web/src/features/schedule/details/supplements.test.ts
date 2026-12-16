import { describe, expect, test } from "bun:test";
import type { SupplementRule } from "@payroll";
import { applicableTariffRules, splitSavedRules, supplementsToSave } from "./supplements";

let n = 0;
const key = () => `k${n++}`;
const evening = { days: [1, 2, 3, 4, 5], from: "18:00", to: "24:00", rate: 30 } as SupplementRule;
const night = { days: [1, 2, 3, 4, 5, 6, 7], from: "22:00", to: "06:00", percent: 50, stackingGroup: "night" } as SupplementRule;
const saturday = { days: [6], from: "13:00", to: "24:00", rate: 45 } as SupplementRule;

describe("shift supplements editor", () => {
  test("a shift's copy of the job's rules never carries origin, and a local rule is the user's own", () => {
    const local = { days: [1, 2, 3, 4, 5], from: "18:00", to: "24:00", rate: 12, origin: "local" } as SupplementRule;
    const rules = applicableTariffRules({ date: "2026-12-03", start: "16:00", end: "23:00" }, [evening, local], key);
    const saved = supplementsToSave({ visible: rules, hidden: [], hadCustom: true, modified: true, tariffApplicable: rules });
    expect(saved!.rules.some((rule) => "origin" in rule)).toBe(false);
    expect(rules.map((rule) => rule.isCustom)).toEqual([false, true]);
    expect(rules[1]!.local).toBe(true);
  });

  test("saving a shift untouched keeps the job's supplements even when some are local", () => {
    const local = { days: [1, 2, 3, 4, 5], from: "19:00", to: "23:00", rate: 12, origin: "local" } as SupplementRule;
    const rules = applicableTariffRules({ date: "2026-12-03", start: "16:00", end: "23:00" }, [evening, local], key);
    expect(supplementsToSave({ visible: rules, hidden: [], hadCustom: false, modified: false, tariffApplicable: rules })).toBeNull();
  });

  test("the job's rules are clipped to a weekday evening shift", () => {
    const rules = applicableTariffRules({ date: "2026-12-03", start: "16:00", end: "23:00" }, [evening, night, saturday], key);
    expect(rules.map(({ from, to, rate, percent }) => ({ from, to, rate, percent }))).toEqual([
      { from: "18:00", to: "23:00", rate: 30, percent: undefined },
      { from: "22:00", to: "23:00", rate: undefined, percent: 50 },
    ]);
  });

  test("an overnight shift picks up the next day's and the previous night's windows", () => {
    const rules = applicableTariffRules({ date: "2026-12-04", start: "22:00", end: "06:00" }, [night, saturday], key);
    expect(rules.map(({ from, to }) => `${from}-${to}`)).toEqual(["22:00-06:00"]);
  });

  test("saving the job's rules untouched keeps the job's supplements", () => {
    const tariff = applicableTariffRules({ date: "2026-12-03", start: "16:00", end: "23:00" }, [evening], key);
    expect(supplementsToSave({ visible: tariff, hidden: [], hadCustom: false, modified: false, tariffApplicable: tariff })).toBeNull();
  });

  test("deleting every rule saves an empty list, meaning no supplements", () => {
    const tariff = applicableTariffRules({ date: "2026-12-03", start: "16:00", end: "23:00" }, [evening], key);
    expect(supplementsToSave({ visible: [], hidden: [], hadCustom: false, modified: true, tariffApplicable: tariff })).toEqual({ rules: [] });
  });

  test("an edited amount is stored with the hidden rules kept and the agreement group intact", () => {
    const saved = { rules: [{ from: "22:00", to: "06:00", percent: 50, stackingGroup: "night", isCustom: false }, { from: "06:00", to: "08:00", rate: 10, isCustom: true }] };
    const { visible, hidden } = splitSavedRules(saved as never, { start: "20:00", end: "23:00" }, key);
    expect(hidden.map((r) => r.from)).toEqual(["06:00"]);
    const edited = visible.map((rule) => ({ ...rule, percent: 60, isCustom: true }));
    expect(supplementsToSave({ visible: edited, hidden, hadCustom: true, modified: true, tariffApplicable: [] })).toEqual({
      rules: [
        { from: "22:00", to: "06:00", percent: 60, stackingGroup: "night", isCustom: true },
        { from: "06:00", to: "08:00", rate: 10, isCustom: true },
      ],
    });
  });
});
