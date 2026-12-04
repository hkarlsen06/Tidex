import { describe, expect, test } from "bun:test";
import {
  type ReminderEvent,
  type ReminderInput,
  type ReminderRecurring,
  type ReminderShift,
  reminderMessage,
  remindersInWindow,
} from "../convex/lib/webReminders";
import { webRouteForDeepLink, webRouteForPush } from "../convex/lib/webRoutes";

// Which shift and event reminders a browser gets, checked against what
// ShiftReminderPlanner and EventReminderPlanner schedule on an iPhone in the same zone.

const OSLO = "Europe/Oslo";
const ms = (iso: string) => Date.parse(iso);
const iso = (n: number) => new Date(n).toISOString();
const OLD = "2026-11-01T00:00:00.000Z";

const shift = (o: Partial<ReminderShift> & Pick<ReminderShift, "shift_date">): ReminderShift => ({
  id: `shift-${o.shift_date}`,
  start_time: "09:00",
  end_time: "17:00",
  updated_at: OLD,
  ...o,
});

const event = (o: Partial<ReminderEvent> & Pick<ReminderEvent, "id" | "start_date">): ReminderEvent => ({
  end_date: o.start_date,
  is_all_day: false,
  note: "Dentist",
  updated_at: OLD,
  ...o,
});

function input(o: Partial<ReminderInput> = {}): ReminderInput {
  return {
    timeZone: OSLO,
    prefs: { shift_reminders_enabled: true, shift_reminder_minutes_array: [300], updated_at: OLD },
    shifts: [],
    recurring: [],
    events: [],
    subscribedAt: ms(OLD),
    ...o,
  };
}

/** Every reminder in (from, to], scheduled ahead of time as iOS would at `from`. */
function plan(i: ReminderInput, from: string, to: string) {
  return remindersInWindow(i, { from: ms(from), to: ms(to), now: ms(from) }).map((r) => ({
    kind: r.kind,
    item: r.item_id,
    offset: r.offset_minutes,
    at: iso(r.fire_at),
  }));
}

