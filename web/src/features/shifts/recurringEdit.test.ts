import { expect, test } from "bun:test";
import { updateRow } from "@/data/changes";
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

test("only the changed fields are sent", () => {
  const form = { ...formFromPattern(row), end: "00:00", interval: 0 };
  expect(patternChanges(row, form)).toEqual({ set: { end_time: "24:00", repeat_interval_weeks: 0 }, clear: [] });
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

test("a start change saved after another device changed the end keeps both", async () => {
  const opened = { ...row, id: "p", revision: 5, start_time: "08:00", end_time: "16:00" };
  let server = { ...opened, end_time: "17:00", revision: 6 };
  const send = async (revision: number, changes: { set: Record<string, unknown> }) => {
    if (revision !== server.revision) return { status: "conflict" as const, row: { ...server } as never };
    server = { ...server, ...changes.set, revision: server.revision + 1 };
    return { status: "ok" as const, row: { ...server } as never };
  };
  const changes = patternChanges(opened, { ...formFromPattern(opened), start: "09:00" })!;
  const rebase = (saved: typeof opened) => rebasePatternChanges(changes, opened, saved);
  await updateRow(opened, undefined, changes.set, changes.clear, rebase as never, send);
  expect([server.start_time, server.end_time]).toEqual(["09:00", "17:00"]);
});
