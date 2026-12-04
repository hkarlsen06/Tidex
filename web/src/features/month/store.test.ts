import { afterEach, expect, setSystemTime, test } from "bun:test";
import { monthBounds, sharedMonth } from "./store";

afterEach(() => setSystemTime());

test("stepping across a year boundary keeps the year and month together", () => {
  sharedMonth.goTo(2027, 1);
  sharedMonth.goToPrevious();
  expect(sharedMonth.get()).toMatchObject({ year: 2026, month: 12, direction: "previous" });
  sharedMonth.goToNext();
  sharedMonth.goToNext();
  expect(sharedMonth.get()).toMatchObject({ year: 2027, month: 2, direction: "next" });
});

test("this month follows the browser clock", () => {
  setSystemTime(new Date(2028, 6, 15, 12));
  sharedMonth.goTo(2026, 3);
  sharedMonth.goToCurrent();
  expect(sharedMonth.get()).toMatchObject({ year: 2028, month: 7, direction: "next" });
});

test("month bounds cover leap February", () => {
  expect(monthBounds(2028, 2)).toEqual({ start: "2028-02-01", end: "2028-02-29" });
  expect(monthBounds(2026, 12)).toEqual({ start: "2026-12-01", end: "2026-12-31" });
});
