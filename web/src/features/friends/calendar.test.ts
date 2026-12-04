import { describe, expect, test } from "bun:test";
import { dayMarkers, headerAmounts, monthEarnings, shiftsOverlap } from "./calendar";
import type { FriendShift } from "./schedule";

const at = (shiftDate: string, gross: number, net = gross, taxEnabled = false): FriendShift => ({
  id: `${shiftDate}-${gross}`,
  shiftDate,
  startTime: "09:00",
  endTime: "17:00",
  jobId: null,
  recurringId: null,
  pay: { gross, net, taxEnabled, tax: gross - net },
});

describe("overlap", () => {
  test("touching shifts do not overlap, shared minutes do", () => {
    expect(shiftsOverlap([{ startTime: "08:00", endTime: "12:00" }], [{ startTime: "12:00", endTime: "16:00" }])).toBe(false);
    expect(shiftsOverlap([{ startTime: "08:00", endTime: "12:01" }], [{ startTime: "12:00", endTime: "16:00" }])).toBe(true);
  });

  test("a night shift runs into the next day", () => {
    expect(shiftsOverlap([{ startTime: "22:00", endTime: "06:00" }], [{ startTime: "23:00", endTime: "23:30" }])).toBe(true);
    expect(shiftsOverlap([{ startTime: "22:00", endTime: "06:00" }], [{ startTime: "07:00", endTime: "09:00" }])).toBe(false);
  });
});

describe("markers", () => {
  const friend = new Map([["2026-12-01", [{ startTime: "09:00", endTime: "17:00" }]], ["2026-12-02", [{ startTime: "09:00", endTime: "12:00" }]]]);
  const own = new Map([["2026-12-01", [{ startTime: "16:00", endTime: "20:00" }]], ["2026-12-02", [{ startTime: "13:00", endTime: "20:00" }]], ["2026-12-03", [{ startTime: "13:00", endTime: "20:00" }]]]);

  test("marks overlap, and who works alone", () => {
    expect([...dayMarkers(friend, own, true)]).toEqual([["2026-12-01", "both"], ["2026-12-03", "you"]]);
  });

  test("a clock that differs marks no overlap, but the single-person days stay", () => {
    expect([...dayMarkers(friend, own, false)]).toEqual([["2026-12-03", "you"]]);
  });
});

describe("totals", () => {
  test("the month counts shifts by their recorded date and shows after-tax over gross", () => {
    const earnings = monthEarnings([at("2026-11-30", 500), at("2026-12-01", 1000, 800, true), at("2026-12-02", 1000, 800, true)], 2026, 12);
    expect(earnings).toEqual({ net: 1600, gross: 2000, hasTax: true });
    expect(headerAmounts(earnings)).toEqual({ primary: 1600, secondary: 2000 });
  });

  test("no pay shows no amount", () => {
    expect(headerAmounts(monthEarnings([], 2026, 12))).toEqual({ primary: null, secondary: null });
  });
});
