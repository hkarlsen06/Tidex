import { isWageAddition, type PricedShift, supplementSegmentTimeRange } from "@payroll";
import { ChevronDown } from "lucide-react";
import { type ReactNode, useState } from "react";
import { t } from "@/i18n";
import { cn, formatMoney, formatRate } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { hoursText } from "@/features/home/format";
import { formatDate } from "@/features/shifts/dates";
import { shiftBreakdown } from "./breakdown";

function Row({ label, value, tone, children }: { label: ReactNode; value: string; tone?: "danger"; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2.5">
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-subheadline wrap-anywhere text-text-2">{label}</span>
      <span className={cn("ms-auto text-end text-subheadline font-medium tabular-nums", tone === "danger" ? "text-danger" : "text-text")}>{value}</span>
      {children}
    </div>
  );
}

function Expandable({ label, value, tone, badge, children }: { label: string; value: string; tone?: "danger"; badge?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        className="row-interactive flex min-h-11 w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-sm text-start"
        onClick={() => setOpen((o) => !o)}
      >
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-subheadline wrap-anywhere text-text-2">
          {label}
          <ChevronDown className={cn("size-4 text-text-3 transition-transform duration-250 ease-spring motion-reduce:transition-none", open && "rotate-180")} aria-hidden />
          {badge}
        </span>
        <span className={cn("ms-auto text-end text-subheadline font-medium tabular-nums", tone === "danger" ? "text-danger" : "text-text")}>{value}</span>
      </button>
      <Collapse open={open}>
        <div className="flex flex-col gap-2 pb-2">{children}</div>
      </Collapse>
    </div>
  );
}

function DetailCard({ title, detail, value, amount }: { title?: string; detail?: string; value: string; amount: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg bg-surface-2 px-3 py-2">
      <div className="min-w-0">
        {title && <p className="text-footnote text-text-3">{title}</p>}
        {detail && (
          <p className="text-footnote text-text-2" dir="ltr">
            {detail}
          </p>
        )}
        <p className="text-footnote text-text-3 tabular-nums">{value}</p>
      </div>
      <span className="text-footnote font-medium text-text tabular-nums">{amount}</span>
    </div>
  );
}

