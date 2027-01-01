import { CircleCheck, CircleX, Infinity as InfinityIcon, TriangleAlert } from "lucide-react";
import { formatDate } from "@/features/shifts/dates";
import { formatTimeRange } from "@/features/shifts/format";
import type { RecurringPreview } from "@/features/shifts/projection";
import { t } from "@/i18n";
import { Button, cn, Sheet, SheetActions } from "@/ui";

/** How many projected days the list shows before "and more", as RecurringPreviewSheet does. */
const LISTED = 50;

/** RecurringPreviewSheet: every day the pattern lands on, with the ones that clash struck out. They are saved as exclusions. */
export function RecurringPreviewSheet({
  open,
  onOpenChange,
  preview,
  start,
  end,
  indefinite,
  saving,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preview: RecurringPreview;
  start: string;
  end: string;
  indefinite: boolean;
  saving: boolean;
  onConfirm: () => void;
}) {
  const conflicts = new Set(preview.conflicts);
  const times = formatTimeRange(start, end);
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      size="md"
      title={t("preview.title")}
      dismissible={!saving}
      footer={
        <SheetActions onCancel={() => onOpenChange(false)} cancelDisabled={saving} cancelLabel={t("preview.cancel")}>
          <Button onClick={onConfirm} loading={saving}>
            {t("preview.confirm")}
          </Button>
        </SheetActions>
      }
    >
      <div className="flex flex-col gap-4">
        {/* The badge sits on the title's row, so the subtitle gets the full width instead of wrapping beside it. */}
        <div className="label-inset-lg flex flex-col gap-1">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p className="flex min-w-0 items-center gap-2 text-title3 font-bold text-text tabular-nums" data-testid="preview-title">
              {indefinite ? t("preview.ongoingShifts") : t("preview.shiftsCount", preview.projected.length)}
              {indefinite && <InfinityIcon className="size-5 shrink-0 text-link" aria-hidden />}
            </p>
            {conflicts.size > 0 && (
              <span className="flex shrink-0 items-center gap-1 rounded-full bg-warning px-3 py-1 text-footnote font-semibold text-on-warning tabular-nums" data-testid="preview-excluded">
                <TriangleAlert className="size-3.5" aria-hidden />
                {t("preview.conflictBadge", conflicts.size)}
              </span>
            )}
          </div>
          <p className="tabular-nums text-subheadline text-text-2" dir="ltr">
            {indefinite ? `${times} · ${t("preview.ongoingHint")}` : times}
          </p>
        </div>
        {conflicts.size > 0 && (
          <p className="flex items-center gap-2 rounded-md bg-warning/12 p-3 text-subheadline text-text-2">
            <TriangleAlert className="size-5 shrink-0 text-warning" aria-hidden />
            {t("preview.conflictWarningPlural", conflicts.size)}
          </p>
        )}
        <ul className="flex flex-col gap-2">
          {preview.projected.slice(0, LISTED).map((date) => {
            const skipped = conflicts.has(date);
            const label = formatDate(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
            return (
              <li
                key={date}
                data-testid={skipped ? "preview-conflict" : "preview-date"}
                aria-label={skipped ? `${label}, ${times}, ${t("shifts.accessibility.previewSkipped")}` : `${label}, ${times}`}
                className={cn("flex items-center gap-3 rounded-lg p-3", skipped ? "bg-warning/6" : "bg-surface-2")}
              >
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-body font-medium first-letter:uppercase", skipped ? "text-text-3 line-through" : "text-text")}>{label}</span>
                  <span className={cn("tabular-nums block text-subheadline", skipped ? "text-text-3 line-through" : "text-text-2")} dir="ltr">
                    {times}
                  </span>
                </span>
                {skipped ? <CircleX className="size-5 shrink-0 text-warning" aria-hidden /> : <CircleCheck className="size-5 shrink-0 text-success" aria-hidden />}
              </li>
            );
          })}
          {preview.projected.length > LISTED && (
            <li className="flex items-center justify-center gap-2 rounded-lg bg-surface-2 p-4 text-subheadline text-text-3">
              {indefinite && <InfinityIcon className="size-4 text-link" aria-hidden />}
              {indefinite ? t("preview.continuesIndefinitely") : t("preview.moreShifts", preview.projected.length - LISTED)}
            </li>
          )}
        </ul>
      </div>
    </Sheet>
  );
}
