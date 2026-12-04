import { Check } from "lucide-react";
import { type ReactNode, useState } from "react";
import { newId } from "@/data/ids";
import type { PayrollAdjustmentRow } from "@/data/reads";
import { type ClearableColumn, useWrites } from "@/data/writes";
import { t } from "@/i18n";
import { Button, cn, DateField, inputBox, ListSection, Select, TextField, ToggleRow, Sheet } from "@/ui";

// Port of PayrollAdjustmentFormSheet (PayrollDetailsSheet.swift). One form adds, edits and,
// from Add shift, records a shift as a payment.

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
  /** The job the adjustment is for, null for none. */
  jobId: string | null;
  /** Always the currency the amount is written in, whichever job is picked. */
  currency: string;
  /** With tax off every save is stored as net/manual and the tax choice is hidden. */
  taxEnabled: boolean;
  /** The payment day, `yyyy-MM-dd`. */
  payoutDate: string;
  /** The jobs on the payout. The job picker shows only with more than one. */
  jobOptions: PayrollAdjustmentFormJob[];
  /** Set to edit this adjustment. */
  adjustment?: PayrollAdjustmentRow;
  prefill?: PayrollAdjustmentFormPrefill;
  /** Lets the person move the payment day (Add shift). */
  allowsPayoutDateEditing: boolean;
};

export type PayrollAdjustmentFormSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  context: PayrollAdjustmentFormContext;
  onSaved?: () => void;
};

const NO_JOB = "__none";
const DESCRIPTION_MAX = 240;
const NOTE_MAX = 1000;

const CATEGORIES: { value: PayrollAdjustmentCategory; label: () => string }[] = [
  { value: "retro_pay", label: () => t("dashboard.payrollDetails.adjustmentRetroPay") },
  { value: "bonus", label: () => t("dashboard.payrollDetails.adjustmentBonus") },
  { value: "correction", label: () => t("dashboard.payrollDetails.adjustmentCorrection") },
];

/** Digits, a leading minus, and the first decimal separator (sanitizedAmountText). */
export function sanitizeAmount(text: string): string {
  let out = "";
  let separator = false;
  for (const ch of text) {
    if (/\p{Nd}/u.test(ch)) out += asciiDigit(ch);
    else if (ch === "-" && out === "") out += ch;
    else if ((ch === "." || ch === ",") && !separator) {
      separator = true;
      out += ch;
    }
  }
  return out;
}

/** Arabic-Indic and Persian digits (the app ships ar, fa and ur) become 0-9 so the amount parses. */
function asciiDigit(ch: string): string {
  const code = ch.codePointAt(0)!;
  for (const zero of [0x0660, 0x06f0]) if (code >= zero && code <= zero + 9) return String(code - zero);
  return ch;
}

function parseAmount(text: string): number | null {
  if (text === "" || text === "-") return null;
  const value = Number(text.replace(",", "."));
  return Number.isFinite(value) ? value : null;
}

const textArea = cn(inputBox, "items-start py-3");

/** Mounted only while open, so every opening starts from the context's values. */
export function PayrollAdjustmentFormSheet(props: PayrollAdjustmentFormSheetProps) {
  if (!props.open) return null;
  return <Form {...props} />;
}

