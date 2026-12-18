import { type CustomPauseWindows, normalizeCustomPauseWindows } from "@payroll";
import { AnimatePresence, motion } from "motion/react";
import { CirclePause, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { newId } from "@/data/ids";
import { t } from "@/i18n";
import { Button, Sheet, SheetActions } from "@/ui";
import { clockMinutes, endTimeText } from "@/features/shifts/time";
import { TimeTextField } from "@/features/shifts/TimeTextField";
import { Collapse } from "@/ui/Collapse";
import { useRowMotion } from "@/ui/rowMotion";
import { type PauseDraft, pauseMinutes, validatePauseDrafts } from "./pauseWindows";

const reasonKeys = {
  setTimes: "addShift.submitRequirements.setTimes",
  differentTime: "shifts.pause.editor.validation.differentTime",
  uniqueWindows: "shifts.pause.editor.validation.uniqueWindows",
  withinShift: "shifts.pause.editor.validation.withinShift",
} as const;

const plusMinutes = (time: string, minutes: number) => {
  const total = (clockMinutes(time) + minutes) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
};

/** CustomPauseWindowsEditorSheet: exact pause windows for one shift. */
export function PauseWindowsEditorSheet({
  open,
  onOpenChange,
  shift,
  current,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shift: { start: string; end: string };
  current: CustomPauseWindows | null | undefined;
  onSave: (windows: CustomPauseWindows | null) => void;
}) {
  const initial = () =>
    (normalizeCustomPauseWindows(current)?.windows ?? []).map((window) => ({
      key: newId(),
      start: window.start === "24:00" ? "00:00" : window.start,
      end: window.end === "24:00" ? "00:00" : window.end,
    }));
  const [drafts, setDrafts] = useState<PauseDraft[]>(initial);
  const rowMotion = useRowMotion(16);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setDrafts(initial());
  }
  const hadWindows = normalizeCustomPauseWindows(current) !== null;
  const validation = validatePauseDrafts(drafts, shift, hadWindows);
  const message = !validation.ok && validation.reason !== "unchanged" ? t(reasonKeys[validation.reason]) : null;
  const change = (key: string, patch: Partial<PauseDraft>) =>
    setDrafts((all) => all.map((draft) => (draft.key === key ? { ...draft, ...patch } : draft)));

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={t("settings.pay.editor.breakTitle")}
      footer={
        <SheetActions onCancel={() => onOpenChange(false)}>
          <Button disabled={!validation.ok} onClick={() => validation.ok && onSave(validation.windows)}>
            {t("common.save")}
          </Button>
        </SheetActions>
      }
    >
      {/* Windows, the empty card and the message open and close their place, so the rest slides. */}
      <div className="flex flex-col gap-4">
        <Collapse open={drafts.length === 0} gap={16}>
          <div className="flex flex-col items-center gap-3 rounded-lg bg-surface p-6 text-center">
            <CirclePause className="size-7 text-text-3" aria-hidden />
            <p className="text-body text-text-2">{t("shifts.pause.editor.emptyState")}</p>
          </div>
        </Collapse>
        <AnimatePresence initial={false}>
          {drafts.map((draft) => (
            <motion.div
              key={draft.key}
              {...rowMotion}
            >
              <div className="flex flex-col gap-3 rounded-lg bg-surface p-4" data-testid="pause-window">
                <div className="flex justify-end">
                  <Button
                    variant="icon"
                    className="text-danger"
                    aria-label={t(
                      "shifts.accessibility.deleteItem",
                      draft.start && draft.end ? t("calendar.accessibility.timeRange", draft.start, endTimeText(draft.end)) : t("settings.pay.editor.breakTitle"),
                    )}
                    onClick={() => setDrafts((all) => all.filter((d) => d.key !== draft.key))}
                  >
                    <Trash2 className="size-5" aria-hidden />
                  </Button>
                </div>
                <div className="time-field-pair">
                  <TimeTextField field="start" label={t("common.start")} value={draft.start} onValueChange={(start) => change(draft.key, { start })} />
                  <TimeTextField field="end" label={t("common.end")} value={draft.end} onValueChange={(end) => change(draft.key, { end })} />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-footnote text-text-3">{t("shifts.pause.editor.durationLabel")}</span>
                  <span className="text-body font-medium text-text tabular">
                    {draft.start && draft.end ? `${pauseMinutes(draft.start, draft.end)} ${t("common.min.short")}` : "—"}
                  </span>
                </div>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
        <button
          type="button"
          className="pressable flex min-h-12 items-center justify-center gap-2 rounded-full bg-brand/10 text-callout font-semibold text-link hover:bg-brand/15"
          onClick={() => {
            const start = shift.start.slice(0, 5) || "12:00";
            setDrafts((all) => [...all, { key: newId(), start, end: plusMinutes(start, 30) }]);
          }}
        >
          <Plus className="size-5" aria-hidden />
          {t("shifts.pause.editor.addWindow")}
        </button>
        <Collapse open={message !== null} gap={16}>
          <p className="text-footnote text-danger" role="alert">
            {message}
          </p>
        </Collapse>
      </div>
    </Sheet>
  );
}
