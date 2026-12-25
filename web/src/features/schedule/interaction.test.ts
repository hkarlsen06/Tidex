import { describe, expect, test } from "bun:test";
import { slotContent } from "./interaction";

describe("the control slot", () => {
  test("a select mode with no dates asks for dates, one date gets the day actions, several get delete", () => {
    expect(slotContent({ kind: "selecting", dates: [] }, true)).toEqual({ kind: "choose-dates" });
    expect(slotContent({ kind: "selecting", dates: ["2026-12-08"] }, true)).toEqual({ kind: "day", date: "2026-12-08" });
    expect(slotContent({ kind: "selecting", dates: ["2026-12-08", "2026-12-09"] }, true)).toEqual({ kind: "days", count: 2 });
  });
});
