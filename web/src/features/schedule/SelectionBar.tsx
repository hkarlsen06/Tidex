import { ArrowRightLeft, Copy, Info, Pencil, Trash2, X } from "lucide-react";
import { useState } from "react";
import type { PricedShift } from "@/features/shifts/pricing";
import { t } from "@/i18n";
import { Button, cn, Spinner } from "@/ui";
import type { CopyPreview } from "./copyPreview";
import { deletionSummary, type Interaction } from "./interaction";

const bar = "pointer-events-auto flex w-full max-w-xl flex-col gap-2 rounded-2xl bg-surface p-3 shadow-floating";
const action = "flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-caption font-medium text-text hover:bg-surface-2 disabled:opacity-40";

export type DayActions = { onEdit: () => void; onDetails: () => void; onCopy: () => void; onMove: () => void };

type Props = {
  interaction: Exclude<Interaction, { kind: "idle" }>;
  /** Every shift on the selected dates. */
  selectedShifts: readonly PricedShift[];
  /** What the single-day bar can do; null while several days are selected. */
  day: DayActions | null;
  preview: CopyPreview;
  busy: boolean;
  onCancel: () => void;
  onDelete: () => void;
  onConfirmCopy: () => void;
};

/** The bar over the grid: day actions, multi-select delete, or the copy and move pickers. Key it by the selection so a confirm never outlives it. */
export function SelectionBar({ interaction, selectedShifts, day, preview, busy, onCancel, onDelete, onConfirmCopy }: Props) {
  const [confirming, setConfirming] = useState(false);

  if (interaction.kind === "moving") {
    return (
      <div className={bar} data-testid="selection-bar" role="region" aria-label={t("shifts.move")}>
        <p className="flex items-center gap-2 text-subheadline text-text-2" aria-live="polite">
          {busy ? <Spinner className="size-4 shrink-0" /> : <Info className="size-4 shrink-0" aria-hidden />}
          {busy ? t("shifts.moving") : t("shifts.selectMoveTarget")}
        </p>
        <Button variant="secondary" className="min-h-11" onClick={onCancel} disabled={busy}>{t("common.cancel")}</Button>
      </div>
    );
  }

  if (interaction.kind === "copying") {
    const count = interaction.targets.length;
    return (
      <div className={bar} data-testid="selection-bar" role="region" aria-label={t("common.copy")}>
        <p className="text-subheadline text-text-2" aria-live="polite">
          {count === 0 ? t("shifts.chooseDates") : t("preview.shiftsCount", count)}
          {preview.conflictCount > 0 && <span className="block text-footnote text-warning">{t("preview.conflictWarningPlural", preview.conflictCount)}</span>}
        </p>
        <div className="flex gap-2">
          <Button variant="secondary" className="min-h-11 flex-1" onClick={onCancel} disabled={busy}>{t("common.cancel")}</Button>
          <Button className="min-h-11 flex-1" disabled={count === 0} loading={busy} onClick={onConfirmCopy}>
            {busy ? t("shifts.copying") : t("shifts.confirm")}
          </Button>
        </div>
      </div>
    );
  }

  const dates = interaction.dates;
  if (dates.length === 0) {
    return (
      <div className={bar} data-testid="selection-bar" role="region" aria-label={t("shifts.accessibility.toggleSelection")}>
        <p className="text-subheadline text-text-2">{t("shifts.chooseDates")}</p>
        <Button variant="secondary" className="min-h-11" onClick={onCancel}>{t("common.cancel")}</Button>
      </div>
    );
  }

  const summary = deletionSummary(selectedShifts);
  const singleShift = dates.length === 1 && selectedShifts.length === 1;
  const onlyOccurrences = selectedShifts.length > 0 && summary.occurrences === selectedShifts.length;
  const title = singleShift ? (summary.recurring ? t("shifts.excludeConfirmTitle") : t("shifts.deleteConfirmTitle")) : t("shifts.multiDeleteConfirmTitle", summary.count);
  const message = singleShift
    ? summary.recurring ? t("shifts.excludeConfirmMessage") : t("shifts.deleteConfirmMessage")
    : [t("shifts.deleteConfirmPluralMessage", summary.count), ...(summary.recurring ? [t("shifts.deleteConfirmRecurringNote")] : [])].join(" ");

  return (
    <div className={bar} data-testid="selection-bar" role="region" aria-label={t("common.accessibility.selectedCount", dates.length)}>
      {confirming ? (
        <div className="flex flex-col gap-2" role="alertdialog" aria-label={title}>
          <p className="text-callout font-semibold text-text">{title}</p>
          <p className="text-subheadline text-text-2">{message}</p>
          <div className="flex gap-2">
            <Button variant="secondary" className="min-h-11 flex-1" onClick={() => setConfirming(false)} disabled={busy}>{t("common.cancel")}</Button>
            <Button variant="destructive" className="min-h-11 flex-1" loading={busy} onClick={onDelete}>
              {singleShift && summary.recurring ? t("shifts.excludeButton") : t("shifts.actions.delete")}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <p className="text-subheadline text-text-2" aria-live="polite">{t("common.accessibility.selectedCount", dates.length)}</p>
          <div className="flex items-stretch gap-1">
            {day && (
              <>
                <button type="button" className={action} onClick={day.onEdit}><Pencil className="size-5" aria-hidden />{t("shifts.editButton")}</button>
                <button type="button" className={action} onClick={day.onCopy}><Copy className="size-5" aria-hidden />{t("common.copy")}</button>
                {!onlyOccurrences && <button type="button" className={action} onClick={day.onMove}><ArrowRightLeft className="size-5" aria-hidden />{t("shifts.move")}</button>}
                <button type="button" className={action} onClick={day.onDetails}><Info className="size-5" aria-hidden />{t("shifts.details")}</button>
              </>
            )}
            <button type="button" className={cn(action, "text-danger")} onClick={() => setConfirming(true)}>
              <Trash2 className="size-5" aria-hidden />{t("shifts.actions.delete")}
            </button>
            <button type="button" className={action} onClick={onCancel}><X className="size-5" aria-hidden />{t("common.cancel")}</button>
          </div>
        </>
      )}
    </div>
  );
}
