import { Bell, BellOff, Pencil, Plus, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { t } from "@/i18n";
import { Button, cn, Select, Sheet, SheetActions, TimeField } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { useRowMotion } from "./rowMotion";
import { DEFAULT_REMINDER_ANCHOR, MAX_REMINDERS, MINUTES_PER_DAY, normalizeReminderMinutes, withReminder } from "./reminders";

/** Reminders as events store them: minutes before the event, and for all-day events the time of day they fire. */
export type ReminderValue = { minutes: number[]; anchorTime: string | null };

/** ReminderOffsetFormatter.localizedString: "30 minutes before", "2 hours before", "1 h 30 m before". */
function offsetLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return t("notification.reminder.minutesBefore", rest);
  if (rest === 0) {
    if (hours === 24) return t("notification.reminder.oneDayBefore");
    if (hours === 48) return t("notification.reminder.twoDaysBefore");
    return t("notification.reminder.hoursBefore", hours);
  }
  return `${hours} ${t("common.hours.short")} ${rest} ${t("common.minutes.short")} ${t("common.before")}`;
}

const dayLabel = (daysBefore: number) =>
  daysBefore === 0
    ? t("events.notifications.same_day")
    : daysBefore === 1
      ? t("events.notifications.one_day_before")
      : daysBefore === 2
        ? t("events.notifications.two_days_before")
        : offsetLabel(daysBefore * MINUTES_PER_DAY);

/** An all-day reminder reads "Same day • 09:00"; other offsets read as minutes. */
function reminderLabel(minutes: number, allDay: boolean, anchorTime: string | null): string {
  if (!allDay || minutes % MINUTES_PER_DAY !== 0) return offsetLabel(minutes);
  const label = dayLabel(minutes / MINUTES_PER_DAY);
  return anchorTime ? `${label} • ${anchorTime}` : label;
}

type Editing = { index: number | null; hours: number; mins: number; daysBefore: number; anchor: string };

const range = (count: number, label: (n: number) => string) => Array.from({ length: count }, (_, n) => ({ value: String(n), label: label(n) }));
const HOUR_OPTIONS = () => range(49, (n) => `${n} ${t("common.hours.short")}`);
const MINUTE_OPTIONS = () => range(60, (n) => `${n} ${t("common.min.short")}`);
const DAY_OPTIONS = () => range(3, dayLabel);

