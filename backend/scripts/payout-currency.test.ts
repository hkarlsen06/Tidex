import { describe, expect, test } from "bun:test";
import {
  computeShiftsForMonth,
  type PayAdjustmentRow,
  type PayJobRow,
  type PayoutCardInput,
  type PayrollInput,
  type PaySnapshotRow,
  payoutCardVariants,
  payoutCardVariantsByCurrency,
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
  return payoutCardVariants(cardInput(jobsPaidIn(cafeCurrency), snapshots, []))[0]!;
}

function cardInput(jobs: PayJobRow[], snapshots: PaySnapshotRow[], adjustments: PayAdjustmentRow[]): PayoutCardInput {
  const input: PayrollInput = {
    settings: { payroll_day: 20, currency: "kr" },
    jobs,
    snapshots,
    shifts: [
      { id: "a", job_id: "shop", shift_date: "2026-10-12", start_time: "08:00", end_time: "16:00" },
      { id: "b", job_id: "cafe", shift_date: "2026-10-13", start_time: "08:00", end_time: "16:00" },
    ].filter((shift) => jobs.some((job) => job.id === shift.job_id)),
    recurring: [],
  };
  return {
    shifts: [9, 10, 11, 12].flatMap((month) => computeShiftsForMonth(input, 2026, month, OSLO)),
    adjustments,
    snapshots,
    settings: input.settings,
    jobs,
    displayYM: { year: 2026, month: 11 },
    now: new Date("2026-11-12T12:00:00Z"),
    timeZone: OSLO,
  };
}

const bonus = (amount: number, currency: string, taxTreatment: PayAdjustmentRow["tax_treatment"]): PayAdjustmentRow => ({
  id: `bonus-${currency}`,
  job_id: null,
  amount,
  currency,
  category: "bonus",
  tax_treatment: taxTreatment,
  payout_date: "2026-11-20",
});

describe("payout totals by currency", () => {
  test("a payout from a kr job and a $ job keeps 1000 kr and $50 apart", () => {
    const variant = card("$", [snapshot("shop", 125, null), snapshot("cafe", 6.25, null)]);
    // The card's own total is the default job's currency, as on the app's Home.
    expect([variant.currency, variant.gross]).toEqual(["kr", 1000]);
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

  test("an adjustment in $ on a kr job's payout stays in $", () => {
    // A jobless $50 bonus follows the default job, which pays in kroner.
    const shop = jobsPaidIn("kr").slice(0, 1);
    const [variant] = payoutCardVariantsByCurrency(cardInput(shop, [snapshot("shop", 125, null)], [bonus(50, "$", "net_manual")]));
    expect(payoutTotalsByCurrency(variant!)).toEqual([
      { currency: "kr", gross: 1000, net: null, tax: null, taxEnabled: false },
      { currency: "$", gross: 50, net: null, tax: null, taxEnabled: false },
    ]);
  });

  test("a taxed adjustment in another currency is taxed in its own currency", () => {
    const shop = jobsPaidIn("kr").slice(0, 1);
    const adjustments = [bonus(50, "$", "gross_taxable"), { ...bonus(200, "kr", "net_manual"), id: "kr-bonus" }];
    const [variant] = payoutCardVariantsByCurrency(cardInput(shop, [snapshot("shop", 125, 30)], adjustments));
    const [kr, usd] = payoutTotalsByCurrency(variant!);
    expect(kr).toMatchObject({ currency: "kr", gross: 1200, net: 900, taxEnabled: true });
    expect(kr!.tax).toBeCloseTo(300, 9);
    expect(usd).toMatchObject({ currency: "$", gross: 50, net: 35, taxEnabled: true });
    expect(usd!.tax).toBeCloseTo(15, 9);
  });
});

describe("payable jobs on a payout", () => {
  // Shop earned 1000 kr and has a -$1000 correction; Cafe earned 800 kr. Both pay on the 20th.
  const jobs = jobsPaidIn("kr");
  const correction = { ...bonus(-1000, "$", "net_manual"), job_id: "shop", category: "correction" as const };
  const input = cardInput(jobs, [snapshot("shop", 125, null), snapshot("cafe", 100, null)], [correction]);

  test("a job whose pay and correction are in different currencies stays on the payout", () => {
    const [variant] = payoutCardVariantsByCurrency(input);
    expect(variant!.jobIds).toEqual(["shop", "cafe"]);
    expect(payoutTotalsByCurrency(variant!)).toEqual([
      { currency: "kr", gross: 1800, net: null, tax: null, taxEnabled: false },
      { currency: "$", gross: -1000, net: null, tax: null, taxEnabled: false },
    ]);
  });

  test("the Swift card adds the currencies, so its job drops out", () => {
    const [variant] = payoutCardVariants(input);
    expect(variant!.jobIds).toEqual(["cafe"]);
  });
});