/** The rows that add up to the headline pay, then the tax date note. ShiftDetailsSheet.earningsSection. */
export function ShiftEarnings({ priced, currency, customized }: { priced: PricedShift; currency: string; customized: boolean }) {
  const breakdown = shiftBreakdown(priced);
  const money = (amount: number) => formatMoney(amount, currency);
  const explanation = {
    custom_pause_windows: "shifts.breakDeduction.explanation.exactPause",
    automatic_break:
      priced.computed.breakAudit.method === "proportional"
        ? "shifts.breakDeduction.explanation.proportional"
        : priced.computed.breakAudit.method === "base_only"
          ? "shifts.breakDeduction.explanation.baseOnly"
          : priced.computed.breakAudit.method === "end_of_shift"
            ? "shifts.breakDeduction.explanation.endOfShift"
            : "shifts.breakDeduction.explanation.generic",
    none: "shifts.breakDeduction.explanation.generic",
  } as const;
  const audit = priced.computed.breakAudit;
  const fixedWindow = audit.source === "automatic_break" && audit.method === "fixed_offset" ? audit.appliedPauseWindows?.[0] : undefined;
  const explanationText = fixedWindow
    ? t("shifts.breakDeduction.explanation.fixedOffset", fixedWindow.start, fixedWindow.end)
    : t(explanation[audit.source]);
  const context = priced.calculationContext;
  // A shift with its own supplements keeps the row at 0, so its badge explains why the job's supplements are missing.
  const showsComponents = breakdown.hasComponents || customized;
  const showsCard = showsComponents || breakdown.tax !== null;
  const customizedBadge = customized && (
    <span className="rounded-full bg-brand/15 px-2 py-0.5 text-caption2 font-semibold text-link">{t("shifts.customized")}</span>
  );

  return (
    <div className="flex flex-col gap-3" data-testid="shift-earnings">
      {showsCard && (
        <div className="divide-y divide-separator rounded-lg bg-surface px-4 shadow-subtle">
          {showsComponents && (
            <>
              <Row label={t("shifts.basePay")} value={money(breakdown.base)} />
              {customized && breakdown.supplement.segments.length === 0 && (
                <Row label={<>{t("shifts.totalSupplement")}{customizedBadge}</>} value={money(0)} />
              )}
              {breakdown.supplement.segments.length > 0 && (
                <Expandable
                  label={t("shifts.totalSupplement")}
                  value={money(breakdown.supplement.amount)}
                  badge={customizedBadge}
                >
                  {breakdown.supplement.segments.map((segment) => (
                    <DetailCard
                      key={segment.id}
                      title={isWageAddition(segment) ? t("shifts.wageAddition") : undefined}
                      detail={isWageAddition(segment) ? undefined : supplementSegmentTimeRange(segment)}
                      value={`${hoursText(segment.hours)} × ${formatRate(segment.rate, currency)}`}
                      amount={money(segment.hours * segment.rate)}
                    />
                  ))}
                </Expandable>
              )}
              {breakdown.overtime.segments.length > 0 && (
                <Expandable label={t("shifts.overtimeLabel")} value={money(breakdown.overtime.amount)}>
                  {breakdown.overtime.segments.map((segment) => (
                    <DetailCard
                      key={segment.id}
                      title={t("shifts.overtimeLabel")}
                      detail={supplementSegmentTimeRange(segment)}
                      value={`${hoursText(segment.hours)} × ${formatRate(segment.rate, currency)}`}
                      amount={money(segment.hours * segment.rate)}
                    />
                  ))}
                </Expandable>
              )}
              {breakdown.breakDeduction &&
                (breakdown.breakDeduction.parts.length > 1 ? (
                  <Expandable label={t("shifts.breakDeduction")} value={`−${money(breakdown.breakDeduction.amount)}`} tone="danger">
                    {breakdown.breakDeduction.parts.map((part) =>
                      part.kind === "base" ? (
                        <DetailCard
                          key="base"
                          title={t("shifts.breakDeduction.part.basePay")}
                          detail={t("shifts.breakDeduction")}
                          value={part.rate === null ? hoursText(part.hours) : `${hoursText(part.hours)} × ${formatRate(part.rate, currency)}`}
                          amount={`−${money(part.amount)}`}
                        />
                      ) : (
                        <DetailCard
                          key={part.segment.id}
                          title={t(isWageAddition(part.segment) ? "shifts.wageAddition" : "shifts.breakDeduction.part.supplement")}
                          detail={isWageAddition(part.segment) ? t("shifts.breakDeduction") : supplementSegmentTimeRange(part.segment)}
                          value={`${hoursText(part.hours)} × ${formatRate(part.rate, currency)}`}
                          amount={`−${money(part.amount)}`}
                        />
                      ),
                    )}
                    <p className="text-caption text-text-3">{explanationText}</p>
                  </Expandable>
                ) : (
                  <Row label={t("shifts.breakDeduction")} value={`−${money(breakdown.breakDeduction.amount)}`} tone="danger" />
                ))}
            </>
          )}
          {breakdown.tax && (
            <>
              <Row label={t("shifts.grossPay")} value={money(breakdown.tax.gross)} />
              <Row label={t("shifts.taxDeduction")} value={`−${money(breakdown.tax.amount)}`} tone="danger" />
            </>
          )}
          {/* The total: a heavier line, then the pay the headline shows. */}
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t-2! border-border! py-3" data-testid="shift-earnings.total">
            <span className="min-w-0 text-body font-semibold wrap-anywhere text-text">= {t(breakdown.headline.net ? "shifts.netPay" : "shifts.grossPay")}</span>
            <span className="ms-auto text-end text-body font-semibold tabular-nums text-text">{money(breakdown.headline.amount)}</span>
          </div>
        </div>
      )}
      {context && (
        <div className="px-4 text-footnote text-text-2">
          <p>{t("settings.pay.review.taxDate", formatDate(context.scheduledPayoutDate, { day: "numeric", month: "long", year: "numeric" }))}</p>
          {context.halfTaxApplied && <p>{t("settings.pay.review.halfTax")}</p>}
        </div>
      )}
    </div>
  );
}
