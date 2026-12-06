import { Trash2 } from "lucide-react";
import { useState } from "react";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { Select } from "@/ui/Select";
import { Sheet, SheetActions } from "@/ui/Sheet";
import { reminderPreview } from "./reminderFormat";
import { isValidReminder, MAX_REMINDER_HOURS, reminderMinutes, splitReminder } from "./reminders";

const HOURS = Array.from({ length: MAX_REMINDER_HOURS + 1 }, (_, h) => ({ value: String(h), label: String(h) }));
const MINUTES = Array.from({ length: 60 }, (_, m) => ({ value: String(m), label: String(m) }));

/** ReminderTimePickerSheet: hours (0 to 48) and minutes (0 to 59) before the shift. */
export function ReminderSheet({
  open,
  editing,
  onSave,
  onDelete,
  onCancel,
}: {
  open: boolean;
  /** The reminder being edited, in minutes; null when adding one. */
  editing: number | null;
  onSave: (minutes: number) => void;
  onDelete: () => void;
  onCancel: () => void;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onCancel()}
      title={t(editing === null ? "notifications.timePicker.addTitle" : "notifications.timePicker.editTitle")}
      description={t("notifications.timePicker.description")}
      size="sm"
      hideClose
    >
      {open && <Picker editing={editing} onSave={onSave} onDelete={onDelete} onCancel={onCancel} />}
    </Sheet>
  );
}

function Picker({
  editing,
  onSave,
  onDelete,
  onCancel,
}: {
  editing: number | null;
  onSave: (minutes: number) => void;
  onDelete: () => void;
  onCancel: () => void;
}) {
  // A new reminder starts at one hour, like the iOS picker.
  const start = editing === null ? { hours: 1, minutes: 0 } : splitReminder(editing);
  const [hours, setHours] = useState(start.hours);
  const [minutes, setMinutes] = useState(start.minutes);
  const total = reminderMinutes(hours, minutes);
  return (
    <div className="flex flex-col gap-4 pt-2">
      <div className="grid grid-cols-2 gap-3">
        <Select label={t("settings.accessibility.hours")} value={String(hours)} options={HOURS} onValueChange={(v) => setHours(Number(v))} />
        <Select label={t("settings.accessibility.minutes")} value={String(minutes)} options={MINUTES} onValueChange={(v) => setMinutes(Number(v))} />
      </div>
      <p className="text-center text-headline text-text" aria-live="polite">
        {reminderPreview(hours, minutes)}
      </p>
      <div className="flex flex-col gap-2">
        <SheetActions onCancel={onCancel}>
          <Button disabled={!isValidReminder(total)} onClick={() => onSave(total)}>
            {t("common.save")}
          </Button>
        </SheetActions>
        {editing !== null && (
          <Button variant="destructive" block onClick={onDelete}>
            <Trash2 className="size-4" aria-hidden />
            {t("common.delete")}
          </Button>
        )}
      </div>
    </div>
  );
}
