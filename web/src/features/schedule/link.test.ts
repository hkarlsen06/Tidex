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

  test("a link with nothing usable opens plain Schedule", () => {
    expect(parseScheduleSearch({ dates: "soon", shiftIds: "", action: "open" })).toEqual({});
  });
});

describe("where a link opens", () => {
  const stored = [
    { id: "a", shift_date: "2026-03-10" },
    { id: "b", shift_date: "2026-01-05" },
  ];

  test("a link naming only shifts opens on the days the viewer has them", () => {
    expect(linkedDays({ shiftIds: ["a", "b"] }, stored)).toEqual(["2026-01-05", "2026-03-10"]);
    // A recurring occurrence's id carries its date.
    expect(linkedDays({ shiftIds: ["virtual-0f6c1a52-6d0b-4c4f-9a43-3b1d2e8f7a10-2026-04-06"] }, stored)).toEqual(["2026-04-06"]);
  });

  test("a link's own dates come first, a shift-only link waits for the shifts, and an unknown shift names no day", () => {
    expect(linkedDays({ dates: ["2026-02-01"], shiftIds: ["a"] }, stored)).toEqual(["2026-02-01"]);
    expect(linkedDays({ shiftIds: ["a"] }, undefined)).toBeUndefined();
    expect(linkedDays({ shiftIds: ["gone"] }, stored)).toEqual([]);
    expect(linkedDays({}, stored)).toEqual([]);
  });

  test("an Add link keeps its mode beside its date, in the spellings the app takes", () => {
    expect(parseAddSearch({ mode: "events", date: "2026-12-10" })).toEqual({ mode: "events", date: "2026-12-10" });
    expect(parseAddSearch({ mode: "Private-Event" })).toEqual({ mode: "events" });
    expect(parseAddSearch({ mode: "gjentakende vakt", date: "soon" })).toEqual({ mode: "recurring" });
    expect(parseAddSearch({ mode: "toString", date: "2026-12-10" })).toEqual({ date: "2026-12-10" });
  });
});
