import { describe, expect, test } from "bun:test";
import { linkDates, linkedDays, parseAddSearch, parseScheduleSearch } from "./linkSearch";

describe("push links", () => {
  test("a reminder's search keeps its date, shift and highlight", () => {
    expect(parseScheduleSearch({ dates: "2026-02-01", shiftIds: "s1", action: "highlight" })).toEqual({ dates: ["2026-02-01"], shiftIds: ["s1"], action: "highlight" });
  });

  test("dates come out sorted and unique, and anything that is not a date is dropped", () => {
    expect(linkDates("2026-01-03, 2025-12-31,2026-01-03,tomorrow,2026-1-3")).toEqual(["2025-12-31", "2026-01-03"]);
    expect(linkDates(["2026-01-03", 5, "2026-01-02"])).toEqual(["2026-01-02", "2026-01-03"]);
  });

  test("a date that doesn't exist, or that no calendar can draw, is dropped", () => {
    expect(linkDates("2026-13-45,2026-02-30,9999-12-31,0000-00-00,2026-02-28")).toEqual(["2026-02-28"]);
    expect(parseAddSearch({ date: "2026-13-45" })).toEqual({});
  });

  test("a link with nothing usable opens plain Schedule", () => {
    expect(parseScheduleSearch({ dates: "soon", shiftIds: "", action: "open" })).toEqual({});
  });
});

describe("where a link opens", () => {
  const stored = [
    { id: "a", shift_date: "2026-03-10" },
    { id: "b", shift_date: "2026-01-05" },
  ];
  // Mondays from 2026-01-05, but not 2026-04-13.
  const pattern = "0f6c1a52-6d0b-4c4f-9a43-3b1d2e8f7a10";
  const patterns = [{ id: pattern, repeat_interval_weeks: 0, selected_days: { "1": "2026-01-05" }, end_condition: null, exclusions: ["2026-04-13"] }];

  test("a link naming only shifts opens on the days the viewer has them", () => {
    expect(linkedDays({ shiftIds: ["a", "b"] }, stored, patterns)).toEqual(["2026-01-05", "2026-03-10"]);
    expect(linkedDays({ shiftIds: [`virtual-${pattern}-2026-04-06`] }, stored, patterns)).toEqual(["2026-04-06"]);
  });

  test("an occurrence the viewer's patterns don't have names no day, so it can't send a link to the wrong month", () => {
    const unknown = "virtual-7d1e0c3b-2a4f-4b8e-9c6d-5e4f3a2b1c0d-2026-01-12";
    expect(linkedDays({ shiftIds: [unknown, "a"] }, stored, patterns)).toEqual(["2026-03-10"]);
    // A Tuesday, a skipped Monday, and a Monday before the pattern starts.
    for (const date of ["2026-04-07", "2026-04-13", "2025-12-29"]) {
      expect(linkedDays({ shiftIds: [`virtual-${pattern}-${date}`, "a"] }, stored, patterns)).toEqual(["2026-03-10"]);
    }
    expect(linkedDays({ shiftIds: [unknown] }, stored, patterns)).toEqual([]);
  });

  test("a link's own dates come first, a shift-only link waits for the shifts and patterns, and an unknown shift names no day", () => {
    expect(linkedDays({ dates: ["2026-02-01"], shiftIds: ["a"] }, stored, patterns)).toEqual(["2026-02-01"]);
    expect(linkedDays({ shiftIds: ["a"] }, undefined, patterns)).toBeUndefined();
    expect(linkedDays({ shiftIds: ["a"] }, stored, undefined)).toBeUndefined();
    expect(linkedDays({ shiftIds: ["gone"] }, stored, patterns)).toEqual([]);
    expect(linkedDays({}, stored, patterns)).toEqual([]);
  });

  test("an Add link keeps its mode beside its date, in the spellings the app takes", () => {
    expect(parseAddSearch({ mode: "events", date: "2026-12-10" })).toEqual({ mode: "events", date: "2026-12-10" });
    expect(parseAddSearch({ mode: "Private-Event" })).toEqual({ mode: "events" });
    expect(parseAddSearch({ mode: "gjentakende vakt", date: "soon" })).toEqual({ mode: "recurring" });
    expect(parseAddSearch({ mode: "toString", date: "2026-12-10" })).toEqual({ date: "2026-12-10" });
  });
});
