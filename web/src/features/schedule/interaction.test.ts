import { describe, expect, test } from "bun:test";
import type { PricedShift } from "@/features/shifts/pricing";
import { IDLE, slotContent } from "./interaction";

const source = {} as PricedShift;

describe("the control slot", () => {
  test("idle shows the Times and Earnings switch only while the calendar shows", () => {
    expect(slotContent(IDLE, true)).toEqual({ kind: "cell-mode" });
    expect(slotContent(IDLE, false)).toEqual({ kind: "none" });
  });

  test("a select mode with no dates asks for dates, one date gets the day actions, several get delete", () => {
    expect(slotContent({ kind: "selecting", dates: [] }, true)).toEqual({ kind: "choose-dates" });
    expect(slotContent({ kind: "selecting", dates: ["2026-12-08"] }, true)).toEqual({ kind: "day", date: "2026-12-08" });
    expect(slotContent({ kind: "selecting", dates: ["2026-12-08", "2026-12-09"] }, true)).toEqual({ kind: "days", count: 2 });
  });

  test("copy counts its targets and move has none", () => {
    expect(slotContent({ kind: "copying", source, targets: ["2026-12-08"] }, true)).toEqual({ kind: "copy", targets: 1 });
    expect(slotContent({ kind: "moving", source }, false)).toEqual({ kind: "move" });
  });
});
