import { expect, test } from "bun:test";
import { changedPrefs, type Prefs, type PrefsChange, withReminder } from "./reminders";

const add = (minutes: number): PrefsChange => (saved) => ({ minutes: withReminder(saved.minutes, minutes) });
const prefs = (minutes: number[]): Prefs => ({ reminders: true, minutes, shared: true });

test("a reminder added while an earlier add is still saving keeps both", () => {
  expect(changedPrefs(changedPrefs(prefs([300]), add(60)), add(30)).minutes).toEqual([300, 60, 30]);
});

test("a queued add never makes a fifth reminder", () => {
  expect(changedPrefs(prefs([300, 120, 60, 30]), add(15)).minutes).toEqual([300, 120, 60, 30]);
});