describe("shift reminders", () => {
  test("a 1-day reminder across the spring DST change fires 24 real hours before, at 08:00 the day before", () => {
    const i = input({
      prefs: { shift_reminders_enabled: true, shift_reminder_minutes_array: [300, 1440], updated_at: OLD },
      shifts: [shift({ shift_date: "2027-03-28" })],
    });
    expect(plan(i, "2027-03-26T00:00:00Z", "2027-03-29T00:00:00Z")).toEqual([
      // 09:00 CEST is 07:00Z. Minus 24 h is 07:00Z the day before, 08:00 CET on the wall clock.
      { kind: "shift", item: "shift-2027-03-28", offset: 1440, at: "2027-03-27T07:00:00.000Z" },
      // Five hours before, after the clocks went forward: 04:00 CEST.
      { kind: "shift", item: "shift-2027-03-28", offset: 300, at: "2027-03-28T02:00:00.000Z" },
    ]);
    const [dayBefore, sameDay] = remindersInWindow(i, { from: ms("2027-03-26T00:00:00Z"), to: ms("2027-03-29T00:00:00Z"), now: 0 });
    expect(reminderMessage(dayBefore!, "en", OSLO)).toMatchObject({ title: "1 day until next shift", body: "Tomorrow at 09:00-17:00" });
    expect(reminderMessage(sameDay!, "nb-NO", OSLO)).toMatchObject({ title: "5 timer til neste vakt", body: "I dag kl. 09:00-17:00" });
  });

  test("autumn DST: wall-clock times stay put on the day the clocks go back", () => {
    const i = input({ shifts: [shift({ shift_date: "2026-10-25", start_time: "12:00" })] });
    // 12:00 CET is 11:00Z; five hours earlier is 06:00Z, 07:00 CET.
    expect(plan(i, "2026-10-24T00:00:00Z", "2026-10-26T00:00:00Z")).toEqual([
      { kind: "shift", item: "shift-2026-10-25", offset: 300, at: "2026-10-25T06:00:00.000Z" },
    ]);
  });

  test("cross-midnight shifts remind before their start, and the text shows both times", () => {
    const i = input({
      prefs: { shift_reminders_enabled: true, shift_reminder_minutes_array: [60], updated_at: OLD },
      shifts: [shift({ shift_date: "2026-12-10", start_time: "22:00:00", end_time: "06:00:00" })],
      recurring: [recurring({ start_time: "23:30:00+00", end_time: "07:00:00+00", exclusions: ["2026-12-17"] })],
    });
    expect(plan(i, "2026-12-10T00:00:00Z", "2026-12-19T00:00:00Z")).toEqual([
      { kind: "shift", item: "shift-2026-12-10", offset: 60, at: "2026-12-10T20:00:00.000Z" },
      { kind: "shift", item: "virtual-r1-2026-12-10", offset: 60, at: "2026-12-10T21:30:00.000Z" },
    ]);
    const [oneOff, occurrence] = remindersInWindow(i, { from: ms("2026-12-10T00:00:00Z"), to: ms("2026-12-11T00:00:00Z"), now: 0 });
    expect(reminderMessage(oneOff!, "en", OSLO)).toEqual({
      title: "1 hour until next shift",
      body: "Today at 22:00-06:00",
      tag: "shift-reminder:shift-2026-12-10:60",
      url: "/schedule?dates=2026-12-10&shiftIds=shift-2026-12-10&action=highlight",
      id: `shift:shift-2026-12-10:2026-12-10:60:${ms("2026-12-10T20:00:00Z")}`,
    });
    expect(reminderMessage(occurrence!, "nb", OSLO).body).toBe("I dag kl. 23:30-07:00");
  });

  test("a reminder that fires just after midnight belongs to the shift on the previous date", () => {
    const i = input({
      prefs: { shift_reminders_enabled: true, shift_reminder_minutes_array: [0], updated_at: OLD },
      shifts: [shift({ shift_date: "2026-12-10", start_time: "23:59" })],
    });
    expect(plan(i, "2026-12-10T22:50:00Z", "2026-12-10T23:00:00Z")).toEqual([
      { kind: "shift", item: "shift-2026-12-10", offset: 0, at: "2026-12-10T22:59:00.000Z" },
    ]);
  });

  test("turned off, or no times, means no shift reminders; a missing row means iOS's 5 hours", () => {
    const shifts = [shift({ shift_date: "2026-12-10" })];
    const window = ["2026-12-09T00:00:00Z", "2026-12-11T00:00:00Z"] as const;
    expect(plan(input({ shifts, prefs: { shift_reminders_enabled: false, shift_reminder_minutes_array: [300], updated_at: OLD } }), ...window)).toEqual([]);
    expect(plan(input({ shifts, prefs: { shift_reminders_enabled: true, shift_reminder_minutes_array: [], updated_at: OLD } }), ...window)).toEqual([]);
    expect(plan(input({ shifts, prefs: null }), ...window)).toEqual([
      { kind: "shift", item: "shift-2026-12-10", offset: 300, at: "2026-12-10T03:00:00.000Z" },
    ]);
    expect(plan(input({ shifts, prefs: { shift_reminders_enabled: true, updated_at: OLD } }), ...window)).toHaveLength(1);
  });

  test("15 to 30 days out, only the shortest reminder is kept, as iOS's reduced coverage does", () => {
    const shifts = [shift({ shift_date: "2027-01-05" })];
    const prefsWith = (minutes: number[]) => ({ shift_reminders_enabled: true, shift_reminder_minutes_array: minutes, updated_at: OLD });
    // 24 days before: the shift is 24 days away when it would fire, so iOS never schedules it.
    expect(plan(input({ shifts, prefs: prefsWith([60, 24 * 1440]) }), "2026-12-12T07:00:00Z", "2026-12-12T09:00:00Z")).toEqual([]);
    // 14 days before is still in full coverage.
    expect(plan(input({ shifts, prefs: prefsWith([60, 14 * 1440]) }), "2026-12-22T07:00:00Z", "2026-12-22T09:00:00Z")).toEqual([
      { kind: "shift", item: "shift-2027-01-05", offset: 14 * 1440, at: "2026-12-22T08:00:00.000Z" },
    ]);
  });

  test("a reminder whose time passed before the shift was saved is not sent late", () => {
    const fire = "2026-12-10T03:00:00.000Z";
    const window = { from: ms("2026-12-10T02:56:00Z"), to: ms("2026-12-10T03:06:00Z"), now: ms("2026-12-10T03:01:00Z") };
    const before = input({ shifts: [shift({ shift_date: "2026-12-10", updated_at: "2026-12-10T02:58:00.000Z" })] });
    const after = input({ shifts: [shift({ shift_date: "2026-12-10", updated_at: "2026-12-10T03:00:30.000Z" })] });
    const subscribedLate = input({ shifts: [shift({ shift_date: "2026-12-10" })], subscribedAt: ms("2026-12-10T03:00:30Z") });
    expect(remindersInWindow(before, window).map((r) => iso(r.fire_at))).toEqual([fire]);
    expect(remindersInWindow(after, window)).toEqual([]);
    expect(remindersInWindow(subscribedLate, window)).toEqual([]);
  });

  test("a reminder two days out names the weekday, in the account's language", () => {
    const i = input({
      prefs: { shift_reminders_enabled: true, shift_reminder_minutes_array: [2880, 90, 1], updated_at: OLD },
      shifts: [shift({ shift_date: "2026-12-14" })],
    });
    const all = remindersInWindow(i, { from: ms("2026-12-11T00:00:00Z"), to: ms("2026-12-15T00:00:00Z"), now: 0 });
    expect(all.map((r) => r.offset_minutes)).toEqual([2880, 90, 1]);
    expect(reminderMessage(all[0]!, "en-US", OSLO)).toMatchObject({ title: "2 days until next shift", body: "Monday, December 14 at 09:00-17:00" });
    expect(reminderMessage(all[0]!, "nb", OSLO)).toMatchObject({ title: "2 dager til neste vakt", body: "Mandag 14. desember kl. 09:00-17:00" });
    expect(reminderMessage(all[1]!, "nb", OSLO).title).toBe("1 t 30 min til neste vakt");
    expect(reminderMessage(all[1]!, "de-DE", OSLO).title).toBe("1 h 30 min until next shift");
    expect(reminderMessage(all[2]!, "en", OSLO).title).toBe("1 minute until next shift");
  });
});

