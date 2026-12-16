import { describe, expect, test } from "bun:test";
import { earlierHolidayRule, holidayWindow } from "./holiday";
import { combinationOf, type EditorRule, withAddsOnTop } from "./supplements";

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

describe("holiday card", () => {
  let n = 0;
  const key = () => `k${n++}`;
  const addsOnTop = (rule: EditorRule) => combinationOf(rule) === "addsOnTop";
  const boxingDay = { from: "09:00", to: "15:00" };
  const jobRule: EditorRule = { key: "job", from: "08:00", to: "20:00", rate: 55, isCustom: false };

  test("a shift that starts earlier gets its holiday supplement moved, so the shared hours are not paid twice", () => {
    const earlier = withAddsOnTop({ key: "holiday", from: "10:00", to: "15:00", percent: 100, isCustom: true }, true, key);
    expect(earlierHolidayRule(boxingDay, [jobRule, earlier], addsOnTop)).toEqual({ ...earlier, from: "09:00", to: "15:00" });
  });

  test("a job's own rule stays as it is", () => {
    const jobHoliday = withAddsOnTop({ key: "job-holiday", from: "00:00", to: "24:00", percent: 100, isCustom: false }, true, key);
    const local = withAddsOnTop({ key: "local", from: "00:00", to: "24:00", percent: 100, isCustom: true, local: true }, true, key);
    expect(earlierHolidayRule(boxingDay, [jobRule, jobHoliday, local], addsOnTop)).toBeNull();
  });

  test("the user's own New Year's Eve supplement stays, and the holiday one after midnight moves", () => {
    const newYear = { from: "00:00", to: "03:00" };
    const evening = withAddsOnTop({ key: "evening", from: "18:00", to: "24:00", percent: 100, isCustom: true }, true, key);
    const holiday = withAddsOnTop({ key: "holiday", from: "00:00", to: "02:00", percent: 100, isCustom: true }, true, key);
    expect(earlierHolidayRule(newYear, [evening], addsOnTop)).toBeNull();
    expect(earlierHolidayRule(newYear, [evening, holiday], addsOnTop)?.key).toBe("holiday");
  });
});
