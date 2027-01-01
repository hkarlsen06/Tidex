import { Link } from "@tanstack/react-router";
import {
  type PayoutShiftBreakdown,
  type PricedShift,
  type PostDeductionPart,
  payoutShiftBreakdown,
  payoutTotalsByCurrency,
  isWageAddition,
  supplementSegmentTimeRange,
} from "@payroll";
import { ChevronDown, Plus, SlidersHorizontal } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import type { JobRow, PayrollAdjustmentRow } from "@/data/reads";
import { t } from "@/i18n";
import { PayrollAdjustmentFormSheet, type PayrollAdjustmentFormContext } from "@/features/payroll";
import { Button, cn, formatMoney, formatRate, Money, RowChevron, Sheet } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { Swap } from "@/ui/Swap";
import { WorkplaceName } from "./CardParts";
import { dayMonth, hoursText, monthYear } from "./format";
import { breakdownShifts, type HomePayout, isCalendarMonth, type PayoutLabel, payoutAmount, samePayout } from "./model";
import { LABELS } from "./PayoutCard";

// PayrollDetailsSheet: how a payout adds up, per workplace. Every figure comes from the engine
// (the breakdown's totals and payoutShiftBreakdown); this file only decides which rows show.

const MINUS = "−";

const money = (amount: number, currency: string) => formatMoney(amount, currency);
const negative = (amount: number, currency: string) => `${MINUS}${money(amount, currency)}`;
const signed = (amount: number, currency: string) =>
  `${amount < 0 ? MINUS : "+"}${money(Math.abs(amount), currency)}`;

/**
 * One workplace's part of the payout in one currency. A payout without breakdowns gets one with
 * only its totals. Adjustments entered in another currency than the job's get a section of their
 * own, so no figure adds two currencies.
 */
type Section = {
  key: string;
  /** Null for the totals-only fallback, which cannot take adjustments. */
  jobId: string | null;
  /** Holds the workplace's shifts and takes new adjustments; false for another currency's adjustments. */
  isJobCurrency: boolean;
  name: string;
  color: string | null;
  currency: string;
  payoutDate: string;
  gross: number;
  net: number | null;
  tax: number | null;
  taxEnabled: boolean;
  adjustments: PayrollAdjustmentRow[];
  periodStart: string | null;
  periodEnd: string | null;
  shifts: PricedShift[];
};

function sectionsOf(
  payout: HomePayout,
  shifts: readonly PricedShift[],
  jobs: readonly JobRow[],
  adjustments: readonly PayrollAdjustmentRow[],
  fallbackTitle: string,
): Section[] {
  if (payout.breakdowns.length === 0) {
    return [
      {
        key: payout.id,
        jobId: null,
        isJobCurrency: true,
        name: payout.jobName ?? fallbackTitle,
        color: payout.colorHex,
        currency: payout.currency,
        payoutDate: payout.payoutDate,
        gross: payout.gross,
        net: payout.net,
        tax: payout.tax,
        taxEnabled: payout.taxEnabled,
        adjustments: [],
        periodStart: null,
        periodEnd: null,
        shifts: [],
      },
    ];
  }
  const defaultJobId = jobs.find((job) => job.is_default)?.id ?? null;
  const byId = new Map(adjustments.map((a) => [a.id, a]));
  return payout.breakdowns.flatMap((b) =>
    b.totalsByCurrency.map((total) => {
      const isJobCurrency = total.currency === b.currency;
      return {
        key: isJobCurrency ? b.jobId : `${b.jobId}-${total.currency}`,
        jobId: b.jobId,
        isJobCurrency,
        name: isJobCurrency ? b.jobName : `${b.jobName} · ${total.currency}`,
        color: b.colorHex,
        currency: total.currency,
        payoutDate: b.payoutDate,
        gross: total.gross,
        net: total.net,
        tax: total.tax,
        // The workplace's tax setting, so its adjustments sort into before and after tax alike.
        taxEnabled: b.taxEnabled,
        adjustments: b.adjustments.flatMap((a) => (a.currency === total.currency ? (byId.get(a.id) ?? []) : [])),
        periodStart: isJobCurrency ? b.earningsPeriodStart : null,
        periodEnd: isJobCurrency ? b.earningsPeriodEnd : null,
        shifts: isJobCurrency ? breakdownShifts(shifts, b, defaultJobId) : [],
      };
    }),
  );
}

