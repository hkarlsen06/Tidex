import type { CustomSupplementsData } from "@payroll";
import { Info, Moon, NotebookPen, PencilLine, PlusCircle, SlidersHorizontal } from "lucide-react";
import { t } from "@/i18n";
import { cn, DateField, inputBox, TimeField } from "@/ui";
import { clock, storedEndTime } from "@/features/shifts/time";

export type SupplementsEdit = { kind: "unchanged" } | { kind: "changed"; value: CustomSupplementsData | null };

/** What the edit form holds. Times are as picked; the end is stored as 24:00 when it is midnight. */
export type EditDraft = {
  date: string;
  start: string | null;
  end: string | null;
  note: string;
  noteEdited: boolean;
  supplements: SupplementsEdit;
};

export function draftFrom(shift: { shift_date: string; start_time: string; end_time: string }, note: string | null): EditDraft {
  const end = clock(shift.end_time);
  return {
    date: shift.shift_date,
    start: clock(shift.start_time),
    end: end === "24:00" ? "00:00" : end,
    note: note ?? "",
    noteEdited: false,
    supplements: { kind: "unchanged" },
  };
}

/** The draft's schedule as it would be stored, or null while a time is missing. */
export function draftSchedule(draft: EditDraft) {
  if (!draft.start || !draft.end) return null;
  return { date: draft.date, start: draft.start, end: storedEndTime(draft.end, draft.start) };
}

/** ShiftDetailsSheet.hasChanges. */
export function draftChanged(draft: EditDraft, shift: { shift_date: string; start_time: string; end_time: string }): boolean {
  const next = draftSchedule(draft);
  if (!next) return false;
  const savedStart = clock(shift.start_time);
  return (
    next.date !== shift.shift_date ||
    next.start !== savedStart ||
    next.end !== storedEndTime(clock(shift.end_time), savedStart) ||
    draft.supplements.kind === "changed" ||
    draft.noteEdited
  );
}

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
  const optionClass = "flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg bg-brand/8 text-subheadline font-medium text-link";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-card bg-surface p-4">
        <DateField label={t("shifts.date")} value={draft.date} onValueChange={(date) => date && onChange({ ...draft, date })} />
        <div className="grid grid-cols-2 gap-3">
          <TimeField label={t("common.start")} value={draft.start} onValueChange={(start) => onChange({ ...draft, start })} />
          <TimeField label={t("common.end")} value={draft.end} onValueChange={(end) => onChange({ ...draft, end })} />
        </div>
        {crossesMidnight && (
          <p className="flex items-center gap-2 text-footnote text-text-2">
            <Moon className="size-4 shrink-0" aria-hidden />
            {t("shifts.crossMidnightInfo")}
          </p>
        )}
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