function recurring(o: Partial<ReminderRecurring>): ReminderRecurring {
  return {
    id: "r1",
    user_id: "u",
    job_id: "j",
    start_time: "09:00:00+00",
    end_time: "17:00:00+00",
    // Thursdays from 3 December 2026, every week.
    repeat_interval_weeks: 0,
    selected_days: { "4": "2026-12-03" },
    end_condition: null,
    exclusions: null,
    updated_at: OLD,
    ...o,
  };
}

describe("event reminders", () => {
  test("all-day events remind relative to their anchor time", () => {
    const i = input({
      prefs: { shift_reminders_enabled: false, updated_at: OLD },
      events: [
        event({ id: "e1", start_date: "2026-12-15", is_all_day: true, notification_anchor_time: "08:00", notification_minutes_array: [0, 1440] }),
        event({ id: "no-anchor", start_date: "2026-12-15", is_all_day: true, notification_minutes_array: [0] }),
      ],
    });
    const all = remindersInWindow(i, { from: ms("2026-12-13T00:00:00Z"), to: ms("2026-12-16T00:00:00Z"), now: 0 });
    expect(all.map((r) => [r.item_id, r.offset_minutes, iso(r.fire_at)])).toEqual([
      ["e1", 1440, "2026-12-14T07:00:00.000Z"],
      ["e1", 0, "2026-12-15T07:00:00.000Z"],
    ]);
    expect(reminderMessage(all[0]!, "en", OSLO)).toEqual({
      title: "Dentist",
      body: "Tomorrow • 08:00",
      tag: "event-reminder:e1:1440",
      url: "/",
      id: `event:e1:2026-12-15:1440:${ms("2026-12-14T07:00:00Z")}`,
    });
    expect(reminderMessage(all[1]!, "nb", OSLO).body).toBe("I dag • 08:00");
  });

  test("an all-day event still running gets reminders; ended and unset ones don't", () => {
    const i = input({
      events: [
        // Several days: until the end of its last day it hasn't passed.
        event({ id: "trip", start_date: "2026-12-15", end_date: "2026-12-18", is_all_day: true, notification_anchor_time: "18:00", notification_minutes_array: [0] }),
        event({ id: "timed", start_date: "2026-12-15", start_time: "12:00:00", end_time: "13:00:00", notification_minutes_array: [30, 30, -5] }),
        event({ id: "none", start_date: "2026-12-15", start_time: "12:00" }),
        event({ id: "past", start_date: "2026-12-14", start_time: "23:00", end_time: "23:30", notification_minutes_array: [0] }),
      ],
    });
    expect(plan(i, "2026-12-15T00:00:00Z", "2026-12-16T00:00:00Z")).toEqual([
      { kind: "event", item: "timed", offset: 30, at: "2026-12-15T10:30:00.000Z" },
      { kind: "event", item: "trip", offset: 0, at: "2026-12-15T17:00:00.000Z" },
    ]);
  });

  test("event reminders don't depend on the shift reminder setting", () => {
    const i = input({
      prefs: { shift_reminders_enabled: false, updated_at: OLD },
      shifts: [shift({ shift_date: "2026-12-15" })],
      events: [event({ id: "e", start_date: "2026-12-15", start_time: "10:00", notification_minutes_array: [15] })],
    });
    expect(plan(i, "2026-12-15T00:00:00Z", "2026-12-16T00:00:00Z").map((r) => r.kind)).toEqual(["event"]);
  });
});

