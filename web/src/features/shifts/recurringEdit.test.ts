import { expect, test } from "bun:test";
import { formFromPattern, patternChanges, rebasePatternChanges } from "./recurringEdit";

const row = {
  start_time: "08:00:00+00",
  end_time: "16:00:00+00",
  repeat_interval_weeks: 1,
  selected_days: { "1": "2026-12-07" },
  end_condition: { type: "months", value: 6 },
  exclusions: ["2026-12-21"],
};

test("an untouched form changes nothing", () => {
  expect(patternChanges(row, formFromPattern(row))).toBeNull();
});

test("only the changed fields are sent, and both times go together", () => {
  const form = { ...formFromPattern(row), end: "00:00", interval: 0 };
  expect(patternChanges(row, form)).toEqual({ set: { start_time: "08:00", end_time: "24:00", repeat_interval_weeks: 0 }, clear: [] });
});

test("switching back to indefinite clears the end condition instead of sending null", () => {
  const form = { ...formFromPattern(row), endCondition: null };
  expect(patternChanges(row, form)).toEqual({ set: {}, clear: ["end_condition"] });
});

test("restoring an excluded date sends the remaining exclusions", () => {
  const form = { ...formFromPattern(row), exclusions: [] };
  expect(patternChanges(row, form)).toEqual({ set: { exclusions: [] }, clear: [] });
});

test("a form without a weekday or a time cannot be saved", () => {
  expect(patternChanges(row, { ...formFromPattern(row), days: {} })).toBeNull();
  expect(patternChanges(row, { ...formFromPattern(row), start: null })).toBeNull();
});

test("restoring a date keeps the dates another device excluded meanwhile", () => {
  const opened = { ...row, exclusions: ["2026-12-21", "2026-12-28"] };
  const changes = patternChanges(opened, { ...formFromPattern(opened), exclusions: ["2026-12-28"] })!;
  const saved = { ...opened, exclusions: ["2026-12-21", "2026-12-28", "2027-01-04"] };
  expect(rebasePatternChanges(changes, opened, saved).set.exclusions).toEqual(["2026-12-28", "2027-01-04"]);
});
