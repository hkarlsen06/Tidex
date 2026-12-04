import { describe, expect, test } from "bun:test";
import { dayMarkers, earningsOf, headerAmounts, monthEarnings, selectionEarnings } from "./calendar";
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
  const overlaps = (friend: { startTime: string; endTime: string }, own: { startTime: string; endTime: string }) =>
    dayMarkers(new Map([["2026-12-01", [friend]]]), new Map([["2026-12-01", [own]]]), true).get("2026-12-01") === "both";

  test("touching shifts do not overlap, shared minutes do", () => {
    expect(overlaps({ startTime: "08:00", endTime: "12:00" }, { startTime: "12:00", endTime: "16:00" })).toBe(false);
    expect(overlaps({ startTime: "08:00", endTime: "12:01" }, { startTime: "12:00", endTime: "16:00" })).toBe(true);
  });

  test("a night shift runs into the next day", () => {
    expect(overlaps({ startTime: "22:00", endTime: "06:00" }, { startTime: "23:00", endTime: "23:30" })).toBe(true);
    expect(overlaps({ startTime: "22:00", endTime: "06:00" }, { startTime: "07:00", endTime: "09:00" })).toBe(false);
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

  const sorted = (markers: Map<string, string>) => [...markers].sort(([a], [b]) => a.localeCompare(b));

  test("a night shift that runs into the other person's next-day shift marks the day they share", () => {
    const night = new Map([["2026-12-07", [{ startTime: "22:00", endTime: "03:00" }]]]);
    const morning = new Map([["2026-12-08", [{ startTime: "02:00", endTime: "04:00" }]]]);
    expect(sorted(dayMarkers(morning, night, true))).toEqual([["2026-12-07", "you"], ["2026-12-08", "both"]]);
    expect(sorted(dayMarkers(night, morning, true))).toEqual([["2026-12-07", "friend"], ["2026-12-08", "both"]]);
  });

  test("a night shift that ends as the next-day shift starts marks no overlap", () => {
    const night = new Map([["2026-12-07", [{ startTime: "22:00", endTime: "03:00" }]]]);
    const morning = new Map([["2026-12-08", [{ startTime: "03:00", endTime: "04:00" }]]]);
    expect(sorted(dayMarkers(morning, night, true))).toEqual([["2026-12-07", "you"], ["2026-12-08", "friend"]]);
  });
});

describe("totals", () => {
  const nok = () => "NOK";

  test("the month counts shifts by their recorded date and shows after-tax over gross", () => {
    const earnings = monthEarnings([at("2026-11-30", 500), at("2026-12-01", 1000, 800, true), at("2026-12-02", 1000, 800, true)], 2026, 12, nok);
    expect(earnings).toEqual([{ currency: "NOK", net: 1600, gross: 2000, hasTax: true }]);
    expect(headerAmounts(earnings)).toEqual({ primary: [{ currency: "NOK", amount: 1600 }], secondary: [{ currency: "NOK", amount: 2000 }] });
  });

  test("no pay shows no amount", () => {
    expect(headerAmounts(monthEarnings([], 2026, 12, nok))).toEqual({ primary: null, secondary: null });
  });

  test("jobs in different currencies keep separate totals", () => {
    const euro = { ...at("2026-12-02", 100), jobId: "eu" };
    const currencyOf = (shift: FriendShift) => (shift.jobId === "eu" ? "EUR" : "NOK");
    const byDate = new Map([["2026-12-01", [at("2026-12-01", 1000)]], ["2026-12-02", [euro]]]);
    expect(selectionEarnings(byDate, ["2026-12-01", "2026-12-02"], currencyOf)).toEqual([
      { currency: "NOK", net: 1000, gross: 1000, hasTax: false },
      { currency: "EUR", net: 100, gross: 100, hasTax: false },
    ]);
    expect(headerAmounts(earningsOf([at("2026-12-01", 1000), euro], currencyOf)).primary).toEqual([
      { currency: "NOK", amount: 1000 },
      { currency: "EUR", amount: 100 },
    ]);
  });
});
