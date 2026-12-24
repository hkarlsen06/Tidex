import { expect, test } from "bun:test";
import { createShiftNotices, shareChange } from "./shiftNotices";

const shift = (id: string, shift_date = "2026-12-04") => ({ id, shift_date });

test("each new shift is news of its own, on another day or the same one", () => {
  const notices = createShiftNotices();
  expect(notices.live("bea", [shift("a")])).toHaveLength(1);
  expect(notices.live("bea", [shift("b", "2026-12-05")])).toHaveLength(1);
  expect(notices.live("bea", [shift("c")])).toHaveLength(1);
});

test("the batched push for shifts the live list announced stays quiet, one naming another shift shows", () => {
  const notices = createShiftNotices();
  notices.live("bea", [shift("a")]);
  notices.live("bea", [shift("b", "2026-12-05")]);
  expect(notices.push("bea", ["a", "b"])).toBe(false);
  expect(notices.push("bea", ["a", "far"])).toBe(true);
  expect(notices.push("ada", ["a"])).toBe(true);
});

test("a push that reaches the app first quiets the live list's notice of its shift, not of another that day", () => {
  const notices = createShiftNotices();
  expect(notices.push("bea", ["a"])).toBe(true);
  expect(notices.live("bea", [shift("a")])).toHaveLength(0);
  expect(notices.live("bea", [shift("b")])).toHaveLength(1);
  expect(notices.push("bea", ["b"])).toBe(false);
});

test("a push that doesn't list its shifts is news", () => {
  const notices = createShiftNotices();
  notices.live("bea", [shift("a")]);
  expect(notices.push("bea", [])).toBe(true);
});

// Seen on Sunday 2027-01-03: the server's weeks ran from Monday 11-30 to Sunday 02-07.
const byId = (...shifts: ReturnType<typeof shift>[]) => new Map(shifts.map((s) => [s.id, s]));
const seen = {
  from: "2026-12-04",
  to: "2027-02-02",
  shifts: new Map([["bea", byId(shift("a"))]]),
  blocked: new Set(["ada"]),
};

test("shifts that only came into view when the window's weeks moved were not added", () => {
  const now = byId(shift("a"), shift("padded", "2027-02-07"), shift("next-week", "2027-02-08"));
  expect(shareChange(seen, "bea", now)).toEqual([shift("padded", "2027-02-07")]);
});

test("a new sharer started sharing, an unblocked one did not", () => {
  expect(shareChange(seen, "cleo", byId(shift("b")))).toBe("started");
  expect(shareChange(seen, "ada", byId(shift("b")))).toEqual([]);
});
