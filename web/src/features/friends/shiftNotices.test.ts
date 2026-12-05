import { expect, test } from "bun:test";
import { createShiftNotices } from "./shiftNotices";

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
