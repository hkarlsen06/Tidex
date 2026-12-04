import type { PayrollAdjustmentRow } from "@/data/reads";
import type { ClearableColumn, RowChanges } from "@/data/writes";

// The adjustment form's values and the row a save writes, kept apart from the sheet so an edit
// can be checked to write only what the person changed.

export type PayrollAdjustmentCategory = "retro_pay" | "bonus" | "correction";

export type PayrollAdjustmentFormJob = { id: string; name: string; color?: string | null };

export type PayrollAdjustmentFormPrefill = {
  description?: string;
  amount?: number;
  category?: PayrollAdjustmentCategory;
  jobId?: string | null;
  payoutDate?: string;
};

export type PayrollAdjustmentFormContext = {
  /** The job a new adjustment is for, null for none. */
  jobId: string | null;
  /** The currency a new adjustment's amount is written in, whichever job is picked. */
  currency: string;
  /** With tax off a new adjustment is stored as net/manual and the tax choice is hidden. */
  taxEnabled: boolean;
  /** A new adjustment's payment day, `yyyy-MM-dd`. */
  payoutDate: string;
  /** The jobs on the payout. The job picker shows only with more than one. */
  jobOptions: PayrollAdjustmentFormJob[];
  /** Set to edit this adjustment. The form starts from its stored values. */
  adjustment?: PayrollAdjustmentRow;
  prefill?: PayrollAdjustmentFormPrefill;
  /** Lets the person move the payment day (Add shift). */
  allowsPayoutDateEditing: boolean;
};

export type AdjustmentForm = {
  description: string;
  amountText: string;
  category: PayrollAdjustmentRow["category"];
  taxTreatment: PayrollAdjustmentRow["tax_treatment"];
  note: string;
  jobId: string | null;
  useEarnedRange: boolean;
  earnedFrom: string | null;
  earnedTo: string | null;
  payoutDate: string | null;
};

export const DESCRIPTION_MAX = 240;

export function initialAdjustmentForm({ adjustment, prefill, ...context }: PayrollAdjustmentFormContext): AdjustmentForm {
  const amount = adjustment?.amount ?? prefill?.amount;
  const payoutDate = adjustment?.payout_date ?? prefill?.payoutDate ?? context.payoutDate;
  return {
    description: (adjustment?.description ?? prefill?.description ?? "").slice(0, DESCRIPTION_MAX),
    amountText: amount === undefined ? "" : String(amount),
    category: adjustment?.category ?? prefill?.category ?? "correction",
    taxTreatment: adjustment?.tax_treatment ?? (context.taxEnabled ? "gross_taxable" : "net_manual"),
    note: adjustment?.note ?? "",
    jobId: adjustment ? (adjustment.job_id ?? null) : (prefill?.jobId ?? context.jobId),
    useEarnedRange: Boolean(adjustment?.earned_from_date || adjustment?.earned_to_date),
    earnedFrom: adjustment?.earned_from_date ?? context.payoutDate,
    earnedTo: adjustment?.earned_to_date ?? context.payoutDate,
    payoutDate,
  };
}

/** The currency the amount is in: the stored one on an edit. */
export const adjustmentCurrency = (context: PayrollAdjustmentFormContext) => context.adjustment?.currency ?? context.currency;

/**
 * The columns a save writes, with the optional ones that end up empty in `clear`. An edit keeps
 * what the form doesn't offer: the stored currency, and the tax treatment while tax is off.
 */
export function adjustmentColumns(form: AdjustmentForm, context: PayrollAdjustmentFormContext, amount: number, payoutDate: string) {
  const hiddenTax = context.adjustment?.tax_treatment ?? "net_manual";
  const set = {
    amount,
    currency: adjustmentCurrency(context),
    category: form.category,
    tax_treatment: context.taxEnabled ? form.taxTreatment : hiddenTax,
    description: form.description.trim(),
    payout_date: payoutDate,
    job_id: form.jobId ?? undefined,
    note: form.note.trim() || undefined,
    earned_from_date: form.useEarnedRange ? (form.earnedFrom ?? undefined) : undefined,
    earned_to_date: form.useEarnedRange ? (form.earnedTo ?? undefined) : undefined,
  } satisfies RowChanges<"payroll_adjustments">;
  const clear = (["job_id", "note", "earned_from_date", "earned_to_date"] as const).filter((column) => set[column] === undefined);
  return { set, clear: clear as ClearableColumn<"payroll_adjustments">[] };
}
