import { CalendarDays, Clock, Pencil, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { EventRow } from "@/data/reads";
import { t } from "@/i18n";
import { TimeTextField } from "@/features/shifts/TimeTextField";
import { Button, cn, confirm, DateField, inputBox, ListSection, Sheet, SheetActions, Toggle } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { Swap } from "@/ui/Swap";
import { formatDate } from "@/features/shifts/dates";
import { EventReminderEditor } from "@/features/shifts/EventReminderEditor";
import { formatTimeRange } from "@/features/shifts/format";
import { useClock } from "@/features/shifts/pricing";
import { normalizeReminderMinutes } from "@/features/shifts/reminders";
import { useShiftWrites } from "@/features/shifts/useShiftWrites";
import { CalendarSubscriptionRow, useCalendarSubscriptionOffer } from "./CalendarSubscriptionRow";
import { type EventColumn, type EventDraft, eventChanges, eventRowFromDraft, hasEventPassed, REMINDER_COLUMNS, withAllDay } from "./events";

const longDate = (date: string) => formatDate(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" });

function draftOf(event: EventRow): EventDraft {
  const time = (value: string | null | undefined) => (value ? (value.startsWith("24:00") ? "00:00" : value.slice(0, 5)) : null);
  return {
    note: event.note,
    allDay: event.is_all_day,
    date: event.start_date,
    startDate: event.start_date,
    endDate: event.end_date,
    start: time(event.start_time),
    end: time(event.end_time),
    reminders: normalizeReminderMinutes(event.notification_minutes_array ?? []),
    anchorTime: time(event.notification_anchor_time),
  };
}

/** Details, edit, reminders and delete for one event. */
export function EventDetailsSheet({
  event,
  open,
  onOpenChange,
  startInEditMode = false,
}: {
  event: EventRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Opens on the edit form, as the list's Edit does. */
  startInEditMode?: boolean;
}) {
  const [shown, setShown] = useState(event);
  if (event && event !== shown) setShown(event);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<EventDraft | null>(event ? draftOf(event) : null);
  // The event as the draft started from it, with every save sent since. A save sends what differs
  // from it, so it keeps what another device changed meanwhile and still sends a reminder put back
  // the way it was. A ref, so an autosave timer reads the latest.
  const base = useRef(event);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  const [lastId, setLastId] = useState(event?.id);
  // Which showing of the sheet a write was started from: one that ends after the sheet was closed,
  // or opened on another event, must not close what is on screen by then.
  const showing = useRef(0);
  if (open !== wasOpen || event?.id !== lastId) {
    showing.current += 1;
    setWasOpen(open);
    setLastId(event?.id);
    if (open && event) {
      setDraft(draftOf(event));
      base.current = event;
      setEditing(startInEditMode);
      setError(null);
    }
  }
  const writes = useShiftWrites();
  const calendarOffer = useCalendarSubscriptionOffer();
  const { now } = useClock();
  // A pending reminder save per event, and the last save queued for each event.
  const autosaves = useRef(new Map<string, number>());
  const queued = useRef(new Map<string, Promise<boolean>>());
  useEffect(() => () => autosaves.current.forEach((timer) => window.clearTimeout(timer)), []);

  if (!shown || !draft) return writes.sheets;
  const current = shown;
  const passed = hasEventPassed(current, now);
  const close = () => onOpenChange(false);

  const cancelAutosave = (id: string) => {
    window.clearTimeout(autosaves.current.get(id));
    autosaves.current.delete(id);
  };

  /**
   * Saves `next` to `target`, comparing only `columns` when given. Saves to one event run one
   * at a time, so each compares against what the one before left in `base`, a failed one included.
   */
  function save(next: EventDraft, dismiss: boolean, target: EventRow = base.current ?? current, columns?: readonly EventColumn[]) {
    const send = () => sendSave(next, dismiss, base.current?.id === target.id ? base.current : target, columns);
    const run = (queued.current.get(target.id) ?? Promise.resolve(true)).then(send, send);
    queued.current.set(target.id, run);
    void run.finally(() => {
      if (queued.current.get(target.id) === run) queued.current.delete(target.id);
    });
    return run;
  }

  async function sendSave(next: EventDraft, dismiss: boolean, from: EventRow, columns?: readonly EventColumn[]) {
    const row = eventRowFromDraft(next);
    if (!row) {
      setError(t("events.validation.message"));
      return false;
    }
    const { set, clear } = eventChanges(from as unknown as Record<string, unknown>, row, columns);
    if (Object.keys(set).length === 0 && clear.length === 0) {
      if (dismiss) close();
      return true;
    }
    const sent = { ...from, ...set, ...Object.fromEntries(clear.map((column) => [column, null])) } as EventRow;
    // The sheet may show another event by now; its base stays as it is.
    if (base.current?.id === from.id) base.current = sent;
    const here = showing.current;
    setSaving(true);
    setError(null);
    const ok = await writes.updateEvent(from, set as never, clear as never);
    setSaving(false);
    // Nothing was written, so the next save sends this change again.
    if (!ok && base.current === sent) base.current = from;
    if (ok && dismiss && showing.current === here) close();
    return ok;
  }

  // Outside edit mode a reminder change saves on its own after a short pause, as on iOS. The
  // save keeps the event it was made on and sends only the reminders, so closing the sheet or
  // opening another event before it runs can't write this draft to that event.
  function changeReminders(minutes: number[], anchorTime: string | null) {
    const next = { ...draft!, reminders: normalizeReminderMinutes(minutes), anchorTime };
    setDraft(next);
    if (editing) return;
    const target = base.current ?? current;
    cancelAutosave(target.id);
    autosaves.current.set(
      target.id,
      window.setTimeout(() => {
        autosaves.current.delete(target.id);
        void save(next, false, target, REMINDER_COLUMNS);
      }, 300),
    );
  }

  // The edit form's draft holds the reminders too, so Edit drops a reminder save still waiting,
  // as iOS does, and Save sends them with the rest.
  function startEditing() {
    cancelAutosave((base.current ?? current).id);
    // The form starts from the event as it is now, which another tab may have changed. Reminders
    // changed here and not written yet stay in it.
    const from = base.current?.id === current.id ? base.current : current;
    const seen = draftOf(from);
    const unwritten = queued.current.has(current.id) || draft!.reminders.join() !== seen.reminders.join() || draft!.anchorTime !== seen.anchorTime;
    const fresh = draftOf(current);
    setDraft(unwritten ? { ...fresh, reminders: draft!.reminders, anchorTime: draft!.anchorTime } : fresh);
    base.current = unwritten
      ? { ...current, notification_minutes_array: from.notification_minutes_array, notification_anchor_time: from.notification_anchor_time }
      : current;
    setEditing(true);
  }

  function saveEdits() {
    cancelAutosave((base.current ?? current).id);
    void save(draft!, true);
  }

  async function remove() {
    const ok = await confirm({
      title: t("events.delete.confirm.title"),
      message: t("events.delete.confirm.message"),
      confirmLabel: t("common.delete"),
      destructive: true,
    });
    const here = showing.current;
    if (ok && (await writes.removeEvent(current)) && showing.current === here) close();
  }

  const timedInvalid = !draft.allDay && draft.start && draft.end && !eventRowFromDraft({ ...draft, note: draft.note || "x" });
  const canSave = eventRowFromDraft(draft) !== null && !saving;
  const dateText = current.start_date === current.end_date ? longDate(current.start_date) : `${longDate(current.start_date)} – ${longDate(current.end_date)}`;
  const timeText = !current.is_all_day && current.start_time && current.end_time ? formatTimeRange(current.start_time, current.end_time) : t("addShift.event.allDay");

  const reminders = (
    <div className="rounded-lg bg-surface p-4 shadow-subtle">
      <EventReminderEditor
        allDay={draft.allDay}
        value={{ minutes: draft.reminders, anchorTime: draft.anchorTime }}
        onChange={(value) => changeReminders(value.minutes, value.anchorTime)}
        disabled={passed}
      />
      {passed && <p className="mt-2 text-footnote text-text-3">{t("events.notifications.past_event_hint")}</p>}
    </div>
  );

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={onOpenChange}
        title={t("addShift.event.note.title")}
        footer={
          editing ? (
            <SheetActions
              cancelDisabled={saving}
              onCancel={() => {
                setDraft(draftOf(current));
                base.current = current;
                setEditing(false);
                setError(null);
              }}
            >
              <Button disabled={!canSave} loading={saving} onClick={saveEdits}>
                {t("common.save")}
              </Button>
            </SheetActions>
          ) : undefined
        }
      >
        <div className="flex flex-col gap-6" data-testid="event-details">
          {/* The details and the form crossfade, and the one set of reminders under them slides to its new place. */}
          <Swap id={editing ? "edit" : "view"}>
            {editing ? (
              <div className="flex flex-col gap-6">
                <label className="flex flex-col gap-1.5">
                  <span className="label-inset-lg text-footnote font-semibold text-text-3">{t("addShift.event.note.title")}</span>
                  <textarea
                    value={draft.note}
                    rows={3}
                    placeholder={t("addShift.submitRequirements.eventNote")}
                    onChange={(e) => setDraft({ ...draft, note: e.target.value })}
                    className={cn(inputBox, "min-h-28 resize-y py-3 text-callout")}
                  />
                </label>
                {/* One block, like iOS scheduleEditorSection: 16 px from the All day row to the dates. */}
                <div className="flex flex-col gap-4">
                  <label className="flex min-h-11 items-center justify-between gap-3 border-y border-separator px-3">
                    <span className="text-body font-medium text-text">{t("addShift.event.allDay")}</span>
                    <Toggle checked={draft.allDay} onCheckedChange={(allDay) => setDraft(withAllDay(draft, allDay))} aria-label={t("addShift.event.allDay")} />
                  </label>
                  {/* The date range and the date with times crossfade, and what is under them slides to the new height. */}
                  <Swap id={draft.allDay ? "all-day" : "timed"}>
                    {draft.allDay ? (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <DateField
                          label={t("addShift.event.startDate")}
                          value={draft.startDate}
                          onValueChange={(startDate) =>
                            startDate && setDraft({ ...draft, startDate, endDate: draft.endDate < startDate ? startDate : draft.endDate })
                          }
                        />
                        <DateField
                          label={t("addShift.event.endDate")}
                          value={draft.endDate}
                          min={draft.startDate}
                          onValueChange={(endDate) => endDate && setDraft({ ...draft, endDate })}
                        />
                      </div>
                    ) : (
                      <div className="flex flex-col gap-3">
                        <DateField
                          label={t("shifts.date")}
                          value={draft.date}
                          onValueChange={(date) => date && setDraft({ ...draft, date, startDate: date, endDate: date })}
                        />
                        <div className="time-field-pair">
                          <TimeTextField field="start" label={t("common.start")} value={draft.start} onValueChange={(start) => setDraft({ ...draft, start })} />
                          <TimeTextField field="end" label={t("common.end")} value={draft.end} onValueChange={(end) => setDraft({ ...draft, end })} />
                        </div>
                        <Collapse open={!!timedInvalid} gap={12}>
                          <p role="alert" className="label-inset-lg text-caption text-danger">{t("addShift.submitRequirements.eventSameDay")}</p>
                        </Collapse>
                      </div>
                    )}
                  </Swap>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-6">
                {/* Laid out like the shift sheet's toolbar, with the first icon under the title. */}
                <div className="label-inset-lg -ms-3 -me-3 -mb-3 flex items-center gap-1">
                  <Button variant="icon" aria-label={t("shifts.actions.edit")} onClick={startEditing}>
                    <Pencil className="size-5" aria-hidden />
                  </Button>
                  <Button variant="icon" className="ms-auto text-danger hover:bg-danger/10" aria-label={t("events.delete.button")} onClick={remove}>
                    <Trash2 className="size-5" aria-hidden />
                  </Button>
                </div>
                <button
                  type="button"
                  className="pressable flex min-w-0 flex-col gap-3 rounded-2xl bg-surface p-4 text-start shadow-subtle hover:bg-[color-mix(in_srgb,var(--color-surface-2)_60%,var(--color-surface))]"
                  onClick={startEditing}
                >
                  <span className="text-title2 font-semibold whitespace-pre-wrap wrap-anywhere text-text">{current.note}</span>
                  <span className="tabular-nums flex items-center gap-3 text-body font-medium text-text">
                    <CalendarDays className="size-5 shrink-0 text-text-2" aria-hidden />
                    {dateText}
                  </span>
                  <span className="tabular-nums flex items-center gap-3 text-body font-medium text-text">
                    <Clock className="size-5 shrink-0 text-text-2" aria-hidden />
                    {timeText}
                  </span>
                </button>
              </div>
            )}
          </Swap>
          {reminders}
          <Collapse open={!editing && calendarOffer !== null} gap={24}>
            {calendarOffer && (
              <ListSection className="mb-0">
                <CalendarSubscriptionRow offer={calendarOffer} />
              </ListSection>
            )}
          </Collapse>
          <Collapse open={error !== null} gap={24}>
            {error && (
              <p className="rounded-lg bg-danger/8 p-3 text-subheadline text-danger" role="alert">
                {error}
              </p>
            )}
          </Collapse>
        </div>
      </Sheet>
      {writes.sheets}
    </>
  );
}
