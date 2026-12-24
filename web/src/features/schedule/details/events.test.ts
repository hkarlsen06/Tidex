import { expect, test } from "bun:test";
import { type EventDraft, eventRowFromDraft, withAllDay } from "./events";

const timed: EventDraft = {
  note: "Dentist",
  allDay: false,
  date: "2026-03-10",
  startDate: "2026-03-10",
  endDate: "2026-03-10",
  start: "10:00",
  end: "11:00",
  reminders: [60],
  anchorTime: null,
};

test("an event with reminders switched to all day saves with them at 09:00", () => {
  expect(eventRowFromDraft(withAllDay(timed, true))).toMatchObject({ is_all_day: true, notification_minutes_array: [60], notification_anchor_time: "09:00" });
});

test("an event moved while all day and switched back to timed saves on the new date", () => {
  const moved = { ...withAllDay(timed, true), startDate: "2026-03-12", endDate: "2026-03-13" };
  expect(eventRowFromDraft(withAllDay(moved, false))).toMatchObject({ is_all_day: false, start_date: "2026-03-12", end_date: "2026-03-12" });
});
