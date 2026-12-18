// Ports the timeline cases of ios/TidexAppTests (WageTimelineProcessor, PayHistoryItem, PaySettingsContext).
import { describe, expect, mock, test } from "bun:test";
import { CALENDAR_MONTH_PERIOD } from "@payroll";
import type { WageSnapshotRow } from "@/data/reads";
import en from "@/i18n/generated/en.json";
import type { PaydayTimelineChange, PayoutSchedule } from "./schedule";

// The i18n runtime loads its catalogs with a Vite-only import, so the test reads the English catalog directly.
const catalog = en as unknown as Record<string, string>;
mock.module("@/i18n", () => ({
  currentLanguage: () => "en",
  currentLocale: () => "en-GB",
  t: (key: string, ...args: unknown[]) => {
    let next = 0;
    return (catalog[key] ?? key).replace(/%(\d\$)?(@|lld|d)/g, (_, position) => String(args[position ? Number(position[0]) - 1 : next++]));
  },
}));
const { endDateOf, mergeHistory, settingRangeText, otherChangesOf, paySettingsContext, processSnapshots, wageChangeOf } = await import("./timeline");

const TODAY = "2026-12-04";

function snap(id: string, fromDate: string | null, o: Record<string, unknown> = {}): WageSnapshotRow {
  return { id, from_date: fromDate ?? undefined, hourly_wage: 200, supplements: { rules: [] }, ...o } as unknown as WageSnapshotRow;
}

const baseline = snap("base", null, { tax_enabled: true, tax_percentage: 20 });
const raise = snap("raise", "2026-03-01", { hourly_wage: 220, tax_enabled: true, tax_percentage: 20 });
const later = snap("later", "2027-01-01", { hourly_wage: 220, tax_enabled: false });

describe("processSnapshots", () => {
  const entries = processSnapshots([baseline, later, raise], "kr", TODAY);

  test("orders newest first and marks one current entry", () => {
    expect(entries.map((e) => [e.id, e.type])).toEqual([
      ["later", "future"],
      ["raise", "current"],
      ["base", "past"],
    ]);
  });

  test("an entry ends the day before the next one starts", () => {
    expect(entries.map((e) => e.endDate)).toEqual([null, "2026-12-31", "2026-02-28"]);
    expect(endDateOf(baseline, [baseline, later, raise])).toBe("2026-02-28");
    expect(endDateOf(later, [baseline, later, raise])).toBeNull();
  });

  test("a baseline with no dated entry in force is the current one", () => {
    const only = processSnapshots([baseline, later], "kr", TODAY);
    expect(only.map((e) => e.type)).toEqual(["future", "current"]);
  });

  test("titles and ranges name the dates, with the year only outside this year", () => {
    expect(entries[2]!.title).toBe("Starting pay");
    expect(entries[2]!.dateRange).toBe("Until 28 Feb");
    expect(entries[1]!.dateRange).toBe("1 Mar – 31 Dec");
    expect(entries[0]!.title).toBe("From 1 Jan 2027");
    expect(entries[0]!.dateRange).toBe("From 1 Jan 2027");
    expect(processSnapshots([baseline], "kr", TODAY)[0]!.dateRange).toBe("All shifts");
  });

  test("lists the differences from the next older entry", () => {
    expect(wageChangeOf(entries[1]!)).toBe("200.00 kr/hr → 220.00 kr/hr");
    expect(otherChangesOf(entries[1]!)).toEqual([]);
    expect(wageChangeOf(entries[0]!)).toBeNull();
    expect(otherChangesOf(entries[0]!)).toEqual(["Tax disabled"]);
    expect(entries[2]!.changes).toEqual([]);
  });

  test("prefix currencies put the symbol first", () => {
    expect(wageChangeOf(processSnapshots([baseline, raise], "$", TODAY)[0]!)).toBe("$200.00/hr → $220.00/hr");
  });
});

