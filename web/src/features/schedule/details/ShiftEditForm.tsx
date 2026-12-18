import { Info, Moon, NotebookPen, PencilLine, PlusCircle, SlidersHorizontal } from "lucide-react";
import { t } from "@/i18n";
import { TimeTextField } from "@/features/shifts/TimeTextField";
import { cn, DateField, inputBox } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import type { EditDraft } from "./editDraft";

export function ShiftEditForm({
  draft,
  onChange,
  isOccurrence,
  hasPauseWindows,
  onEditSupplements,
  onEditPauses,
}: {
  draft: EditDraft;
  onChange: (draft: EditDraft) => void;
  isOccurrence: boolean;
  hasPauseWindows: boolean;
  onEditSupplements: () => void;
  onEditPauses: () => void;
}) {
  const crossesMidnight = draft.start !== null && draft.end !== null && draft.end <= draft.start && draft.end !== "00:00";
  const optionClass = "press-control flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-brand/8 px-3 py-2 text-subheadline font-medium text-balance wrap-anywhere text-link hover:bg-brand/12 [&_svg]:shrink-0";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <DateField label={t("shifts.date")} value={draft.date} onValueChange={(date) => date && onChange({ ...draft, date })} />
        <div className="time-field-pair">
          <TimeTextField field="start" label={t("common.start")} value={draft.start} onValueChange={(start) => onChange({ ...draft, start })} />
          <TimeTextField field="end" label={t("common.end")} value={draft.end} onValueChange={(end) => onChange({ ...draft, end })} />
        </div>
        <Collapse open={crossesMidnight} gap={12}>
          <p className="flex items-center gap-2 text-footnote text-text-2">
            <Moon className="size-4 shrink-0" aria-hidden />
            {t("shifts.crossMidnightInfo")}
          </p>
        </Collapse>
        {isOccurrence && (
          <p className="flex items-start gap-2 text-footnote text-text-2">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t("shifts.virtualConversionInfo")}
          </p>
        )}
      </div>

      <label className="flex flex-col gap-2">
        <span className="flex items-center gap-2 text-subheadline font-semibold text-text-2">
          <NotebookPen className="size-4" aria-hidden />
          {t("shifts.details.note.title")}
        </span>
        <textarea
          dir="auto"
          value={draft.note}
          rows={4}
          placeholder={t("shifts.details.note.placeholder")}
          onChange={(event) => onChange({ ...draft, note: event.target.value, noteEdited: true })}
          className={cn(inputBox, "min-h-28 resize-y py-3")}
        />
      </label>

      <div className="flex flex-col gap-2">
        <button type="button" className={optionClass} onClick={onEditSupplements}>
          <SlidersHorizontal className="size-4" aria-hidden />
          {t("supplements.editButton")}
        </button>
        <button type="button" className={optionClass} onClick={onEditPauses}>
          {hasPauseWindows ? <PencilLine className="size-4" aria-hidden /> : <PlusCircle className="size-4" aria-hidden />}
          {hasPauseWindows ? t("shifts.pause.section.editWindows") : t("shifts.pause.section.addExactWindows")}
        </button>
      </div>
    </div>
  );
}
