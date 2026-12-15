import { expect, test } from "bun:test";
import { tariffCatalogue } from "@convex/lib/tariffCatalogue";
import type { SupplementRule } from "@payroll";
import { isHolidayCalendar, singleSupplementRate, supplementRates } from "./supplementRates";

const { rules } = tariffCatalogue.find((entry) => entry.type.id === "riksavtalen_guard_355")!.version.supplements;
const eve = rules.find((rule) => rule.from === "15:00")!;
const overnight = rules.find((rule) => rule.from === "00:00" && rule.dates)!;

test("holiday eves include the new year rollover and leave the night guard's cutoff separate", () => {
  const rows = supplementRates(rules);
  expect(rows.map((row) => row.rule)).toEqual(rules.filter((rule) => rule !== overnight));
  expect(rows.find((row) => row.kind === "holidayShift")!.rule.shiftStartDates).toContain("2027-01-01");
  expect(rows.find((row) => row.kind === "holidayEve")!.rule.shiftStartDates).toContain("2026-12-31");
  expect(rows.find((row) => row.rule.shiftStartBefore === "06:00")?.kind).toBe("other");
});

test("a continuation can appear first and only pairs once, even when the same eve rule repeats", () => {
  const rows = supplementRates([{ ...overnight, dates: [...overnight.dates!].reverse() }, eve, eve]);
  expect(rows).toEqual([{ kind: "holidayEve", rule: eve }, singleSupplementRate(eve)]);
  expect(singleSupplementRate(eve).kind).toBe("other");
});

test("a different rate, condition or missing date after midnight keeps both rules visible", () => {
  for (const change of [
    { percent: 50 },
    { minimumRate: 75 },
    { percentageBaseRate: 250 },
    { stackingGroup: "extra" },
    { shiftStartBefore: "06:00" },
    { excludedDates: ["2027-01-01"] },
    { dates: overnight.dates!.filter((date) => date !== "2027-01-01") },
  ] satisfies Partial<SupplementRule>[]) {
    const next = { ...overnight, ...change };
    expect(supplementRates([eve, next])).toEqual([{ kind: "other", rule: eve }, { kind: "other", rule: next }]);
  }
});

test("a partial holiday calendar does not stand for all public holidays", () => {
  expect(isHolidayCalendar(["2026-12-25", "2026-12-26"])).toBe(false);
  expect(isHolidayCalendar([])).toBe(false);
});
