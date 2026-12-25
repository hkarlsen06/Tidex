import { describe, expect, test } from "bun:test";
import { type FriendShift, intervalOf, isoWeek, selectPreview, shiftsInRange, timeControl, viewerDated, visibleRange } from "./schedule";

const OSLO = "Europe/Oslo";
const NEW_YORK = "America/New_York";

const shift = (shiftDate: string, startTime: string, endTime: string, id = `${shiftDate}-${startTime}`): FriendShift => ({
  id,
  shiftDate,
  startTime,
  endTime,
  jobId: null,
  recurringId: null,
  pay: null,
});
const iso = (ms: number) => new Date(ms).toISOString();

describe("a shift's instants in the owner's zone", () => {
  test("winter and summer offsets", () => {
    expect(iso(intervalOf(shift("2026-01-15", "09:00", "17:00"), OSLO)!.start)).toBe("2026-01-15T08:00:00.000Z");
    expect(iso(intervalOf(shift("2026-07-15", "09:00", "17:00"), OSLO)!.start)).toBe("2026-07-15T07:00:00.000Z");
  });

  test("a start in the hour the clocks repeat is the first one", () => {
    expect(iso(intervalOf(shift("2026-10-25", "02:30", "08:00"), OSLO)!.start)).toBe("2026-10-25T00:30:00.000Z");
  });

  test("an end at or before the start is the next morning", () => {
    const night = intervalOf(shift("2026-03-10", "22:00", "06:00"), OSLO)!;
    expect(iso(night.end)).toBe("2026-03-11T05:00:00.000Z");
    const day = intervalOf(shift("2026-03-10", "08:00", "08:00"), OSLO)!;
    expect((day.end - day.start) / 3_600_000).toBe(24);
  });

  test("a night across the spring DST change is one hour shorter", () => {
    // Oslo moves from 02:00 to 03:00 on 29 March 2026.
    const night = intervalOf(shift("2026-03-28", "22:00", "06:00"), OSLO)!;
    expect((night.end - night.start) / 3_600_000).toBe(7);
  });

  test("an unknown zone or a bad clock gives no interval", () => {
    expect(intervalOf(shift("2026-01-15", "09:00", "17:00"), "CET")).toBeNull();
    expect(intervalOf(shift("2026-01-15", "09:00", "17:00"), null)).toBeNull();
    expect(intervalOf(shift("2026-01-15", "25:00", "17:00"), OSLO)).toBeNull();
  });
});

describe("re-dating to the viewer's clock", () => {
  test("an Oslo morning shift is the previous evening in New York", () => {
    const [moved] = viewerDated([shift("2026-01-15", "02:00", "10:00")], OSLO, NEW_YORK, "2026-01-01", "2026-01-31");
    expect([moved.shiftDate, moved.startTime, moved.endTime]).toEqual(["2026-01-14", "20:00", "04:00"]);
  });

  test("a shift that ends at the viewer's midnight ends at 24:00", () => {
    const [moved] = viewerDated([shift("2026-01-16", "00:00", "06:00")], OSLO, NEW_YORK, "2026-01-01", "2026-01-31");
    expect([moved.shiftDate, moved.startTime, moved.endTime]).toEqual(["2026-01-15", "18:00", "24:00"]);
  });

  test("a shift that moves out of the visible range is dropped", () => {
    expect(viewerDated([shift("2026-02-01", "02:00", "10:00")], OSLO, NEW_YORK, "2026-02-01", "2026-02-28")).toEqual([]);
  });

  test("the choice is offered only when the clocks differ", () => {
    const now = Date.parse("2026-01-15T12:00:00Z");
    const shifts = [shift("2026-01-16", "09:00", "17:00")];
    expect(timeControl(shifts, OSLO, OSLO, now)).toBe("none");
    expect(timeControl(shifts, OSLO, NEW_YORK, now)).toBe("choice");
    expect(timeControl(shifts, null, OSLO, now)).toBe("unknownZone");
  });
});

describe("the card's preview shift", () => {
  const shifts = [shift("2026-01-10", "09:00", "17:00"), shift("2026-01-15", "09:00", "17:00"), shift("2026-01-20", "09:00", "17:00")];

  test("the active shift, else the next, else the latest past one", () => {
    expect(selectPreview(shifts, OSLO, Date.parse("2026-01-15T10:00:00Z"))?.shift.shiftDate).toBe("2026-01-15");
    expect(selectPreview(shifts, OSLO, Date.parse("2026-01-16T10:00:00Z"))?.shift.shiftDate).toBe("2026-01-20");
    expect(selectPreview(shifts, OSLO, Date.parse("2026-02-01T10:00:00Z"))?.shift.shiftDate).toBe("2026-01-20");
  });
});

describe("recurring occurrences", () => {
  const payload = {
    owner_time_zone: OSLO,
    show_earnings: false,
    settings: { user_id: "owner" },
    shifts: [],
    snapshots: [],
    jobs: [],
    recurring_shifts: [
      {
        id: "r1",
        user_id: "owner",
        job_id: "j1",
        start_time: "08:00:00+00",
        end_time: "12:00:00+00",
        repeat_interval_weeks: 1,
        // Mondays every second week from 5 January, skipping 2 February.
        selected_days: { "1": "2026-01-05" },
        end_condition: null,
        exclusions: ["2026-02-02"],
        date_specific_pause_windows: null,
        date_specific_supplements: null,
      },
    ],
  } as unknown as Parameters<typeof shiftsInRange>[0];

  test("every second week from the anchor, without exclusions, across months", () => {
    const dates = shiftsInRange(payload, "2026-01-01", "2026-02-28").map((s) => s.shiftDate);
    expect(dates).toEqual(["2026-01-05", "2026-01-19", "2026-02-16"]);
    const [first] = shiftsInRange(payload, "2026-01-01", "2026-01-10");
    expect([first.id, first.startTime, first.endTime]).toEqual(["virtual-r1-2026-01-05", "08:00", "12:00"]);
  });
});

describe("calendar weeks", () => {
  test("ISO week numbers at the turn of the year", () => {
    expect(isoWeek("2026-01-01")).toEqual({ year: 2026, week: 1 });
    expect(isoWeek("2027-01-01")).toEqual({ year: 2026, week: 53 });
    expect(isoWeek("2024-12-30")).toEqual({ year: 2025, week: 1 });
  });

  test("the month grid runs Monday to Sunday", () => {
    expect(visibleRange(2026, 12)).toEqual({ start: "2026-11-30", end: "2027-01-03" });
  });
});