describe("mergeHistory", () => {
  const entries = processSnapshots([baseline, raise], "kr", TODAY);
  const change = (lastWindowEnd: string, firstWindowStart: string): PaydayTimelineChange => ({ lastWindowEnd, firstWindowStart, oldDay: 15, newDay: 20 });

  test("sorts by start date, newest first, with the wage entry ahead of a payday change on the same day", () => {
    const merged = mergeHistory(entries, [change("2026-02-28", "2026-03-01"), change("2026-06-30", "2026-07-01"), change("2026-12-31", "2027-01-01")], TODAY);
    expect(merged.map((m) => m.id)).toEqual(["payday-2026-12-31", "payday-2026-06-30", "raise", "payday-2026-02-28", "base"]);
  });

  test("a payday change starting after today is scheduled", () => {
    const merged = mergeHistory(entries, [change("2026-12-31", "2027-01-01"), change("2026-06-30", "2026-07-01")], TODAY);
    expect(merged.filter((m) => m.kind === "payday").map((m) => m.kind === "payday" && m.type)).toEqual(["future", "past"]);
  });
});

describe("paySettingsContext", () => {
  const schedule = (halfTax: number | null): [PayoutSchedule, number | null] => [{ period: CALENDAR_MONTH_PERIOD, periodHistory: [], payrollDay: 15, paydayHistory: [] }, halfTax];

  test("wage settings follow the work date and tax follows the payout date", () => {
    // Work on 28 Feb 2026 is paid on 15 Mar, so it takes the tax of the snapshot from 1 Mar.
    const [s, half] = schedule(null);
    const taxless = snap("raise", "2026-03-01", { tax_enabled: false });
    const context = paySettingsContext("2026-02-28", [baseline, taxless], s, half);
    expect(context.wageSnapshot?.id).toBe("base");
    expect(context.taxSnapshot?.id).toBe("raise");
    expect(context.taxDate).toBe("2026-03-15");
    expect(context.effectiveTaxPercentage).toBe(0);
  });

  test("the half-tax month halves the rate of its payouts only", () => {
    const [s] = schedule(12);
    expect(paySettingsContext("2026-11-10", [baseline], s, 12).effectiveTaxPercentage).toBe(10);
    expect(paySettingsContext("2026-11-10", [baseline], s, 12).appliesHalfTax).toBe(true);
    expect(paySettingsContext("2026-10-10", [baseline], s, 12).effectiveTaxPercentage).toBe(20);
  });
});

describe("settingRangeText", () => {
  const start = snap("start", null, { tax_enabled: true, tax_percentage: 20 });
  const june = snap("june", "2026-06-01", { hourly_wage: 220, tax_enabled: true, tax_percentage: 20 });
  const newYear = snap("newYear", "2027-01-01", { hourly_wage: 220, tax_enabled: true, tax_percentage: 25 });
  const all = [newYear, start, june];

  test("supplements that a tax-only change on 1 Jan leaves alone run on without an end", () => {
    expect(settingRangeText(all, "newYear", "supplements", TODAY)).toBe("All shifts");
    const rule = { id: "r", days: [1], from: "18:00", to: "24:00", amount: 20, type: "fixed" };
    const withRule = [start, snap("dec", "2026-12-01", { supplements: { rules: [rule] } }), snap("jan", "2027-01-01", { supplements: { rules: [rule] }, tax_percentage: 25 })];
    expect(settingRangeText(withRule, "dec", "supplements", TODAY)).toBe("From 1 Dec");
    expect(settingRangeText(withRule, "dec", "tax", TODAY)).toBe("1 Dec – 31 Dec");
  });

  test("the baseline, unchanged by every later entry, applies to all shifts", () => {
    const same = [start, snap("a", "2026-06-01", { tax_enabled: true, tax_percentage: 20 })];
    expect(settingRangeText(same, "start", "supplements", TODAY)).toBe("All shifts");
  });

  test("a setting ends the day before the next entry that differs", () => {
    expect(settingRangeText(all, "june", "tax", TODAY)).toBe("Until 31 Dec");
    expect(settingRangeText(all, "newYear", "tax", TODAY)).toBe("From 1 Jan 2027");
    expect(settingRangeText(all, "start", "wage", TODAY)).toBe("Until 31 May");
  });

  test("payday and pay period never merge", () => {
    expect(settingRangeText(all, "june", "payday", TODAY)).toBe("1 Jun – 31 Dec");
  });
});
