import { describe, expect, test } from "bun:test";
import { linkDates, parseScheduleSearch } from "./linkSearch";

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
