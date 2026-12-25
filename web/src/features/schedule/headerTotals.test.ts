import { describe, expect, test } from "bun:test";
import type { PricedShift } from "@payroll";
import { headerTotals } from "./headerTotals";

const shift = (id: string, gross: number, taxPercentage = 0): PricedShift =>
  ({
    shift: { id, shift_date: "2026-12-07", start_time: "08:00", end_time: "16:00", job_id: "job" },
    jobId: "job",
    computed: { gross, paidHours: 8, supplementPay: 0, basePay: gross },
    taxEnabled: taxPercentage > 0,
    taxPercentage,
  }) as unknown as PricedShift;

const base = {
  selectedShifts: [] as PricedShift[],
  selectedCount: 0,
  copyPreview: null,
  jobs: [{ id: "job", name: "Cafe", currency: "NOK", is_default: true, deleted_at: null, archived_at: null }] as never,
  fallbackCurrency: "NOK",
  now: new Date("2026-12-04T10:00:00Z"),
  timeZone: "Europe/Oslo",
};

describe("calendar header totals", () => {
  test("a month with tax shows the after-tax pay with the before-tax pay opposite", () => {
    const totals = headerTotals({ ...base, monthShifts: [shift("a", 1000, 30), shift("b", 1000, 30)] });
    expect(totals).toMatchObject({ style: "detail", primary: 1400, secondary: 2000, primaryIsAfterTax: true });
  });

  test("a month without tax has nothing opposite the total", () => {
    expect(headerTotals({ ...base, monthShifts: [shift("a", 1000)] })).toMatchObject({ primary: 1000, secondary: null });
  });

  test("selected days put their own total opposite the month's, counted from two days", () => {
    const a = shift("a", 1000);
    const one = headerTotals({ ...base, monthShifts: [a, shift("b", 500)], selectedShifts: [a], selectedCount: 1 });
    expect(one).toMatchObject({ style: "selection", primary: 1500, secondary: 1000, selectionCount: null });
    const two = headerTotals({ ...base, monthShifts: [a, shift("b", 500)], selectedShifts: [a, shift("b", 500)], selectedCount: 2 });
    expect(two).toMatchObject({ secondary: 1500, selectionCount: 2 });
  });

  test("copy targets add their pay to the month, except days that would overlap", () => {
    const copyPreview = new Map([
      ["2026-12-08", { net: 800, conflict: false, shift: shift("copy", 800) }],
      ["2026-12-09", { net: 800, conflict: true, shift: shift("copy", 800) }],
    ]);
    expect(headerTotals({ ...base, monthShifts: [shift("a", 1000)], copyPreview })).toMatchObject({ style: "delta", primary: 1800, secondary: 800 });
  });

  test("copying adds the overtime the copies cause on saved shifts, also from outside the month", () => {
    const monthShifts = [shift("a", 1000)];
    const copyRepriced = new Map([["a", shift("a", 1200)]]);
    const inside = new Map([["2026-12-08", { net: 800, conflict: false, shift: shift("copy", 800) }]]);
    expect(headerTotals({ ...base, monthShifts, copyPreview: inside, copyRepriced })).toMatchObject({ style: "delta", primary: 2000, secondary: 1000 });
    expect(headerTotals({ ...base, monthShifts, copyPreview: new Map(), copyRepriced })).toMatchObject({ style: "delta", primary: 1200, secondary: 200 });
  });

  test("an empty month shows no amount", () => {
    expect(headerTotals({ ...base, monthShifts: [] })).toMatchObject({ primary: null, secondary: null });
  });

  test("a month with two currencies lists the other one, and a selection lists its own", () => {
    const abroad = { ...shift("b", 20), jobId: "abroad", shift: { ...shift("b", 20).shift, job_id: "abroad" } } as PricedShift;
    const jobs = [
      { id: "job", name: "Cafe", currency: "NOK", is_default: true, deleted_at: null, archived_at: null },
      { id: "abroad", name: "Bar", currency: "$", is_default: false, deleted_at: null, archived_at: null },
    ] as never;
    const a = shift("a", 1000);
    const month = headerTotals({ ...base, jobs, monthShifts: [a, abroad] });
    expect(month.mixedCurrency).toBe(true);
    expect(month.breakdown.map((e) => [e.jobName, e.currency, e.displayAmount])).toEqual([["Bar", "$", 20]]);
    // Only the selected day is considered: a selection in one currency has nothing to list.
    expect(headerTotals({ ...base, jobs, monthShifts: [a, abroad], selectedShifts: [a], selectedCount: 1 }).breakdown).toEqual([]);
    expect(headerTotals({ ...base, monthShifts: [a] }).breakdown).toEqual([]);
  });

  test("copying a shift paid in another currency leaves the month total alone", () => {
    const abroad = { ...shift("copy", 20), jobId: "abroad", shift: { ...shift("copy", 20).shift, job_id: "abroad" } } as PricedShift;
    const jobs = [
      { id: "job", name: "Cafe", currency: "NOK", is_default: true, deleted_at: null, archived_at: null },
      { id: "abroad", name: "Bar", currency: "$", is_default: false, deleted_at: null, archived_at: null },
    ] as never;
    const copyPreview = new Map([["2026-12-08", { net: 20, conflict: false, shift: abroad }]]);
    expect(headerTotals({ ...base, jobs, monthShifts: [shift("a", 1000)], copyPreview })).toMatchObject({
      currency: "NOK", primary: 1000, secondary: 20, secondaryCurrency: "$",
    });
    expect(headerTotals({ ...base, jobs, monthShifts: [], copyPreview })).toMatchObject({ currency: "$", primary: 20, secondary: 20, secondaryCurrency: "$" });
  });
});
