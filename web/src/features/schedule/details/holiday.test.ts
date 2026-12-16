import { describe, expect, test } from "bun:test";
import { computeShift, type ShiftRow, type WageSnapshot } from "@payroll";
import { earlierHolidayRule, holidayDraftRule, holidayWindow } from "./holiday";
import { type EditorRule, supplementsToSave, withAddsOnTop } from "./supplements";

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
  const jobRule: EditorRule = { key: "job", from: "08:00", to: "20:00", rate: 55, isCustom: false };

  /** Supplement pay for a shift saved with these rules, at 200 an hour with no break. */
  function supplementPay(date: string, start: string, end: string, rules: EditorRule[]) {
    const custom = supplementsToSave({ visible: rules, hidden: [], hadCustom: true, modified: true, tariffApplicable: [] });
    const shift = { id: "s", user_id: "u", job_id: "j", shift_date: date, start_time: start, end_time: end, custom_supplements: custom } as ShiftRow;
    const snapshot = { hourly_wage: 200, supplements: { rules: [] }, break_enabled: false } as unknown as WageSnapshot;
    return computeShift(shift, {}, [], snapshot).supplementPay;
  }

  test("a shift that starts earlier gets its holiday supplement moved, so the shared hours are not paid twice", () => {
    const earlier = holidayDraftRule({ from: "10:00", to: "15:00" }, "holiday");
    const moved = earlierHolidayRule({ from: "09:00", to: "15:00" }, null, [jobRule, earlier]);
    expect(moved?.key).toBe("holiday");
    expect(supplementPay("2026-12-26", "09:00", "15:00", [jobRule, moved!])).toBe(6 * 55 + 6 * 200);
    // Two holiday rules from the card still pay their shared hours once.
    const again = holidayDraftRule({ from: "09:00", to: "15:00" }, "again");
    expect(supplementPay("2026-12-26", "09:00", "15:00", [jobRule, earlier, again])).toBe(6 * 55 + 6 * 200);
  });

  test("a rule the card added in a group of its own moves too, when it covers the saved shift's holiday hours", () => {
    const legacy = withAddsOnTop({ key: "legacy", from: "10:00", to: "15:00", percent: 100, isCustom: true }, true, key);
    const moved = earlierHolidayRule({ from: "09:00", to: "15:00" }, { from: "10:00", to: "15:00" }, [jobRule, legacy]);
    expect(moved?.key).toBe("legacy");
    expect(supplementPay("2026-12-26", "09:00", "15:00", [jobRule, moved!])).toBe(6 * 55 + 6 * 200);
    // Moved into the card's group, it pays the shared hours once beside another card rule.
    const again = holidayDraftRule({ from: "09:00", to: "15:00" }, "again");
    expect(supplementPay("2026-12-26", "09:00", "15:00", [jobRule, moved!, again])).toBe(6 * 55 + 6 * 200);
  });

  test("the user's own rules stay as they are", () => {
    const evening = withAddsOnTop({ key: "evening", from: "18:00", to: "24:00", percent: 100, isCustom: true }, true, key);
    const holiday = withAddsOnTop({ key: "own-holiday", from: "00:00", to: "24:00", percent: 100, isCustom: true }, true, key);
    const half = withAddsOnTop({ key: "half", from: "00:00", to: "02:00", percent: 50, isCustom: true }, true, key);
    expect(earlierHolidayRule({ from: "00:00", to: "03:00" }, { from: "00:00", to: "02:00" }, [jobRule, evening, holiday, half])).toBeNull();
  });
});
