import { Check } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { newId } from "@/data/ids";
import { useWrites } from "@/data/writes";
import { t } from "@/i18n";
import { Button, cn, DateField, inputBox, ListSection, Select, TextField, ToggleRow, Sheet, SheetActions } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import {
  type AdjustmentForm,
  adjustmentColumns,
  adjustmentCurrency,
  DESCRIPTION_MAX,
  initialAdjustmentForm,
  type PayrollAdjustmentCategory,
  type PayrollAdjustmentFormContext,
} from "./form";

// Port of PayrollAdjustmentFormSheet (PayrollDetailsSheet.swift). One form adds, edits and,
// from Add shift, records a shift as a payment.

export type PayrollAdjustmentFormSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** May turn null as the sheet closes: it keeps showing the form it opened with until it is gone. */
  context: PayrollAdjustmentFormContext | null;
  onSaved?: () => void;
};

type FormProps = Omit<PayrollAdjustmentFormSheetProps, "context"> & { context: PayrollAdjustmentFormContext };

const NO_JOB = "__none";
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

/**
 * Every opening starts a new form from the context's values. A closed form stays mounted, so the
 * sheet can slide away with what it showed.
 */
export function PayrollAdjustmentFormSheet({ context, ...props }: PayrollAdjustmentFormSheetProps) {
  const open = props.open && context !== null;
  const [opening, setOpening] = useState({ count: 0, wasOpen: false });
  if (open !== opening.wasOpen) setOpening({ count: opening.count + (open ? 1 : 0), wasOpen: open });
  const last = useRef(context);
  if (context) last.current = context;
  if (!last.current) return null;
  return <Form key={opening.count} {...props} open={open} context={last.current} />;
}

function Form({ open, onOpenChange, context, onSaved }: FormProps) {
  const { adjustment } = context;
  const writes = useWrites("payroll_adjustments");

  const [form, setForm] = useState(() => initialAdjustmentForm(context));
  const edit = (patch: Partial<AdjustmentForm>) => setForm((current) => ({ ...current, ...patch }));
  const { description, amountText, category, taxTreatment, note, jobId, useEarnedRange, earnedFrom, earnedTo, payoutDate } = form;
  // One id per form, so Save retried after an unclear failure finds the row instead of adding a second.
  const [insertId] = useState(newId);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const currency = adjustmentCurrency(context);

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
    const { set, clear } = adjustmentColumns(form, context, amount, payoutDate);
    // Given the stored row, the write sends only the columns that differ from it.
    finish(adjustment ? await writes.update(adjustment, set, clear) : await writes.insert({ id: insertId, ...set }));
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
      open={open}
      onOpenChange={(next) => !saving && onOpenChange(next)}
      dismissible={!saving}
      size="md"
      title={t(adjustment ? "dashboard.payrollDetails.editAdjustment" : "dashboard.payrollDetails.addAdjustment")}
      footer={
        <SheetActions onCancel={() => onOpenChange(false)} cancelDisabled={saving}>
          <Button onClick={save} disabled={!canSave} loading={saving}>
            {t("common.save")}
          </Button>
        </SheetActions>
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
              onChange={(event) => edit({ description: event.target.value })}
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
            onChange={(event) => edit({ amountText: sanitizeAmount(event.target.value) })}
            trailing={amountText ? <span className="shrink-0 animate-fade-in font-medium text-text-2">{currency}</span> : undefined}
            className="tabular"
          />
        </div>

        <ListSection header={t("dashboard.payrollDetails.adjustmentCategory")}>
          {CATEGORIES.map((option) => (
            <ChoiceRow key={option.value} selected={category === option.value} onSelect={() => edit({ category: option.value })} title={option.label()} />
          ))}
        </ListSection>

        {context.taxEnabled && (
          <ListSection header={t("dashboard.payrollDetails.adjustmentTaxTreatment")}>
            <ChoiceRow
              selected={taxTreatment === "gross_taxable"}
              onSelect={() => edit({ taxTreatment: "gross_taxable" })}
              title={t("dashboard.payrollDetails.adjustmentGrossTaxable")}
              help={t("dashboard.payrollDetails.adjustmentGrossTaxableHelp")}
            />
            <ChoiceRow
              selected={taxTreatment === "net_manual"}
              onSelect={() => edit({ taxTreatment: "net_manual" })}
              title={t("dashboard.payrollDetails.adjustmentNetManual")}
              help={t("dashboard.payrollDetails.adjustmentNetManualHelp")}
            />
          </ListSection>
        )}

        {jobChoices && (
          <ListSection>
            {/* A menu Picker row, as in iOS's Form: the label at the start, the choice at the end. */}
            <div className="flex min-h-12 items-center gap-3 py-1.5 ps-4 pe-3">
              <span className="min-w-0 flex-1 text-body text-text" aria-hidden>
                {t("dashboard.payrollDetails.adjustmentJob")}
              </span>
              <Select
                label={t("dashboard.payrollDetails.adjustmentJob")}
                hideLabel
                look="compact"
                className="min-w-0 max-w-[60%]"
                value={jobId ?? NO_JOB}
                onValueChange={(next) => edit({ jobId: next === NO_JOB ? null : next })}
                options={[
                  { value: NO_JOB, label: t("dashboard.payrollDetails.adjustmentNoSpecificJob") },
                  ...jobChoices.map((job) => ({ value: job.id, label: job.name })),
                ]}
              />
            </div>
          </ListSection>
        )}

        {context.allowsPayoutDateEditing && (
          <DateField className="mb-6" label={t("addShift.payment.date")} value={payoutDate} onValueChange={(next) => edit({ payoutDate: next })} />
        )}

        <ListSection footer={t("dashboard.payrollDetails.adjustmentEarnedRangeHelp")}>
          <ToggleRow title={t("dashboard.payrollDetails.adjustmentUseEarnedRange")} checked={useEarnedRange} onCheckedChange={(next) => edit({ useEarnedRange: next })} />
        </ListSection>
        <Collapse open={useEarnedRange}>
          <div className="grid gap-3 pb-6 sm:grid-cols-2">
            <DateField
              label={t("dashboard.payrollDetails.adjustmentEarnedFrom")}
              value={earnedFrom}
              onValueChange={(next) => edit({ earnedFrom: next })}
            />
            <DateField label={t("dashboard.payrollDetails.adjustmentEarnedTo")} value={earnedTo} onValueChange={(next) => edit({ earnedTo: next })} min={earnedFrom ?? undefined} />
          </div>
        </Collapse>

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
              onChange={(event) => edit({ note: event.target.value })}
              placeholder={t("dashboard.payrollDetails.adjustmentNote")}
              className="min-w-0 flex-1 resize-y bg-transparent outline-none placeholder:text-text-3"
            />
          </div>
        </div>

        <Collapse open={failed}>
          <p role="alert" className="pb-6 text-subheadline text-danger">
            {t("dashboard.payrollDetails.adjustmentSaveFailed")}
          </p>
        </Collapse>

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
      {/* Always in place, so choosing a row doesn't rewrap its text to make room for the check. */}
      <Check
        className={cn(
          "size-5 shrink-0 text-text-2 transition-[opacity,scale]",
          selected ? "scale-100 opacity-100 duration-200 ease-out" : "scale-75 opacity-0 duration-150 ease-in",
        )}
        aria-hidden
      />
    </button>
  );
}
