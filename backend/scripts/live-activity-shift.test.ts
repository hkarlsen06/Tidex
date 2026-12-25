import { expect, test } from "bun:test";
import {
  findOngoingShift,
  type LiveActivityRecurringShift,
  type LiveActivityRegularShift,
  zonedShiftRange,
} from "../convex/lib/shared/liveActivityScheduling";

// Which shift a Live Activity shows, and when it starts and ends.

const OSLO = "Europe/Oslo";
const oneOff = (shift_date: string, start_time: string, end_time: string): LiveActivityRegularShift => ({
  id: "one-off",
  user_id: "u",
  job_id: "j",
  shift_date,
  start_time,
  end_time,
  custom_pause_windows: null,
  custom_supplements: null,
});

test("a one-off shift earlier the same day does not hide the recurring evening shift", () => {
  const recurring: LiveActivityRecurringShift = {
    id: "series",
    user_id: "u",
    job_id: "j",
    start_time: "18:00",
    end_time: "22:00",
    repeat_interval_weeks: 0,
    selected_days: { "1": "2026-12-07" },
    end_condition: null,
    exclusions: [],
  };
  const evening = new Date("2026-12-07T18:00:00Z");
  const alone = findOngoingShift(evening, OSLO, [], [recurring]);
  expect(alone?.id).toBe("virtual-series-2026-12-07");
  expect(findOngoingShift(evening, OSLO, [oneOff("2026-12-07", "08:00", "12:00")], [recurring])?.id).toBe(alone!.id);
});

test("a shift ending when it started lasts 24 hours", () => {
  const shift = oneOff("2026-12-07", "08:00", "08:00");
  const { startDate, endDate } = zonedShiftRange(shift, OSLO);
  expect(endDate.getTime() - startDate.getTime()).toBe(24 * 3_600_000);
  expect(findOngoingShift(new Date("2026-12-07T19:00:00Z"), OSLO, [shift], [])).toBe(shift);
  expect(findOngoingShift(new Date("2026-12-08T06:30:00Z"), OSLO, [shift], [])).toBe(shift);
  expect(findOngoingShift(new Date("2026-12-08T07:30:00Z"), OSLO, [shift], [])).toBeNull();
});

test("a start in the hour the clocks repeat is the first one", () => {
  const { startDate } = zonedShiftRange(oneOff("2026-10-25", "02:30", "08:00"), OSLO);
  expect(startDate.toISOString()).toBe("2026-10-25T00:30:00.000Z");
});
