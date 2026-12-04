import { describe, expect, test } from "bun:test";
import { holidayWindow } from "./holiday";

const holidays = new Set(["2026-12-25", "2026-12-26"]);
const isHoliday = (date: string) => holidays.has(date);

describe("holiday supplement window", () => {
  test("a shift on a holiday gets its own hours", () => {
    expect(holidayWindow({ date: "2026-12-25", start: "09:00", end: "17:00" }, isHoliday)).toEqual({ from: "09:00", to: "17:00" });
  });

  test("a shift on an ordinary day gets nothing", () => {
    expect(holidayWindow({ date: "2026-12-24", start: "09:00", end: "17:00" }, isHoliday)).toBeNull();
  });

  test("a shift ending at midnight on a holiday runs to 24:00", () => {
    expect(holidayWindow({ date: "2026-12-25", start: "12:00", end: "00:00" }, isHoliday)).toEqual({ from: "12:00", to: "24:00" });
  });

  test("a night shift that starts the evening before a holiday gets the hours after midnight", () => {
    expect(holidayWindow({ date: "2026-12-24", start: "22:00", end: "06:00" }, isHoliday)).toEqual({ from: "00:00", to: "06:00" });
  });

  test("a night shift that starts on a holiday gets the hours up to midnight", () => {
    expect(holidayWindow({ date: "2026-12-26", start: "22:00", end: "06:00" }, isHoliday)).toEqual({ from: "22:00", to: "24:00" });
  });

  test("a night shift across two holidays covers the whole day window", () => {
    expect(holidayWindow({ date: "2026-12-25", start: "22:00", end: "06:00" }, isHoliday)).toEqual({ from: "00:00", to: "24:00" });
  });

  test("a 00:00 to 00:00 shift on a holiday runs the whole day", () => {
    expect(holidayWindow({ date: "2026-12-25", start: "00:00", end: "00:00" }, isHoliday)).toEqual({ from: "00:00", to: "24:00" });
  });
});
