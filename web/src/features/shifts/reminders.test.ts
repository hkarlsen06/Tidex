import { expect, test } from "bun:test";
import { normalizeReminderMinutes, withReminder } from "./reminders";

test("reminders are deduplicated, non-negative and longest lead first", () => {
  expect(normalizeReminderMinutes([30, 1440, -5, 30, 60])).toEqual([1440, 60, 30]);
  expect(normalizeReminderMinutes(null)).toEqual([]);
});

test("a fifth reminder is refused and a repeat changes nothing", () => {
  expect(withReminder([1440, 120, 60, 30], 15, null)).toBeNull();
  expect(withReminder([60, 30], 30, null)).toBeNull();
  expect(withReminder([60, 30], 45, 30)).toEqual([60, 45]);
});
