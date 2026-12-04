import { describe, expect, test } from "bun:test";
import type { TariffVersion } from "../model/types";
import { availableLevels, effectiveOvertime, levelsOf, rateForLevel, versionForDate } from "./catalogueModel";

const version = (id: string, effective_date: string, extra: Partial<TariffVersion> = {}): TariffVersion => ({
  id,
  tariff_type_id: "hk_retail",
  effective_date,
  rates: { "1": 200 },
  supplements: { rules: [] },
  ...extra,
});

describe("versionForDate", () => {
  const versions = [version("new", "2026-05-01"), version("mid", "2025-05-01"), version("old", "2024-05-01")];

  test("picks the newest version effective on the date, whatever the list order", () => {
    expect(versionForDate(versions, "2026-12-04")?.id).toBe("new");
    expect(versionForDate([...versions].reverse(), "2025-12-04")?.id).toBe("mid");
    expect(versionForDate(versions, "2026-05-01")?.id).toBe("new");
    expect(versionForDate(versions, "2026-04-30")?.id).toBe("mid");
  });

  test("returns null before the first version", () => {
    expect(versionForDate(versions, "2024-04-30")).toBeNull();
  });

  test("returns null when the newest version has run out, without falling back to an older one", () => {
    const expired = [version("new", "2026-05-01", { valid_through: "2026-12-31" }), version("old", "2025-05-01")];
    expect(versionForDate(expired, "2026-12-31")?.id).toBe("new");
    expect(versionForDate(expired, "2027-01-01")).toBeNull();
  });
});

describe("levels", () => {
  const v = version("v", "2026-05-01", {
    rates: { "10": 300, "2": 210.5, "1": 200, "3": 220 },
    categories: [
      { level: 3, label_en: "Third", label_nb: "Tredje" },
      { level: 1, label_en: "First", label_nb: "Første" },
      { level: 99, label_en: "No rate", label_nb: "Ingen sats" },
    ],
  });

  test("orders catalogue categories first, then the remaining rate keys ascending", () => {
    expect(levelsOf(v, false).map((l) => l.level)).toEqual([3, 1, 2, 10]);
    expect(availableLevels(v)).toEqual([1, 2, 3, 10]);
  });

  test("labels follow the language and uncategorised levels have none", () => {
    expect(levelsOf(v, true)[0]).toEqual({ level: 3, rate: 220, label: "Tredje" });
    expect(levelsOf(v, false)[2]).toEqual({ level: 2, rate: 210.5, label: undefined });
  });

  test("without categories every rate key is a level", () => {
    expect(levelsOf(version("p", "2026-05-01", { rates: { "2": 1, "1": 2 } }), false).map((l) => l.level)).toEqual([1, 2]);
  });

  test("rateForLevel finds a rate by level and is undefined for a missing one", () => {
    expect(rateForLevel(v, 2)).toBe(210.5);
    expect(rateForLevel(v, 4)).toBeUndefined();
  });
});

test("effectiveOvertime falls back to the preset", () => {
  expect(effectiveOvertime(version("v", "2026-05-01")).weeklyThresholdHours).toBe(40);
  const custom = { enabled: false, weeklyThresholdHours: 37.5, rules: [] };
  expect(effectiveOvertime(version("v", "2026-05-01", { overtime: custom }))).toBe(custom);
});