export function PayoutDetailsSheet({
  open,
  onOpenChange,
  payout,
  label,
  previousPayout,
  payoutShifts,
  jobs,
  adjustments,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  payout: HomePayout;
  /** The card's title, which a payout without workplaces takes as its section name. */
  label: PayoutLabel;
  previousPayout: HomePayout | null;
  payoutShifts: PricedShift[];
  jobs: JobRow[];
  adjustments: PayrollAdjustmentRow[];
}) {
  const [showPrevious, setShowPrevious] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [form, setForm] = useState<PayrollAdjustmentFormContext | null>(null);

  useEffect(() => {
    if (!open) setShowPrevious(false);
  }, [open]);

  const canShowPrevious = previousPayout !== null && !samePayout(payout, previousPayout);
  const shown = showPrevious && canShowPrevious ? previousPayout : payout;
  const sections = sectionsOf(shown, payoutShifts, jobs, adjustments, t(LABELS[shown === payout ? label : "previousPayout"]));

  const toggle = (key: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const jobOptions = sections.flatMap((s) => (s.jobId && s.isJobCurrency ? [{ id: s.jobId, name: s.name, color: s.color }] : []));
  const openForm = (section: Section, adjustment?: PayrollAdjustmentRow) => {
    if (!section.jobId) return;
    setForm({
      jobId: section.jobId,
      currency: section.currency,
      taxEnabled: section.taxEnabled,
      payoutDate: section.payoutDate,
      jobOptions,
      adjustment,
      allowsPayoutDateEditing: false,
    });
  };

  // One total per currency: workplaces paid in different currencies are never added together.
  const totals = payoutTotalsByCurrency(shown).map((total) => {
    const taxBases = new Set(sections.filter((s) => s.currency === total.currency).map((s) => s.taxEnabled));
    const mixedBasis = taxBases.size > 1;
    const label = mixedBasis
      ? t("dashboard.payrollDetails.totalEstimate")
      : total.taxEnabled
        ? t("dashboard.payrollDetails.totalNet.afterTax")
        : t("dashboard.payrollDetails.totalBeforeTax");
    return { ...total, label, mixedBasis };
  });

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange} size="lg" title={t("dashboard.payrollDetails.title")}>
        <div className="flex flex-col gap-3 pt-2">
          <Collapse open={canShowPrevious && !showPrevious} gap={12} className="flex">
            <Button variant="plain" className="-mt-1" onClick={() => setShowPrevious(true)}>
              {t("dashboard.seePreviousPayout")}
            </Button>
          </Collapse>
          {/* The previous payout crossfades in where this one was, and the sheet glides to its height. */}
          <Swap id={shown === payout ? "current" : "previous"}>
            <div className="flex flex-col gap-3">
              {sections.map((section, index) => (
                <div key={section.key} className="flex flex-col gap-3">
                  {index > 0 && <hr className="my-2 border-t-2 border-separator" />}
                  <SectionView section={section} expanded={expanded} toggle={toggle} onAdd={() => openForm(section)} onEdit={(a) => openForm(section, a)} onClose={() => onOpenChange(false)} />
                </div>
              ))}
              {sections.length > 1 && (
                <>
                  <hr className="my-2 border-t-2 border-separator" />
                  {totals.map((total) => (
                    <div key={total.currency} className="flex flex-col gap-3" data-testid="payout-total">
                      {(total.tax ?? 0) > 0 && (
                        <>
                          <Row label={t("dashboard.payrollDetails.totalGross")} value={money(total.gross, total.currency)} />
                          <Row label={t("dashboard.payrollDetails.totalTax")} value={negative(total.tax ?? 0, total.currency)} />
                        </>
                      )}
                      <Highlight label={total.label} amount={payoutAmount(total)} currency={total.currency} />
                    </div>
                  ))}
                  {totals.some((total) => total.mixedBasis) && <p className="label-inset-lg text-footnote text-text-2">{t("dashboard.payrollDetails.mixedBasisNote")}</p>}
                </>
              )}
            </div>
          </Swap>
          <p className="label-inset-lg mt-3 text-footnote text-text-2">{t("dashboard.payrollDetails.estimateHelp")}</p>
        </div>
      </Sheet>
      <PayrollAdjustmentFormSheet open={form !== null} onOpenChange={(next) => !next && setForm(null)} context={form} />
    </>
  );
}

function Row({ label, value, strong }: { label: ReactNode; value: ReactNode; strong?: boolean; }) {
  return (
    <div className="label-inset-lg flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 wrap-anywhere">
      <span className={cn("min-w-0", strong ? "text-body font-medium text-text" : "text-subheadline text-text-2")}>{label}</span>
      <span className="tabular-nums ms-auto max-w-full text-end text-body font-medium wrap-anywhere text-text">{value}</span>
    </div>
  );
}

