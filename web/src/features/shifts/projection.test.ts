import { describe, expect, test } from "bun:test";
import { conflictingDates, normalizeEndCondition, previewRecurring, projectDates, toggleAnchor } from "./projection";

// 2026-12-07 is a Monday.
const everySecondMonday = { selectedDays: { "1": "2026-12-07" }, interval: 1, endCondition: null } as const;

describe("projecting a pattern", () => {
  test("every second week skips the weeks in between", () => {
    const dates = projectDates({ ...everySecondMonday, endCondition: { type: "months", value: 2 } });
    expect(dates).toEqual(["2026-12-07", "2026-12-21", "2027-01-04", "2027-01-18", "2027-02-01"]);
  });

  test("a pattern with no end is projected two years from its first anchor", () => {
    const dates = projectDates(everySecondMonday);
    expect(dates[0]).toBe("2026-12-07");
    expect(dates[dates.length - 1]).toBe("2028-12-04");
    expect(dates).toHaveLength(53);
  });

  test("an end date is inclusive and one anchor per weekday counts from its own date", () => {
    const dates = projectDates({
      selectedDays: { "1": "2026-12-07", "3": "2026-12-16" },
      interval: 0,
      endCondition: { type: "end_date", date: "2026-12-21" },
    });
    expect(dates).toEqual(["2026-12-07", "2026-12-14", "2026-12-16", "2026-12-21"]);
  });

  test("months clamp to the last day, so one month from 31 January ends 28 February", () => {
    const dates = projectDates({ selectedDays: { "6": "2026-01-31" }, interval: 0, endCondition: { type: "months", value: 1 } });
    expect(dates[dates.length - 1]).toBe("2026-02-28");
  });
});

describe("conflicts", () => {
  const slot = (date: string, start: string, end: string) => ({ date, start, end });

  test("an overlap on any job counts, and shifts that only touch do not", () => {
    const existing = [slot("2026-12-07", "16:00", "20:00"), slot("2026-12-08", "06:00", "08:00")];
    expect([...conflictingDates(["2026-12-07", "2026-12-08"], "08:00", "16:00", existing)]).toEqual([]);
    expect([...conflictingDates(["2026-12-07", "2026-12-08"], "09:00", "17:00", existing)]).toEqual(["2026-12-07"]);
    expect([...conflictingDates(["2026-12-08"], "07:00", "09:00", existing)]).toEqual(["2026-12-08"]);
  });

  test("a night shift collides with the morning after, and the other way round", () => {
    const night = [slot("2026-12-07", "22:00", "06:00")];
    expect([...conflictingDates(["2026-12-08"], "05:00", "09:00", night)]).toEqual(["2026-12-08"]);
    expect([...conflictingDates(["2026-12-06"], "20:00", "23:00", night)]).toEqual([]);
    expect([...conflictingDates(["2026-12-07"], "23:00", "07:00", night)]).toEqual(["2026-12-07"]);
    expect([...conflictingDates(["2026-12-06"], "23:00", "03:00", [slot("2026-12-07", "02:00", "04:00")])]).toEqual(["2026-12-06"]);
  });
});

describe("the recurring preview", () => {
  test("projected days that hit a saved shift or another pattern come back as the exclusions to save", () => {
    const shifts = [{ shift_date: "2026-12-21", start_time: "12:00", end_time: "14:00" }];
    const patterns = [
      {
        start_time: "07:00:00+00",
        end_time: "09:00:00+00",
        repeat_interval_weeks: 3,
        selected_days: { "1": "2027-01-04" },
        end_condition: null,
        exclusions: [],
      },
    ];
    const preview = previewRecurring({ ...everySecondMonday, endCondition: { type: "months", value: 2 } }, "08:00", "16:00", shifts, patterns);
    expect(preview.projected).toHaveLength(5);
    expect(preview.conflicts).toEqual(["2026-12-21", "2027-01-04", "2027-02-01"]);
  });

  test("a deleted shift or an excluded occurrence does not conflict", () => {
    const shifts = [{ shift_date: "2026-12-07", start_time: "08:00", end_time: "16:00", deleted_at: "2026-12-01T00:00:00Z" }];
    const patterns = [
      {
        start_time: "08:00",
        end_time: "16:00",
        repeat_interval_weeks: 0,
        selected_days: { "1": "2026-12-14" },
        end_condition: null,
        exclusions: ["2026-12-21"],
      },
    ];
    const preview = previewRecurring({ ...everySecondMonday, endCondition: { type: "months", value: 1 } }, "08:00", "16:00", shifts, patterns);
    expect(preview.conflicts).toEqual(["2027-01-04"]);
  });

  test("a night shift on the last date clashes with a saved shift early the next morning", () => {
    const lastMonday = { selectedDays: { "1": "2026-12-07" }, interval: 0, endCondition: { type: "end_date", date: "2026-12-14" } } as const;
    const shifts = [{ shift_date: "2026-12-15", start_time: "02:00", end_time: "06:00" }];
    const preview = previewRecurring(lastMonday, "22:00", "04:00", shifts, []);
    expect(preview.projected).toEqual(["2026-12-07", "2026-12-14"]);
    expect(preview.conflicts).toEqual(["2026-12-14"]);
  });
});

describe("anchors", () => {
  test("tapping a weekday again removes its anchor, a different date of that weekday replaces it", () => {
    const one = toggleAnchor({}, "2026-12-07", false);
    expect(one).toEqual({ "1": "2026-12-07" });
    expect(toggleAnchor(one, "2026-12-14", false)).toEqual({ "1": "2026-12-14" });
    expect(toggleAnchor(one, "2026-12-07", false)).toEqual({});
    expect(toggleAnchor(one, "2026-12-07", true)).toEqual(one);
  });

  test("the legacy end date field reads as the date", () => {
    expect(normalizeEndCondition({ type: "end_date", value: "2027-01-01" })).toEqual({ type: "end_date", date: "2027-01-01" });
    expect(normalizeEndCondition({ type: "weeks", value: 3 })).toBeNull();
  });
});