describe("web routes for pushes", () => {
  test("each notification type opens the screen iOS opens", () => {
    expect(webRouteForPush("thread_message", { thread_id: "t1", message_id: "m" })).toBe("/friends/chat/t1");
    expect(webRouteForPush("thread_typing", {})).toBe("/");
    expect(webRouteForPush("share_started", { owner_id: "o1" })).toBe("/friends/o1");
    expect(
      webRouteForPush("shared_shift_added", {
        owner_id: "o1",
        shift_dates: ["2026-12-01"],
        changes: [
          { shift_id: "a", date: "2026-12-02", op: "add" },
          { shift_id: "b", date: "2026-12-02", op: "delete" },
          { shift_id: "c", date: "2026-12-03", op: "add" },
        ],
      }),
    ).toBe("/friends/o1?dates=2026-12-02%2C2026-12-03");
    expect(webRouteForPush("shared_shift_added", { owner_id: "o1", shift_dates: "2026-12-01, 2026-12-04" })).toBe(
      "/friends/o1?dates=2026-12-01%2C2026-12-04",
    );
    expect(webRouteForPush("feedback_responded", {})).toBe("/settings/feedback");
    expect(webRouteForPush("feedback_submitted", {})).toBe("/settings/admin/feedback");
    expect(webRouteForPush("abuse_report_submitted", { deeplink: "tidex://admin?tab=reports&reportId=r9" })).toBe(
      "/settings/admin/reports?reportId=r9",
    );
    expect(webRouteForPush("admin_broadcast", { deeplink: "https://evil.example/x" })).toBe("/");
    expect(webRouteForPush("admin_new_signup", { new_user_id: "x" })).toBe("/");
  });

  test("tidex:// links map onto the web routes", () => {
    expect(webRouteForDeepLink("tidex://sharing?user=o1&dates=2026-12-01,2026-12-02")).toBe("/friends/o1?dates=2026-12-01%2C2026-12-02");
    expect(webRouteForDeepLink("tidex://sharing/manage?highlight=u2")).toBe("/friends?highlight=u2");
    expect(webRouteForDeepLink("tidex://shifts?dates=2026-12-01&shift_id=s1&action=highlight")).toBe(
      "/schedule?dates=2026-12-01&shiftIds=s1&action=highlight",
    );
    expect(webRouteForDeepLink("tidex://add-shift?mode=event&date=2026-12-01")).toBe("/add?mode=event&date=2026-12-01");
    expect(webRouteForDeepLink("tidex://settings/notifications")).toBe("/settings/notifications");
    expect(webRouteForDeepLink("tidex://settings?destination=Calendar-Sync")).toBe("/settings/calendar-sync");
    expect(webRouteForDeepLink("tidex://settings?page=pay&jobId=j1")).toBe("/settings/jobs/j1");
    expect(webRouteForDeepLink("tidex://settings?tab=wages")).toBe("/settings/jobs");
    expect(webRouteForDeepLink("tidex://settings/unknown")).toBe("/settings");
    expect(webRouteForDeepLink("tidex://invite/0B8A0E1C-7E35-4C6B-9F4C-6C1B0F1C2D3E")).toBe("/invite/0b8a0e1c-7e35-4c6b-9f4c-6c1b0f1c2d3e");
    expect(webRouteForDeepLink("tidex://invite/not-a-uuid")).toBeNull();
    expect(webRouteForDeepLink("tidex://unknown")).toBeNull();
  });
});
