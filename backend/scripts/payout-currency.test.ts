import { describe, expect, test } from "bun:test";
import {
  computeShiftsForMonth,
  type PayJobRow,
  type PayoutCardInput,
  type PayrollInput,
  type PaySnapshotRow,
  payoutCardVariants,
  payoutTotalsByCurrency,
} from "../convex/lib/shared/payroll";

const OSLO = "Europe/Oslo";

const jobsPaidIn = (cafeCurrency: string): PayJobRow[] => [
  { id: "shop", name: "Shop", currency: "kr", is_default: true, sort_order: 0, payroll_day: 20 },
  { id: "cafe", name: "Cafe", currency: cafeCurrency, is_default: false, sort_order: 1, payroll_day: 20 },
];

const snapshot = (jobId: string, hourly: number, tax: number | null): PaySnapshotRow => ({
  id: `pay-${jobId}`,
  job_id: jobId,
  hourly_wage: hourly,
  supplements: { rules: [] },
  tax_enabled: tax !== null,
  tax_percentage: tax ?? 0,
  break_enabled: false,
});

/** Home's payout card in November 2026: both jobs pay their October shifts on the 20th. */
function card(cafeCurrency: string, snapshots: PaySnapshotRow[]) {
  const jobs = jobsPaidIn(cafeCurrency);
  const input: PayrollInput = {
    settings: { payroll_day: 20, currency: "kr" },
    jobs,
    snapshots,
    shifts: [
      { id: "a", job_id: "shop", shift_date: "2026-10-12", start_time: "08:00", end_time: "16:00" },
      { id: "b", job_id: "cafe", shift_date: "2026-10-13", start_time: "08:00", end_time: "16:00" },
    ],
    recurring: [],
  };
  const shifts = [9, 10, 11, 12].flatMap((month) => computeShiftsForMonth(input, 2026, month, OSLO));
  const cardInput: PayoutCardInput = {
    shifts,
    adjustments: [],
    snapshots,
    settings: input.settings,
    jobs,
    displayYM: { year: 2026, month: 11 },
    now: new Date("2026-11-12T12:00:00Z"),
    timeZone: OSLO,
  };
  const [variant] = payoutCardVariants(cardInput);
  return variant!;
}

describe("payout totals by currency", () => {
  test("a payout from a kr job and a $ job keeps 1000 kr and $50 apart", () => {
    const variant = card("$", [snapshot("shop", 125, null), snapshot("cafe", 6.25, null)]);
    expect(variant.gross).toBe(1050);
    expect(payoutTotalsByCurrency(variant)).toEqual([
      { currency: "kr", gross: 1000, net: null, tax: null, taxEnabled: false },
      { currency: "$", gross: 50, net: null, tax: null, taxEnabled: false },
    ]);
  });

  test("jobs in one currency add up to the payout's own totals", () => {
    const variant = card("kr", [snapshot("shop", 125, 30), snapshot("cafe", 100, null)]);
    const totals = payoutTotalsByCurrency(variant);
    expect(totals).toHaveLength(1);
    expect(totals[0]).toMatchObject({ currency: "kr", gross: 1800, net: 1500, taxEnabled: true });
    expect(totals[0]!.tax).toBeCloseTo(300, 9);
    expect([variant.gross, variant.net]).toEqual([1800, 1500]);
  });
});