/** EventReminderEditorSection: up to four reminders, timed as hours and minutes before, all-day as days before at one time of day. */
export function EventReminderEditor({
  allDay,
  value,
  onChange,
  disabled,
}: {
  allDay: boolean;
  value: ReminderValue;
  onChange: (value: ReminderValue) => void;
  disabled?: boolean;
}) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const rowMotion = useRowMotion();
  // The sheet keeps showing the last reminder while it slides away after Save or Delete.
  const [lastEditing, setLastEditing] = useState<Editing | null>(null);
  if (editing && editing !== lastEditing) setLastEditing(editing);
  const shown = editing ?? lastEditing;
  const sorted = normalizeReminderMinutes(value.minutes);
  const anchor = value.anchorTime ?? DEFAULT_REMINDER_ANCHOR;

  const open = (index: number | null) => {
    const minutes = index === null ? 0 : sorted[index]!;
    setEditing({
      index,
      hours: index === null ? 1 : Math.floor(minutes / 60),
      mins: index === null ? 0 : minutes % 60,
      daysBefore: index === null ? 0 : Math.max(0, Math.min(2, Math.floor(minutes / MINUTES_PER_DAY))),
      anchor,
    });
  };

  const total = shown ? (allDay ? shown.daysBefore * MINUTES_PER_DAY : shown.hours * 60 + shown.mins) : 0;
  const canSave = allDay || total >= 1;

  const save = () => {
    if (!editing || !canSave) return;
    const replaced = editing.index === null ? null : sorted[editing.index]!;
    const next = withReminder(sorted, total, replaced);
    if (next) onChange({ minutes: next, anchorTime: allDay ? editing.anchor : value.anchorTime });
    setEditing(null);
  };

  const remove = () => {
    if (!editing || editing.index === null) return;
    const next = sorted.filter((_, i) => i !== editing.index);
    onChange({ minutes: next, anchorTime: next.length === 0 ? null : value.anchorTime });
    setEditing(null);
  };

  const preview = canSave ? reminderLabel(total, allDay, allDay ? shown?.anchor ?? null : null) : t("notifications.timePicker.selectTime");

  return (
    <section className="flex flex-col gap-3" aria-labelledby="reminders-title">
      <div>
        <h3 id="reminders-title" className="text-body font-medium text-text">
          {t("events.notifications.section_title")}
        </h3>
        <p className="text-footnote text-text-2">{t("events.notifications.section_description")}</p>
      </div>
      {sorted.length === 0 && disabled && <p className="text-subheadline text-text-3">{t("events.notifications.none")}</p>}
      {/* A reminder added or deleted opens or closes its place, and so do the list and Add when they come and go. */}
      <Collapse open={sorted.length > 0} gap={12}>
        <ul className="flex flex-col">
          <AnimatePresence initial={false}>
            {sorted.map((minutes, index) => (
              <motion.li
                key={minutes}
                {...rowMotion}
              >
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => open(index)}
                  data-testid="reminder-row"
                  className="flex min-h-11 w-full items-center gap-3 rounded-sm text-start text-subheadline text-text transition-opacity enabled:active:opacity-60"
                >
                  <Bell className="size-5 shrink-0 text-link" aria-hidden />
                  <span className="flex-1">{reminderLabel(minutes, allDay, value.anchorTime)}</span>
                  {!disabled && <Pencil className="size-4 text-text-3" aria-hidden />}
                </button>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      </Collapse>
      <Collapse open={!disabled && sorted.length < MAX_REMINDERS} gap={12}>
        <button
          type="button"
          onClick={() => open(null)}
          className="flex min-h-11 items-center gap-2 rounded-sm text-start text-subheadline font-medium text-link transition-opacity active:opacity-60"
        >
          <Plus className="size-5" aria-hidden />
          {t("notifications.reminders.addTime")}
        </button>
      </Collapse>

      <Sheet
        open={editing !== null}
        onOpenChange={(next) => !next && setEditing(null)}
        size="sm"
        title={shown?.index === null ? t("notifications.timePicker.addTitle") : t("notifications.timePicker.editTitle")}
        description={allDay ? t("events.notifications.all_day_picker.description") : t("events.notifications.timed_picker.description")}
        footer={
          <>
            <SheetActions onCancel={() => setEditing(null)}>
              <Button onClick={save} disabled={!canSave}>
                {t("common.save")}
              </Button>
            </SheetActions>
            {shown && shown.index !== null && (
              <Button variant="destructive" onClick={remove}>
                <Trash2 className="size-4" aria-hidden />
                {t("common.delete")}
              </Button>
            )}
          </>
        }
      >
        {shown && (
          <div className="flex flex-col gap-4 pt-2">
            {allDay ? (
              <div className="grid grid-cols-2 gap-3">
                <Select
                  label={t("common.accessibility.reminderDay")}
                  value={String(shown.daysBefore)}
                  onValueChange={(next) => setEditing({ ...shown, daysBefore: Number(next) })}
                  options={DAY_OPTIONS()}
                />
                <TimeField
                  label={t("common.accessibility.reminderTime")}
                  value={shown.anchor}
                  onValueChange={(next) => setEditing({ ...shown, anchor: next ?? DEFAULT_REMINDER_ANCHOR })}
                />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <Select
                  label={t("settings.accessibility.hours")}
                  value={String(shown.hours)}
                  onValueChange={(next) => setEditing({ ...shown, hours: Number(next) })}
                  options={HOUR_OPTIONS()}
                />
                <Select
                  label={t("settings.accessibility.minutes")}
                  value={String(shown.mins)}
                  onValueChange={(next) => setEditing({ ...shown, mins: Number(next) })}
                  options={MINUTE_OPTIONS()}
                />
              </div>
            )}
            <p className={cn("flex items-center gap-2 rounded-sm bg-surface-2 p-3 text-subheadline", canSave ? "text-text" : "text-text-3")} aria-live="polite">
              {canSave ? <Bell className="size-4 text-link" aria-hidden /> : <BellOff className="size-4" aria-hidden />}
              {preview}
            </p>
          </div>
        )}
      </Sheet>
    </section>
  );
}
