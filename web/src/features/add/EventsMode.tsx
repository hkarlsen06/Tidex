import { ArrowLeftRight } from "lucide-react";
import { useMemo } from "react";
import { EventReminderEditor } from "@/features/shifts/EventReminderEditor";
import { formatDate } from "@/features/shifts/dates";
import { MultiDateCalendar } from "@/features/shifts/MultiDateCalendar";
import { TimeRangeInput } from "@/features/shifts/TimeRangeInput";
import { storedEndTime } from "@/features/shifts/time";
import type { TimePair } from "@/features/shifts/timeInput";
import { t } from "@/i18n";
import { inputBox, ToggleRow } from "@/ui";
import { eventDays } from "./model";
import type { ModeProps } from "./modes";

const rangeSummary = (start: string, end: string) =>
  start === end
    ? formatDate(start, { weekday: "long", day: "numeric", month: "long" })
    : `${formatDate(start, { day: "numeric", month: "short" })} - ${formatDate(end, { day: "numeric", month: "short" })}`;

/** Events mode: a private note on one day with a time range, or on a run of days, with up to four reminders. */
export function EventsMode({
  draft,
  dispatch,
  year,
  month,
  today,
  chips,
}: Pick<ModeProps, "draft" | "dispatch" | "year" | "month" | "today"> & { chips: readonly TimePair[] }) {
  const { event } = draft;
  const selected = useMemo(() => new Set(eventDays(event)), [event]);
  const crossesMidnight = !event.allDay && draft.start !== null && draft.end !== null && !(storedEndTime(draft.end, draft.start) > draft.start);
  const first = event.startDate <= event.endDate ? event.startDate : event.endDate;
  const last = event.startDate <= event.endDate ? event.endDate : event.startDate;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,22rem)] lg:justify-center">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <label htmlFor="event-note" className="text-title2 font-bold text-text">
            {t("addShift.event.note.title")}
          </label>
          <textarea
            id="event-note"
            value={event.note}
            onChange={(e) => dispatch({ type: "note", note: e.target.value })}
            placeholder={t("addShift.submitRequirements.eventNote")}
            rows={3}
            className={`${inputBox} min-h-28 resize-y items-start py-3`}
          />
        </div>
        <div className="overflow-hidden rounded-lg bg-surface">
          <ToggleRow title={t("addShift.event.allDay")} checked={event.allDay} onCheckedChange={(allDay) => dispatch({ type: "allDay", allDay })} />
        </div>
        <MultiDateCalendar
          year={year}
          month={month}
          today={today}
          selected={selected}
          onTapDate={(date) => dispatch({ type: "eventDay", date })}
          emphasis="subtle"
          checkmark={false}
          label={t("addShift.mode.events")}
        />
      </div>
      <div className="flex flex-col gap-4 lg:pt-2">
        {event.allDay ? (
          <p className="flex items-center gap-1 text-footnote text-text-3" data-testid="event-range">
            <ArrowLeftRight className="size-3.5 shrink-0" aria-hidden />
            {rangeSummary(first, last)}
          </p>
        ) : (
          <>
            <TimeRangeInput start={draft.start} end={draft.end} onChange={({ start, end }) => dispatch({ type: "times", start, end })} chips={chips} />
            {crossesMidnight && <p className="px-1 text-footnote text-text-3">{t("addShift.submitRequirements.eventSameDay")}</p>}
          </>
        )}
        <div className="rounded-card bg-surface p-5">
          <EventReminderEditor
            allDay={event.allDay}
            value={{ minutes: event.reminders, anchorTime: event.anchorTime }}
            onChange={({ minutes, anchorTime }) => dispatch({ type: "reminders", minutes, anchorTime })}
          />
        </div>
      </div>
    </div>
  );
}
