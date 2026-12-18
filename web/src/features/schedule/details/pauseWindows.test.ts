import { describe, expect, test } from "bun:test";
import { validatePauseDrafts } from "./pauseWindows";

const draft = (start: string | null, end: string | null, key = `${start}-${end}`) => ({ key, start, end });
const day = { start: "08:00", end: "16:00" };
const night = { start: "22:00", end: "06:00" };

describe("pause window validation", () => {
  test("windows inside the shift save sorted", () => {
    expect(validatePauseDrafts([draft("14:00", "14:15"), draft("12:00", "12:30")], day, false)).toEqual({
      ok: true,
      windows: { windows: [{ start: "12:00", end: "12:30" }, { start: "14:00", end: "14:15" }] },
    });
  });

  test("a window after midnight fits an overnight shift", () => {
    expect(validatePauseDrafts([draft("02:00", "02:30")], night, false).ok).toBe(true);
    expect(validatePauseDrafts([draft("23:45", "00:15")], night, false).ok).toBe(true);
  });

  test("a window ending at midnight saves its end as 24:00", () => {
    const evening = { start: "18:00", end: "24:00" };
    expect(validatePauseDrafts([draft("23:30", "00:00")], evening, false)).toEqual({ ok: true, windows: { windows: [{ start: "23:30", end: "24:00" }] } });
    expect(validatePauseDrafts([draft("23:30", "24:00")], evening, false)).toEqual({ ok: true, windows: { windows: [{ start: "23:30", end: "24:00" }] } });
  });

  test("a window outside the shift is refused", () => {
    expect(validatePauseDrafts([draft("16:00", "16:30")], day, false)).toEqual({ ok: false, reason: "withinShift" });
    expect(validatePauseDrafts([draft("07:00", "08:30")], night, false)).toEqual({ ok: false, reason: "withinShift" });
  });

  test("missing, empty and duplicate windows are refused", () => {
    expect(validatePauseDrafts([draft("12:00", null)], day, false)).toEqual({ ok: false, reason: "setTimes" });
    expect(validatePauseDrafts([draft("12:00", "12:00")], day, false)).toEqual({ ok: false, reason: "differentTime" });
    expect(validatePauseDrafts([draft("12:00", "12:30", "a"), draft("12:00", "12:30", "b")], day, false)).toEqual({
      ok: false,
      reason: "uniqueWindows",
    });
  });

  test("removing every window clears them only when there were some", () => {
    expect(validatePauseDrafts([], day, true)).toEqual({ ok: true, windows: null });
    expect(validatePauseDrafts([], day, false)).toEqual({ ok: false, reason: "unchanged" });
  });
});
