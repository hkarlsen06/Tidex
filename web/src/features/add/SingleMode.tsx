import { Info } from "lucide-react";
import { useMemo } from "react";
import { MultiDateCalendar } from "@/features/shifts/MultiDateCalendar";
import { conflictingDates } from "@/features/shifts/projection";
import { TimeRangeInput } from "@/features/shifts/TimeRangeInput";
import { MAX_TIME_CHIPS, TIME_HINT_PAIRS } from "@/features/shifts/timeInput";
import { t } from "@/i18n";
import type { ModeProps } from "./modes";
import { TotalsHeader } from "./TotalsHeader";

/** Single mode: pick any days across months, set one time range, and one shift is made per day. */
export function SingleMode({ draft, dispatch, data, pricing, year, month, today, currency }: ModeProps) {
  const selected = useMemo(() => new Set(draft.dates), [draft.dates]);
  const conflicts = useMemo(
    () => (draft.start && draft.end && pricing ? conflictingDates(draft.dates, draft.start, draft.end === "00:00" && draft.start !== "00:00" ? "24:00" : draft.end, pricing.existing) : new Set<string>()),
    [draft.dates, draft.start, draft.end, pricing],
  );
  return (
    <div className="grid gap-x-8 gap-y-4 md:grid-cols-[minmax(0,26rem)_minmax(0,22rem)] md:justify-center">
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
      <div className="flex flex-col gap-3 md:pt-9">
        {data.pairs.length < TIME_HINT_PAIRS && (
          <p className="flex items-center gap-1 text-caption text-text-3">
            <Info className="size-3.5 shrink-0" aria-hidden />
            {t("addShift.single.timeScopeHint")}
          </p>
        )}
        <TimeRangeInput start={draft.start} end={draft.end} onChange={({ start, end }) => dispatch({ type: "times", start, end })} chips={data.pairs.slice(0, MAX_TIME_CHIPS)} />
      </div>
    </div>
  );
}