function Highlight({ label, amount, currency }: { label: ReactNode; amount: number; currency: string }) {
  return (
    <div className="label-inset-lg flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 wrap-anywhere">
      <span className="text-body font-medium text-text">{label}</span>
      <Money amount={amount} currency={currency} className="text-title3 font-semibold text-text" />
    </div>
  );
}

/** A total that opens to its lines, when it has any. */
function ExpandRow({
  label,
  value,
  open,
  onToggle,
  testId,
  children,
}: {
  label: ReactNode;
  value: ReactNode;
  open: boolean;
  onToggle?: () => void;
  testId?: string;
  children?: ReactNode;
}) {
  const content = (
    <>
      <span className="flex min-w-0 items-center gap-1.5 text-subheadline text-text-2">
        {label}
        {onToggle && <ChevronDown className={cn("size-3.5 shrink-0 text-text-3 transition-transform motion-reduce:transition-none", open && "rotate-180")} aria-hidden />}
      </span>
      <span className="tabular-nums ms-auto max-w-full text-end text-body font-medium wrap-anywhere text-text">{value}</span>
    </>
  );
  return (
    <div className="flex flex-col gap-2">
      {onToggle ? (
        <button
          type="button"
          data-testid={testId}
          aria-expanded={open}
          onClick={onToggle}
          className="row-interactive label-inset-lg flex min-h-11 w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-sm text-start"
        >
          {content}
        </button>
      ) : (
        <div className="label-inset-lg flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 wrap-anywhere" data-testid={testId}>{content}</div>
      )}
      <Collapse open={open} gap={8}>
        <div className="flex flex-col gap-2">{children}</div>
      </Collapse>
    </div>
  );
}

function DetailLine({ title, detail, amount }: { title: ReactNode; detail?: ReactNode; amount: string }) {
  return (
    <div className="label-inset-lg" dir="auto">
      <div className="flex items-start justify-between gap-3 ps-4">
      <span className="min-w-0">
        <span className="block text-footnote text-text">{title}</span>
        {detail && <span className="tabular-nums block text-footnote text-text-3">{detail}</span>}
      </span>
      <span className="tabular-nums shrink-0 text-footnote text-text">{amount}</span>
      </div>
    </div>
  );
}

const timesRate = (hours: number, rate: number, currency: string) => `${hoursText(hours)} × ${formatRate(rate, currency)}`;

function earningsPeriodText(start: string, end: string | null) {
  return isCalendarMonth(start, end)
    ? t("dashboard.payrollDetails.earningsPeriod", monthYear(start))
    : t("dashboard.payrollDetails.earningsPeriodRange", dayMonth(start), dayMonth(end ?? start));
}

function partLine(part: PostDeductionPart, currency: string) {
  const amount = negative(part.amount, currency);
  if (part.kind === "base") {
    const value = part.rate !== null ? timesRate(part.hours, part.rate, currency) : hoursText(part.hours);
    return <DetailLine key={part.id} title={t("shifts.breakDeduction.part.basePay")} detail={`${t("shifts.breakDeduction")} · ${value}`} amount={amount} />;
  }
  if (part.segment) {
    return (
      <DetailLine
        key={part.id}
        title={t(isWageAddition(part.segment) ? "shifts.wageAddition" : "shifts.breakDeduction.part.supplement")}
        detail={`${isWageAddition(part.segment) ? t("shifts.breakDeduction") : supplementSegmentTimeRange(part.segment)} · ${timesRate(part.hours, part.segment.rate, currency)}`}
        amount={amount}
      />
    );
  }
  return <DetailLine key={part.id} title={t("shifts.breakDeduction.part.supplement")} detail={timesRate(part.hours, part.rate ?? 0, currency)} amount={amount} />;
}

