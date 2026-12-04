import { expect, test } from "bun:test";
import { createShiftNotices, pushDates } from "./shiftNotices";

const shift = (shift_date: string) => ({ shift_date });
const MINUTE = 60_000;

test("a friend's second shift a minute later is news of its own", () => {
  const notices = createShiftNotices();
  expect(notices.live("bea", [shift("2026-12-04")], 0)).toHaveLength(1);
  expect(notices.live("bea", [shift("2026-12-05")], MINUTE)).toHaveLength(1);
});

test("the batched push for shifts the live list announced stays quiet, one with another date shows", () => {
  const notices = createShiftNotices();
  notices.live("bea", [shift("2026-12-04")], 0);
  notices.live("bea", [shift("2026-12-05")], MINUTE);
  expect(notices.push("bea", ["2026-12-04", "2026-12-05"], 2.5 * MINUTE)).toBe(false);
  expect(notices.push("bea", ["2026-12-04", "2027-02-10"], 3 * MINUTE)).toBe(true);
  expect(notices.push("ada", ["2026-12-04"], 3 * MINUTE)).toBe(true);
});

test("a push that reaches the app first quiets the live list's notice of the same day, not a later one", () => {
  const notices = createShiftNotices();
  expect(notices.push("bea", ["2026-12-04"], 0)).toBe(true);
  expect(notices.live("bea", [shift("2026-12-04")], 10_000)).toHaveLength(0);
  expect(notices.live("bea", [shift("2026-12-04")], 5 * MINUTE)).toHaveLength(1);
});

test("a push's dates come from its route", () => {
  expect(pushDates("/friends/bea?dates=2026-12-04%2C2026-12-05")).toEqual(["2026-12-04", "2026-12-05"]);
  expect(pushDates("/friends/bea")).toEqual([]);
});
