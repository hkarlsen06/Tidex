import { storedEndTime } from "@/features/shifts/time";
import { useMemo } from "react";
import { AnchorCalendar, EndConditionPicker, RepeatIntervalPicker, WeekdayChipBar } from "@/features/shifts/RecurringPatternControls";
import { conflictingDates, projectMonth } from "@/features/shifts/projection";
import { TimeRangeInput } from "@/features/shifts/TimeRangeInput";
import { MAX_TIME_CHIPS } from "@/features/shifts/timeInput";
import { t } from "@/i18n";
import { MODE_GRID, type ModeProps } from "./modes";
import { TotalsHeader } from "./TotalsHeader";

/** Recurring mode: one anchor date per weekday, a time range, how often, and when it ends. */
export function RecurringMode({ draft, dispatch, data, pricing, year, month, today, currency }: ModeProps) {
  const conflicts = useMemo(() => {
    if (!draft.start || !draft.end || !pricing) return new Set<string>();
    const projected = projectMonth({ selectedDays: draft.days, interval: draft.interval, endCondition: draft.endCondition }, year, month);
    return conflictingDates(projected, draft.start, storedEndTime(draft.end, draft.start), pricing.existing);
  }, [draft.days, draft.interval, draft.endCondition, draft.start, draft.end, pricing, year, month]);
  // The heading spans both columns, so on wide screens it starts where the calendar does.
  return (
    <div className={`${MODE_GRID} gap-y-6`}>
      <h2 className="label-inset-lg text-title2 font-bold text-text lg:col-span-2">{t("addShift.recurring.header")}</h2>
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
      {/* Past the totals, so the times line up with the calendar as they do in Single mode. */}
      <div className="flex flex-col gap-6 lg:pt-9">
        <TimeRangeInput start={draft.start} end={draft.end} onChange={({ start, end }) => dispatch({ type: "times", start, end })} chips={data.pairs.slice(0, MAX_TIME_CHIPS)} />
        <RepeatIntervalPicker interval={draft.interval} onChange={(interval) => dispatch({ type: "interval", interval })} />
        <EndConditionPicker value={draft.endCondition} today={today} onChange={(endCondition) => dispatch({ type: "endCondition", endCondition })} />
      </div>
    </div>
  );
}
