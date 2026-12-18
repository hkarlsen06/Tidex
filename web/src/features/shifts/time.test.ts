import { describe, expect, mock, test } from "bun:test";
import { endsNextDay, endTimeText } from "./time";

// The i18n runtime loads its catalogs with a Vite-only import.
mock.module("@/i18n", () => ({ currentLanguage: () => "en", currentLocale: () => "en-GB", t: (key: string) => key }));
const { formatEndClock, formatTimeRange } = await import("./format");

describe("an end time at midnight", () => {
  test("shows as 24:00, whether stored as 24:00 or a legacy 00:00", () => {
    expect(endTimeText("24:00")).toBe("24:00");
    expect(endTimeText("00:00")).toBe("24:00");
    expect(endTimeText("24:00:00+00")).toBe("24:00");
    expect(endTimeText("06:30")).toBe("06:30");
    expect(formatEndClock("00:00:00")).toBe("24:00");
  });

  test("ends a range at 24:00, so a whole day reads 00:00–24:00", () => {
    expect(formatTimeRange("22:00", "00:00")).toBe("22:00–24:00");
    expect(formatTimeRange("00:00", "00:00")).toBe("00:00–24:00");
    expect(formatTimeRange("22:00", "06:00")).toBe("22:00–06:00");
  });

  test("is on the start's day, not the next", () => {
    expect(endsNextDay("22:00", "00:00")).toBe(false);
    expect(endsNextDay("22:00", "24:00")).toBe(false);
    expect(endsNextDay("00:00", "00:00")).toBe(false);
    expect(endsNextDay("22:00", "06:00")).toBe(true);
    expect(endsNextDay("08:00", "16:00")).toBe(false);
  });
});
