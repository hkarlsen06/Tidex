import { expect, test } from "bun:test";
import { onlyChanges } from "./changes";

const shift = { id: "s1", revision: 4, note: "Opening", start_time: "08:00", end_time: "16:00", custom_pause_windows: [{ a: 1 }] };

test("an edit of the note leaves the times the iPhone may have changed out of the write", () => {
  const edited = { ...shift, note: "Closing" };
  expect(onlyChanges(shift, edited)).toEqual({ set: { note: "Closing" }, clear: [] });
});

test("unchanged structured columns are not resent, changed ones are", () => {
  expect(onlyChanges(shift, { custom_pause_windows: [{ a: 1 }], end_time: "17:00" }).set).toEqual({ end_time: "17:00" });
});

test("only columns the row has are cleared", () => {
  expect(onlyChanges(shift, {}, ["note", "custom_supplements"]).clear).toEqual(["note"]);
});

test("a bare id and revision keeps the whole change", () => {
  expect(onlyChanges({ id: "s1", revision: 4 }, { note: "x", end_time: undefined })).toEqual({ set: { note: "x" }, clear: [] });
});