function SectionView({
  section,
  expanded,
  toggle,
  onAdd,
  onEdit,
  onClose,
}: {
  section: Section;
  expanded: ReadonlySet<string>;
  toggle: (key: string) => void;
  onAdd: () => void;
  onEdit: (adjustment: PayrollAdjustmentRow) => void;
  onClose: () => void;
}) {
  const { currency, taxEnabled } = section;
  const canCreate = section.jobId !== null && section.isJobCurrency;
  const shiftParts: PayoutShiftBreakdown | null = !section.isJobCurrency
    ? null
    : section.jobId === null
      ? { basePay: section.gross, supplementPay: 0, postDeductions: 0, supplementLines: [], postDeductionParts: [] }
      : payoutShiftBreakdown(section.shifts);

  const taxable = taxEnabled ? section.adjustments.filter((a) => a.tax_treatment !== "net_manual") : [];
  const direct = taxEnabled ? section.adjustments.filter((a) => a.tax_treatment === "net_manual") : section.adjustments;
  const showTaxable = taxEnabled && (taxable.length > 0 || canCreate);
  const showDirect = taxEnabled ? direct.length > 0 : direct.length > 0 || canCreate;
  const directTotal = direct.reduce((sum, a) => sum + a.amount, 0);
  const hasTax = taxEnabled && section.tax !== null && section.tax > 0;
  const hasOvertime = shiftParts?.supplementLines.some((line) => line.isOvertime) ?? false;
  const supplementKey = `${section.key}-supplements`;
  const breakKey = `${section.key}-break`;

  return (
    <div className="flex flex-col gap-3" data-testid="payout-details-section">
      <div className="label-inset-lg flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
        <h3 className="min-w-0">
          <WorkplaceName name={section.name} color={section.color} />
        </h3>
        <span className="text-subheadline text-text-3">{dayMonth(section.payoutDate)}</span>
      </div>
      {section.periodStart && <p className="label-inset-lg text-footnote text-text-2">{earningsPeriodText(section.periodStart, section.periodEnd)}</p>}

      {shiftParts && <Row strong label={t("shifts.basePay")} value={money(shiftParts.basePay, currency)} />}

      {shiftParts && shiftParts.supplementPay > 0 && (
        <ExpandRow
          label={hasOvertime ? t("shifts.supplementsAndOvertime") : t("shifts.totalSupplement")}
          value={signed(shiftParts.supplementPay, currency)}
          open={expanded.has(supplementKey)}
          onToggle={shiftParts.supplementLines.length > 0 ? () => toggle(supplementKey) : undefined}
          testId="payroll-details.supplements"
        >
          {shiftParts.supplementLines.map((line) => (
            <DetailLine
              key={line.id}
              title={
                isWageAddition(line)
                  ? t("shifts.wageAddition")
                  : [line.isOvertime ? t("shifts.overtimeLabel") : null, supplementSegmentTimeRange(line)].filter(Boolean).join(" · ")
              }
              detail={timesRate(line.hours, line.rate, currency)}
              amount={money(line.amount, currency)}
            />
          ))}
        </ExpandRow>
      )}

      {shiftParts && shiftParts.postDeductions > 0 && (
        <ExpandRow
          label={t("shifts.breakDeduction")}
          value={negative(shiftParts.postDeductions, currency)}
          open={expanded.has(breakKey)}
          onToggle={shiftParts.postDeductionParts.length > 0 ? () => toggle(breakKey) : undefined}
        >
          {shiftParts.postDeductionParts.map((part) => partLine(part, currency))}
        </ExpandRow>
      )}

      {showTaxable && (
        <AdjustmentGroup
          id={`${section.key}-taxable`}
          label={t("dashboard.payrollDetails.adjustmentsBeforeTax")}
          adjustments={taxable}
          currency={currency}
          expanded={expanded}
          toggle={toggle}
          onAdd={canCreate ? onAdd : undefined}
          onEdit={onEdit}
        />
      )}

      {hasTax && section.tax !== null && (
        <>
          <hr />
          <Row strong label={t("dashboard.payrollDetails.gross")} value={money(section.gross - directTotal, currency)} />
          <Row label={t("dashboard.payrollDetails.estimatedTax")} value={negative(section.tax, currency)} />
        </>
      )}

      {showDirect && (
        <AdjustmentGroup
          id={`${section.key}-directPayout`}
          label={t(taxEnabled ? "dashboard.payrollDetails.adjustmentsAfterTax" : "dashboard.payrollDetails.adjustments")}
          adjustments={direct}
          currency={currency}
          expanded={expanded}
          toggle={toggle}
          onAdd={!taxEnabled && canCreate ? onAdd : undefined}
          onEdit={onEdit}
        />
      )}

      <hr />
      <Highlight label={t(taxEnabled ? "dashboard.payrollDetails.net" : "dashboard.payrollDetails.beforeTax")} amount={payoutAmount(section)} currency={currency} />

      {!taxEnabled && section.isJobCurrency && <p className="label-inset-lg text-footnote text-text-2">{t("settings.pay.review.taxOff")}</p>}

      {section.jobId && section.periodStart && (
        <Link
          to="/settings/jobs/$jobId"
          params={{ jobId: section.jobId }}
          search={{ date: section.periodStart }}
          onClick={onClose}
          className="label-inset-lg flex min-h-11 w-full items-center gap-2 rounded-md text-callout font-medium text-link hover:underline"
        >
          <SlidersHorizontal className="size-4 shrink-0" aria-hidden />
          <span className="flex-1">{t("settings.pay.review.open")}</span>
          <RowChevron />
        </Link>
      )}
    </div>
  );
}

