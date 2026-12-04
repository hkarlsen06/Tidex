import { expect, test } from "bun:test";
import { draftChanged, draftChanges, draftFrom } from "./editDraft";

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
