import { describe, expect, test } from "bun:test";
import { completeTimeDigits, formatTimeDigits, heldTime, isPairActive, pairTimes, parseTime, timePairCounts } from "./timeInput";

describe("typing a time", () => {
  test("digits become HH:MM as they come", () => {
    expect(["0", "09", "093", "0930"].map(formatTimeDigits)).toEqual(["0", "09", "09:3", "09:30"]);
  });

  test("a partial entry completes the way the iOS field does", () => {
    const completed = (digits: string) => completeTimeDigits(digits)?.value ?? null;
    expect(completed("9")).toBe("09:00");
    expect(completed("14")).toBe("14:00");
    expect(completed("930")).toBe("09:30");
    expect(completed("143")).toBe("14:30");
    expect(completed("253")).toBe("02:53");
    expect(completed("99")).toBeNull();
  });

  test("a field holds the time its digits stand for, and none while the hour is still open", () => {
    expect(["", "0", "1", "2", "3", "9"].map(heldTime)).toEqual([null, null, null, null, "03:00", "09:00"]);
    expect(["23", "163", "1630", "2400", "99", "2560"].map(heldTime)).toEqual(["23:00", "16:30", "16:30", "00:00", null, null]);
  });

  test("24:00 is only the end of the day", () => {
    expect(parseTime("24:00")).toBe("00:00");
    expect(parseTime("24:01")).toBeNull();
    expect(parseTime("12:60")).toBeNull();
    expect(parseTime("25:00")).toBeNull();
  });
});

describe("recent time chips", () => {
  const rows = [
    { start_time: "08:00", end_time: "16:00" },
    { start_time: "22:00", end_time: "24:00" },
    { start_time: "08:00", end_time: "16:00" },
    { start_time: "22:00", end_time: "24:00" },
    { start_time: "08:00", end_time: "16:00" },
    { start_time: "10:00", end_time: "14:00" },
  ];

  test("count the pairs and put the most used first", () => {
    expect(timePairCounts(rows).map((p) => `${p.start}-${p.end}:${p.count}`)).toEqual(["08:00-16:00:3", "22:00-24:00:2", "10:00-14:00:1"]);
  });

  test("a midnight end matches the chip that stores it as 24:00", () => {
    const [pair] = timePairCounts([{ start_time: "22:00", end_time: "24:00" }]);
    const { start, end } = pairTimes(pair!);
    expect(end).toBe("00:00");
    expect(isPairActive(pair!, start, end)).toBe(true);
    expect(isPairActive(pair!, start, "23:00")).toBe(false);
  });
});