const CATEGORY_LABELS = {
  retro_pay: "dashboard.payrollDetails.adjustmentRetroPay",
  bonus: "dashboard.payrollDetails.adjustmentBonus",
  correction: "dashboard.payrollDetails.adjustmentCorrection",
  other: "dashboard.payrollDetails.adjustmentOther",
} as const;

function AdjustmentGroup({
  id,
  label,
  adjustments,
  currency,
  expanded,
  toggle,
  onAdd,
  onEdit,
}: {
  id: string;
  label: string;
  adjustments: PayrollAdjustmentRow[];
  currency: string;
  expanded: ReadonlySet<string>;
  toggle: (key: string) => void;
  onAdd?: () => void;
  onEdit: (adjustment: PayrollAdjustmentRow) => void;
}) {
  const total = adjustments.reduce((sum, a) => sum + a.amount, 0);
  return (
    <ExpandRow
      label={label}
      value={total === 0 ? "–" : signed(total, currency)}
      open={expanded.has(id)}
      onToggle={() => toggle(id)}
      testId={`payout-details-${id}`}
    >
      {adjustments.map((a) => (
        <AdjustmentCard key={a.id} adjustment={a} currency={currency} onEdit={() => onEdit(a)} />
      ))}
      {onAdd && (
        <button
          type="button"
          onClick={onAdd}
          className="pressable flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-brand/10 py-2 text-callout font-medium text-text-2 hover:bg-brand/15"
        >
          <Plus className="size-3.5" aria-hidden />
          {t("dashboard.payrollDetails.addAdjustment")}
        </button>
      )}
    </ExpandRow>
  );
}

function AdjustmentCard({ adjustment, currency, onEdit }: { adjustment: PayrollAdjustmentRow; currency: string; onEdit: () => void }) {
  const [curatedOpen, setCuratedOpen] = useState(false);
  const curatedNote = adjustment.curated_note?.trim();
  const curatedDescription = adjustment.curated_description?.trim();
  const link = safeUrl(adjustment.curated_link);
  const linkTitle = adjustment.curated_link_title?.trim() || t("dashboard.payroll.details.curatedLinkFallback");
  return (
    <div>
      <button
        type="button"
        onClick={onEdit}
        title={t("dashboard.payrollDetails.editAdjustment")}
        data-testid="payout-details-adjustment"
        className="pressable flex w-full flex-col gap-1 rounded-lg bg-surface-2/40 p-3 text-start hover:bg-surface-2/70"
      >
        <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 wrap-anywhere">
          <span className="min-w-0 truncate text-callout font-semibold text-text">{t(CATEGORY_LABELS[adjustment.category])}</span>
          <span className="tabular-nums shrink-0 text-callout font-semibold text-text">{money(adjustment.amount, currency)}</span>
        </span>
        <span className="line-clamp-3 text-footnote wrap-anywhere text-text-2">{adjustment.description}</span>
      </button>
      {curatedNote &&
        (curatedDescription ? (
          <button type="button" onClick={() => setCuratedOpen(true)} className="px-3 pt-1 pb-2 text-start text-footnote text-link hover:underline">
            {curatedNote}
          </button>
        ) : link ? (
          <a href={link} target="_blank" rel="noopener noreferrer" className="block px-3 pt-1 pb-2 text-footnote text-link hover:underline">
            {curatedNote}
          </a>
        ) : (
          <p className="px-3 pt-1 pb-2 text-footnote text-link">{curatedNote}</p>
        ))}
      {curatedDescription && (
        <Sheet open={curatedOpen} onOpenChange={setCuratedOpen} size="sm" title={adjustment.description}>
          <p className="label-inset-lg pt-2 text-body whitespace-pre-line text-text">{curatedDescription}</p>
          {link && (
            <a
              href={link}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 flex min-h-11 w-full items-center justify-center rounded-md bg-brand/10 py-2 text-callout font-medium text-link"
            >
              {linkTitle}
            </a>
          )}
        </Sheet>
      )}
    </div>
  );
}

/** Admin-written links open only when they are http(s). */
function safeUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}
