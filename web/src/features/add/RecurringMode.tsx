import { useMemo } from "react";
import { AnchorCalendar, EndConditionPicker, RepeatIntervalPicker, WeekdayChipBar } from "@/features/shifts/RecurringPatternControls";
import { conflictingDates, projectMonth } from "@/features/shifts/projection";
import { TimeRangeInput } from "@/features/shifts/TimeRangeInput";
import { MAX_TIME_CHIPS } from "@/features/shifts/timeInput";
import { t } from "@/i18n";
import type { ModeProps } from "./modes";
import { TotalsHeader } from "./TotalsHeader";

/** Recurring mode: one anchor date per weekday, a time range, how often, and when it ends. */
export function RecurringMode({ draft, dispatch, data, pricing, year, month, today, currency }: ModeProps) {
  const conflicts = useMemo(() => {
    if (!draft.start || !draft.end || !pricing) return new Set<string>();
    const projected = projectMonth({ selectedDays: draft.days, interval: draft.interval, endCondition: draft.endCondition }, year, month);
    return conflictingDates(projected, draft.start, draft.end === "00:00" && draft.start !== "00:00" ? "24:00" : draft.end, pricing.existing);
  }, [draft.days, draft.interval, draft.endCondition, draft.start, draft.end, pricing, year, month]);
  return (
    <div className="flex flex-col gap-6">
      <h2 className="text-title2 font-bold text-text">{t("addShift.recurring.header")}</h2>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,22rem)] lg:justify-center">
        <div className="flex flex-col gap-2">
          <TotalsHeader totals={pricing?.totals ?? null} currency={currency} />
          <AnchorCalendar
            year={year}
            month={month}
            today={today}
            days={draft.days}
            interval={draft.interval}
            endCondition={draft.endCondition}
            onToggleAnchor={(date) => dispatch({ type: "toggleAnchor", date })}
            conflicts={conflicts}
            hours={pricing?.hours}
            amounts={pricing?.amounts}
          />
          <WeekdayChipBar days={draft.days} onRemove={(key) => dispatch({ type: "removeAnchor", key })} />
        </div>
        <div className="flex flex-col gap-6">
          <TimeRangeInput start={draft.start} end={draft.end} onChange={({ start, end }) => dispatch({ type: "times", start, end })} chips={data.pairs.slice(0, MAX_TIME_CHIPS)} />
          <RepeatIntervalPicker interval={draft.interval} onChange={(interval) => dispatch({ type: "interval", interval })} />
          <EndConditionPicker value={draft.endCondition} today={today} onChange={(endCondition) => dispatch({ type: "endCondition", endCondition })} />
        </div>
      </div>
    </div>
  );
}