function Form({ onOpenChange, context, onSaved }: PayrollAdjustmentFormSheetProps) {
  const { adjustment, prefill } = context;
  const writes = useWrites("payroll_adjustments");

  const [description, setDescription] = useState((adjustment?.description ?? prefill?.description ?? "").slice(0, DESCRIPTION_MAX));
  // One id per form, so Save retried after an unclear failure finds the row instead of adding a second.
  const [insertId] = useState(newId);
  const [amountText, setAmountText] = useState(() => {
    const amount = adjustment?.amount ?? prefill?.amount;
    return amount === undefined ? "" : String(amount);
  });
  const [category, setCategory] = useState<PayrollAdjustmentRow["category"]>(adjustment?.category ?? prefill?.category ?? "correction");
  const [taxTreatment, setTaxTreatment] = useState<PayrollAdjustmentRow["tax_treatment"]>(
    adjustment?.tax_treatment ?? (context.taxEnabled ? "gross_taxable" : "net_manual"),
  );
  const [note, setNote] = useState(adjustment?.note ?? "");
  const [jobId, setJobId] = useState<string | null>(adjustment ? (adjustment.job_id ?? context.jobId) : (prefill?.jobId ?? context.jobId));
  const [useEarnedRange, setUseEarnedRange] = useState(Boolean(adjustment?.earned_from_date || adjustment?.earned_to_date));
  const [earnedFrom, setEarnedFrom] = useState<string | null>(adjustment?.earned_from_date ?? context.payoutDate);
  const [earnedTo, setEarnedTo] = useState<string | null>(adjustment?.earned_to_date ?? context.payoutDate);
  const [payoutDate, setPayoutDate] = useState<string | null>(prefill?.payoutDate ?? context.payoutDate);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const amount = parseAmount(amountText);
  const trimmedDescription = description.trim();
  const rangeValid = !useEarnedRange || (earnedFrom !== null && earnedTo !== null && earnedFrom <= earnedTo);
  const canSave =
    !saving &&
    trimmedDescription.length > 0 &&
    trimmedDescription.length <= DESCRIPTION_MAX &&
    note.trim().length <= NOTE_MAX &&
    amount !== null &&
    amount !== 0 &&
    rangeValid &&
    payoutDate !== null;

  const finish = (result: { status: string }) => {
    if (result.status === "ok" || result.status === "exists") {
      onSaved?.();
      onOpenChange(false);
      return;
    }
    setFailed(true);
    setSaving(false);
  };

  const save = async () => {
    if (!canSave || amount === null || payoutDate === null) return;
    setSaving(true);
    setFailed(false);
    const trimmedNote = note.trim();
    const values = {
      amount,
      currency: context.currency,
      category,
      tax_treatment: context.taxEnabled ? taxTreatment : ("net_manual" as const),
      description: trimmedDescription,
      payout_date: payoutDate,
    };
    const optional = {
      job_id: jobId ?? undefined,
      note: trimmedNote || undefined,
      earned_from_date: useEarnedRange ? (earnedFrom ?? undefined) : undefined,
      earned_to_date: useEarnedRange ? (earnedTo ?? undefined) : undefined,
    };
    if (!adjustment) {
      finish(await writes.insert({ id: insertId, ...values, ...optional }));
      return;
    }
    const clear: ClearableColumn<"payroll_adjustments">[] = [];
    for (const column of ["job_id", "note", "earned_from_date", "earned_to_date"] as const) {
      if (optional[column] === undefined && adjustment[column] != null) clear.push(column);
    }
    finish(await writes.update({ id: adjustment.id, revision: adjustment.revision }, { ...values, ...optional }, clear));
  };

  const remove = async () => {
    if (!adjustment) return;
    setSaving(true);
    setFailed(false);
    const result = await writes.remove({ id: adjustment.id, revision: adjustment.revision });
    // Already deleted elsewhere: the user's intent holds, so close as if it worked.
    const gone = result.status === "conflict" && (result.row === null || result.row.deleted_at != null);
    finish(gone ? { status: "ok" } : result);
  };

  const jobChoices = context.jobOptions.length > 1 ? context.jobOptions : null;

  return (
    <Sheet
      open
      onOpenChange={(next) => !saving && onOpenChange(next)}
      dismissible={!saving}
      size="md"
      title={t(adjustment ? "dashboard.payrollDetails.editAdjustment" : "dashboard.payrollDetails.addAdjustment")}
      footer={
        <>
          <Button onClick={save} disabled={!canSave} loading={saving} block>
            {t("common.save")}
          </Button>
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={saving} block>
            {t("common.cancel")}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col pt-2"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="mb-6 flex flex-col gap-3">
          <label className="sr-only" htmlFor="payroll-adjustment-description">
            {t("dashboard.payrollDetails.adjustment.descriptionPlaceholder")}
          </label>
          <div className={textArea}>
            <textarea
              id="payroll-adjustment-description"
              data-testid="payroll-adjustment.description"
              rows={2}
              maxLength={DESCRIPTION_MAX}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder={t("dashboard.payrollDetails.adjustment.descriptionPlaceholder")}
              className="min-w-0 flex-1 resize-none bg-transparent outline-none placeholder:text-text-3"
            />
          </div>
          <TextField
            data-testid="payroll-adjustment.amount"
            label={t("dashboard.payrollDetails.adjustmentAmount")}
            hideLabel
            placeholder={t("dashboard.payrollDetails.adjustmentAmount")}
            autoComplete="off"
            value={amountText}
            onChange={(event) => setAmountText(sanitizeAmount(event.target.value))}
            trailing={amountText ? <span className="shrink-0 font-medium text-text-2">{context.currency}</span> : undefined}
            className="tabular"
          />
        </div>

        <ListSection header={t("dashboard.payrollDetails.adjustmentCategory")}>
          {CATEGORIES.map((option) => (
            <ChoiceRow key={option.value} selected={category === option.value} onSelect={() => setCategory(option.value)} title={option.label()} />
          ))}
        </ListSection>

        {context.taxEnabled && (
          <ListSection header={t("dashboard.payrollDetails.adjustmentTaxTreatment")}>
            <ChoiceRow
              selected={taxTreatment === "gross_taxable"}
              onSelect={() => setTaxTreatment("gross_taxable")}
              title={t("dashboard.payrollDetails.adjustmentGrossTaxable")}
              help={t("dashboard.payrollDetails.adjustmentGrossTaxableHelp")}
            />
            <ChoiceRow
              selected={taxTreatment === "net_manual"}
              onSelect={() => setTaxTreatment("net_manual")}
              title={t("dashboard.payrollDetails.adjustmentNetManual")}
              help={t("dashboard.payrollDetails.adjustmentNetManualHelp")}
            />
          </ListSection>
        )}

        {jobChoices && (
          <div className="mb-6">
            <Select
              label={t("dashboard.payrollDetails.adjustmentJob")}
              value={jobId ?? NO_JOB}
              onValueChange={(next) => setJobId(next === NO_JOB ? null : next)}
              options={[
                { value: NO_JOB, label: t("dashboard.payrollDetails.adjustmentNoSpecificJob") },
                ...jobChoices.map((job) => ({ value: job.id, label: job.name })),
              ]}
            />
          </div>
        )}

        {context.allowsPayoutDateEditing && (
          <DateField className="mb-6" label={t("addShift.payment.date")} value={payoutDate} onValueChange={setPayoutDate} />
        )}

        <ListSection footer={t("dashboard.payrollDetails.adjustmentEarnedRangeHelp")}>
          <ToggleRow title={t("dashboard.payrollDetails.adjustmentUseEarnedRange")} checked={useEarnedRange} onCheckedChange={setUseEarnedRange} />
        </ListSection>
        {useEarnedRange && (
          <div className="mb-6 grid gap-3 sm:grid-cols-2">
            <DateField
              label={t("dashboard.payrollDetails.adjustmentEarnedFrom")}
              value={earnedFrom}
              onValueChange={setEarnedFrom}
            />
            <DateField label={t("dashboard.payrollDetails.adjustmentEarnedTo")} value={earnedTo} onValueChange={setEarnedTo} min={earnedFrom ?? undefined} />
          </div>
        )}

        <div className="mb-6">
          <label className="sr-only" htmlFor="payroll-adjustment-note">
            {t("dashboard.payrollDetails.adjustmentNote")}
          </label>
          <div className={textArea}>
            <textarea
              id="payroll-adjustment-note"
              rows={3}
              maxLength={NOTE_MAX}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder={t("dashboard.payrollDetails.adjustmentNote")}
              className="min-w-0 flex-1 resize-y bg-transparent outline-none placeholder:text-text-3"
            />
          </div>
        </div>

        {failed && (
          <p role="alert" className="mb-6 text-subheadline text-danger">
            {t("dashboard.payrollDetails.adjustmentSaveFailed")}
          </p>
        )}

        {adjustment && (
          <Button variant="plain" onClick={remove} disabled={saving} className="self-center text-danger">
            {t("common.delete")}
          </Button>
        )}
      </form>
    </Sheet>
  );
}

function ChoiceRow({ title, help, selected, onSelect }: { title: ReactNode; help?: ReactNode; selected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className="flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-start transition-colors hover:bg-surface-2/60 active:bg-surface-2"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-body font-medium text-text">{title}</span>
        {help && <span className="mt-0.5 block text-footnote text-text-2">{help}</span>}
      </span>
      {selected && <Check className="size-5 shrink-0 text-text-2" aria-hidden />}
    </button>
  );
}
