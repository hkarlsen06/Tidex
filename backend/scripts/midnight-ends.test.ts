import { describe, expect, test } from "bun:test";
import { datedRulesWithMidnightEnds, rulesWithMidnightEnds } from "../convex/lib/shared/payroll/midnightEnds";

describe("supplements ending at midnight", () => {
  test("00:00-00:00 is saved as 00:00-24:00 and other rules stay", () => {
    const evening = { days: [1], from: "18:00", to: "21:00", rate: 20 };
    const fixed = rulesWithMidnightEnds({ rules: [{ days: [1, 2, 3, 4, 5, 6, 7], from: "00:00", to: "00:00", rate: 18.5 }, evening] });
    expect(fixed?.rules).toEqual([{ days: [1, 2, 3, 4, 5, 6, 7], from: "00:00", to: "24:00", rate: 18.5 }, evening]);
  });

  test("an evening rule to 00:00 ends at 24:00", () => {
    expect(rulesWithMidnightEnds({ rules: [{ from: "21:00", to: "00:00" }] })?.rules).toEqual([{ from: "21:00", to: "24:00" }]);
  });

  test("rules without a 00:00 end are left alone", () => {
    expect(rulesWithMidnightEnds({ rules: [{ from: "22:00", to: "06:00" }, { from: "00:00", to: "24:00" }] })).toBeUndefined();
    expect(rulesWithMidnightEnds(null)).toBeUndefined();
    expect(rulesWithMidnightEnds({ rules: "x" })).toBeUndefined();
  });

  test("a recurring shift's per-date rules", () => {
    const dated = datedRulesWithMidnightEnds({ "2026-12-19": { rules: [{ from: "00:00", to: "00:00" }] }, "2026-12-20": { rules: [] } });
    expect(dated).toEqual({ "2026-12-19": { rules: [{ from: "00:00", to: "24:00" }] }, "2026-12-20": { rules: [] } });
    expect(datedRulesWithMidnightEnds({ "2026-12-20": { rules: [] } })).toBeUndefined();
  });
});
