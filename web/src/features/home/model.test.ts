import { describe, expect, test } from "bun:test";
import { computeShiftsForMonth, type PayAdjustmentRow, type PayJobRow, payoutCardVariantsByCurrency, type PayrollInput } from "@payroll";
import { payoutContext } from "./model";

const OSLO = "Europe/Oslo";

describe("a payout with pay in one currency and a correction in another", () => {
  // The shop paid 1000 kr for October on 20 November, with a -$1000 correction.
  const jobs: PayJobRow[] = [{ id: "shop", name: "Shop", currency: "kr", is_default: true, sort_order: 0, payroll_day: 20 }];
  const input: PayrollInput = {
    settings: { payroll_day: 20, currency: "kr" },
    jobs,
    snapshots: [{ id: "pay", job_id: "shop", hourly_wage: 125, supplements: { rules: [] }, tax_enabled: false, tax_percentage: 0, break_enabled: false }],
    shifts: [{ id: "a", job_id: "shop", shift_date: "2026-10-12", start_time: "08:00", end_time: "16:00" }],
    recurring: [],
  };
  const correction: PayAdjustmentRow = {
    id: "fix",
    job_id: "shop",
    amount: -1000,
    currency: "$",
    category: "correction",
    tax_treatment: "net_manual",
    payout_date: "2026-11-20",
  };
  const now = new Date("2026-11-20T10:00:00Z");
  const [payout] = payoutCardVariantsByCurrency({
    shifts: [9, 10, 11, 12].flatMap((month) => computeShiftsForMonth(input, 2026, month, OSLO)),
    adjustments: [correction],
    snapshots: input.snapshots,
    settings: input.settings,
    jobs,
    displayYM: { year: 2026, month: 11 },
    now,
    timeZone: OSLO,
  });

  test("is the payout on payday and can be marked received", () => {
    expect(payout?.payoutDate).toBe("2026-11-20");
    const context = payoutContext({
      payout: { ...payout!, usesDefaultTitle: true },
      displayYM: { year: 2026, month: 11 },
      jobs,
      settings: input.settings,
      markedReceived: false,
      now: now.getTime(),
      timeZone: OSLO,
    });
    expect(context.showsReceivedToggle).toBe(true);
  });
});
