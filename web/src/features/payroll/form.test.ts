import { expect, test } from "bun:test";
import { onlyChanges } from "@/data/changes";
import type { PayrollAdjustmentRow } from "@/data/reads";
import { adjustmentColumns, initialAdjustmentForm, type AdjustmentForm, type PayrollAdjustmentFormContext } from "./form";

// A bonus with no specific job, paid December 10, shown under the default job's December 15 payout.
const stored = {
  id: "a1",
  user_id: "u1",
  amount: 500,
  currency: "kr",
  category: "bonus",
  tax_treatment: "gross_taxable",
  description: "Bonus",
  payout_date: "2026-12-10",
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
  revision: 7,
} as PayrollAdjustmentRow;

const underPayout = (adjustment: PayrollAdjustmentRow, taxEnabled: boolean): PayrollAdjustmentFormContext => ({
  jobId: "default-job",
  currency: "$",
  taxEnabled,
  payoutDate: "2026-12-15",
  jobOptions: [
    { id: "default-job", name: "Cafe" },
    { id: "other-job", name: "Shop" },
  ],
  adjustment,
  allowsPayoutDateEditing: false,
});

/** What an edit sends: the form's columns minus those equal to the stored row, as `useWrites().update` does. */
function editWrites(context: PayrollAdjustmentFormContext, change: Partial<AdjustmentForm>) {
  const form = { ...initialAdjustmentForm(context), ...change };
  const { set, clear } = adjustmentColumns(form, context, Number(form.amountText), form.payoutDate!);
  return onlyChanges(context.adjustment!, set, clear);
}

test("editing the description of an adjustment with no job keeps its job, payout date and currency", () => {
  const context = underPayout(stored, true);
  expect(initialAdjustmentForm(context).jobId).toBeNull();
  expect(editWrites(context, { description: "Christmas bonus" })).toEqual({ set: { description: "Christmas bonus" }, clear: [] });
});

test("with tax off, an edit keeps the stored tax treatment", () => {
  expect(editWrites(underPayout(stored, false), { amountText: "600" })).toEqual({ set: { amount: 600 }, clear: [] });
});

test("an edit can still move the adjustment to a job or clear its job", () => {
  expect(editWrites(underPayout(stored, true), { jobId: "other-job" }).set).toEqual({ job_id: "other-job" });
  const onJob = underPayout({ ...stored, job_id: "other-job" }, true);
  expect(editWrites(onJob, { jobId: null })).toEqual({ set: {}, clear: ["job_id"] });
});

test("a new adjustment takes the payout's job, date and currency", () => {
  const context: PayrollAdjustmentFormContext = { ...underPayout(stored, false), adjustment: undefined };
  const form = { ...initialAdjustmentForm(context), description: "Tips" };
  const { set } = adjustmentColumns(form, context, 100, form.payoutDate!);
  expect(set).toMatchObject({ job_id: "default-job", payout_date: "2026-12-15", currency: "$", tax_treatment: "net_manual" });
});
