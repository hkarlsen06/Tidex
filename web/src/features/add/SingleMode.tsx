import { storedEndTime } from "@/features/shifts/time";
import { Info } from "lucide-react";
import { useMemo } from "react";
import { MultiDateCalendar } from "@/features/shifts/MultiDateCalendar";
import { conflictingDates } from "@/features/shifts/projection";
import { TimeRangeInput } from "@/features/shifts/TimeRangeInput";
import { MAX_TIME_CHIPS, TIME_HINT_PAIRS } from "@/features/shifts/timeInput";
import { t } from "@/i18n";
import { Collapse } from "@/ui/Collapse";
import { MODE_GRID, type ModeProps } from "./modes";
import type { PaymentSuggestion } from "./paymentSuggestion";
import { TotalsHeader } from "./TotalsHeader";

/** Single mode: pick any days across months, set one time range, and one shift is made per day. */
export function SingleMode({
  draft,
  dispatch,
  data,
  pricing,
  year,
  month,
  today,
  currency,
  payment,
  onProposePayment,
}: ModeProps & { payment: PaymentSuggestion | null; onProposePayment: () => void }) {
  const selected = useMemo(() => new Set(draft.dates), [draft.dates]);
  const conflicts = useMemo(
    () => (draft.start && draft.end && pricing ? conflictingDates(draft.dates, draft.start, storedEndTime(draft.end, draft.start), pricing.existing) : new Set<string>()),
    [draft.dates, draft.start, draft.end, pricing],
  );
  return (
    <div className={`${MODE_GRID} gap-y-4`}>
      <div>
        <TotalsHeader totals={pricing?.totals ?? null} currency={currency} />
        <MultiDateCalendar
          year={year}
          month={month}
          today={today}
          selected={selected}
          onTapDate={(date) => dispatch({ type: "toggleDate", date })}
          onDragSelect={(next) => dispatch({ type: "dates", dates: next })}
          conflicts={conflicts}
          hours={pricing?.hours}
          amounts={pricing?.amounts}
          label={t("addShift.modeSingle")}
        />
      </div>
      <div className="flex flex-col gap-3 lg:pt-9">
        <Collapse open={data.pairs.length < TIME_HINT_PAIRS} gap={12}>
          <p className="label-inset-lg flex items-center gap-1 text-caption text-text-3">
            <Info className="size-3.5 shrink-0" aria-hidden />
            {t("addShift.single.timeScopeHint")}
          </p>
        </Collapse>
        <TimeRangeInput start={draft.start} end={draft.end} onChange={({ start, end }) => dispatch({ type: "times", start, end })} chips={data.pairs.slice(0, MAX_TIME_CHIPS)} />
        <Collapse open={payment !== null} gap={12}>
          {payment && (
            <div className="flex flex-col items-start gap-1 rounded-lg bg-surface p-4" role="status" data-testid="payment-suggestion">
              <p className="text-callout font-semibold text-text">{t("addShift.payment.title")}</p>
              <p className="text-footnote text-text-2">{t(payment.reason)}</p>
              <button
                type="button"
                onClick={onProposePayment}
                disabled={payment.gross === null}
                className="press-control -mx-1 min-h-11 rounded-md px-1 text-start text-callout font-medium text-link underline-offset-2 hover:underline disabled:opacity-50"
              >
                {t("addShift.payment.action")}
              </button>
            </div>
          )}
        </Collapse>
      </div>
    </div>
  );
}
