import { expect, test } from "bun:test";
import { draftChanged, draftChanges, draftFrom, withJob } from "./editDraft";

const shift = { shift_date: "2026-12-07", start_time: "08:00", end_time: "16:00" };

test("a note edit sends only the note, whatever the times are on the server now", () => {
  // The editor opened at 08:00; another device moved the start to 09:00 before the save.
  const draft = { ...draftFrom(shift, null), note: " Close ", noteEdited: true };
  expect(draftChanges(draft)).toEqual({ set: { note: "Close" }, clear: [] });
});

test("a legacy shift ending at 00:00 is unchanged until the person changes it", () => {
  const draft = draftFrom({ ...shift, start_time: "22:00", end_time: "00:00" }, "Close");
  expect(draftChanged(draft)).toBe(false);
  expect(draftChanges({ ...draft, note: "", noteEdited: true })).toEqual({ set: {}, clear: ["note"] });
});

test("changed times and supplements are sent", () => {
  const draft = { ...draftFrom(shift, null), start: "07:00", end: "00:00", supplements: { kind: "changed" as const, value: null } };
  expect(draftChanges(draft)).toEqual({ set: { start_time: "07:00", end_time: "24:00" }, clear: ["custom_supplements"] });
});

test("another job is sent alone, and drops the supplements set on the shift", () => {
  const draft = draftFrom({ ...shift, job_id: "cafe" }, null);
  const moved = withJob(draft, "shop", true);
  expect(draftChanged(moved)).toBe(true);
  expect(draftChanges(moved)).toEqual({ set: { job_id: "shop" }, clear: ["custom_supplements"] });
  expect(draftChanges(withJob(draft, "shop", false))).toEqual({ set: { job_id: "shop" }, clear: [] });
  // Picking the first job again leaves the shift as it was.
  expect(draftChanged(withJob(moved, "cafe", true))).toBe(false);
});
