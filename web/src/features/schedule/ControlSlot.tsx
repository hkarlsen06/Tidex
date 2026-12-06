import { type LucideIcon, Copy, Info, Move, Pencil, SquareCheckBig, Trash2, X } from "lucide-react";
import type { ReactNode } from "react";
import type { PricedShift } from "@/features/shifts/pricing";
import { t } from "@/i18n";
import { cn, SegmentedControl, Spinner } from "@/ui";
import type { DayOperation } from "./useScheduleActions";
import { deletionSummary, type SlotContent } from "./interaction";
import type { CellMode } from "./prefs";

const capsule = "glass-floating flex w-full items-center gap-1 rounded-full p-1";
const button = "flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-full px-3 text-subheadline font-semibold transition-colors disabled:opacity-40";
const fill = "bg-surface dark:bg-white/10";
const plain = `${fill} text-text`;
const danger = "bg-danger/10 text-danger";

type Props = {
  content: SlotContent;
  cellMode: CellMode;
  onCellMode: (mode: CellMode) => void;
  /** Every shift on the selected dates. */
  selectedShifts: readonly PricedShift[];
  copyConflicts: number;
  busy: boolean;
  onDayAction: (date: string, operation: DayOperation) => void;
  onCancel: () => void;
  onDelete: () => void;
  onFinishCopy: () => void;
};

/** The one place above the month picker (below the grid when side by side) whose content follows what the screen is doing: actionBar on iOS. */
export function ControlSlot({ content, cellMode, onCellMode, selectedShifts, copyConflicts, busy, onDayAction, onCancel, onDelete, onFinishCopy }: Props) {
  const cancel = (
    <button type="button" className={cn(button, plain, "px-4")} onClick={onCancel} disabled={busy}>
      {t("common.cancel")}
    </button>
  );

  switch (content.kind) {
    case "none":
      return null;
    case "cell-mode":
      return (
        <SegmentedControl
          value={cellMode}
          onValueChange={onCellMode}
          aria-label={t("shifts.calendar.toggle.hours")}
          options={[
            { value: "hours", label: t("shifts.calendar.toggle.hours") },
            { value: "money", label: t("shifts.calendar.toggle.earnings") },
          ]}
        />
      );
    case "choose-dates":
      return (
        <Bar label={t("shifts.accessibility.toggleSelection")}>
          <Status icon={SquareCheckBig}>{t("shifts.chooseDates")}</Status>
          {cancel}
        </Bar>
      );
    case "copy":
      return (
        <Bar label={t("common.copy")}>
          <Status icon={Copy} busy={busy}>
            {busy ? t("shifts.copying") : content.targets === 0 ? t("shifts.chooseDates") : t("preview.shiftsCount", content.targets)}
            {copyConflicts > 0 && <span className="block text-caption text-warning">{t("preview.conflictWarningPlural", copyConflicts)}</span>}
          </Status>
          {cancel}
          <button
            type="button"
            className={cn(button, "px-4", content.targets === 0 ? "bg-transparent text-text-3" : "bg-brand text-on-brand")}
            disabled={busy || content.targets === 0}
            onClick={onFinishCopy}
          >
            {t("common.copy")}
          </button>
        </Bar>
      );
    case "move":
      return (
        <Bar label={t("shifts.move")}>
          <Status icon={Move} busy={busy} tone="text-warning">
            {busy ? t("shifts.moving") : t("shifts.selectMoveTarget")}
          </Status>
          {cancel}
        </Bar>
      );
    case "days":
      return (
        <Bar label={t("common.accessibility.selectedCount", content.count)}>
          <button type="button" className={cn(button, danger, "flex-1")} disabled={busy} onClick={onDelete}>
            {busy ? <Spinner className="size-4" /> : <Trash2 className="size-5" aria-hidden />}
            {t("shifts.actions.delete")}
          </button>
          <button type="button" className={cn(button, plain, "flex-1")} disabled={busy} onClick={onCancel}>
            <X className="size-5" aria-hidden />
            {t("common.cancel")}
          </button>
        </Bar>
      );
    case "day": {
      const summary = deletionSummary(selectedShifts);
      const onlyOccurrences = selectedShifts.length > 0 && summary.occurrences === selectedShifts.length;
      return (
        <Bar label={t("common.accessibility.selectedCount", 1)}>
          <IconAction icon={Pencil} label={t("shifts.editButton")} className={plain} onClick={() => onDayAction(content.date, "edit")} />
          <IconAction icon={Copy} label={t("common.copy")} className={cn(fill, "text-link")} onClick={() => onDayAction(content.date, "copy")} />
          {!onlyOccurrences && <IconAction icon={Move} label={t("shifts.move")} className={cn(fill, "text-warning")} onClick={() => onDayAction(content.date, "move")} />}
          <IconAction icon={Info} label={t("shifts.details")} className={cn(fill, "text-text-3")} onClick={() => onDayAction(content.date, "details")} />
          <button type="button" aria-label={t("shifts.actions.delete")} title={t("shifts.actions.delete")} className={cn(button, danger, "flex-1")} disabled={busy} onClick={onDelete}>
            {busy ? <Spinner className="size-4" /> : <Trash2 className="size-5" aria-hidden />}
          </button>
        </Bar>
      );
    }
  }
}

function Bar({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={capsule} data-testid="selection-bar" role="region" aria-label={label}>
      {children}
    </div>
  );
}

function Status({ icon: Icon, busy, tone = "text-text-2", children }: { icon: LucideIcon; busy?: boolean; tone?: string; children: ReactNode }) {
  return (
    <p className="flex min-w-0 flex-1 items-center justify-center gap-2 px-2 text-center text-footnote font-medium text-text-2" aria-live="polite">
      {busy ? <Spinner className={cn("size-4 shrink-0", tone)} /> : <Icon className={cn("size-4 shrink-0", tone)} aria-hidden />}
      <span className="min-w-0">{children}</span>
    </p>
  );
}

function IconAction({ icon: Icon, label, className, onClick }: { icon: LucideIcon; label: string; className: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} className={cn(button, className, "flex-1")} onClick={onClick}>
      <Icon className="size-5" aria-hidden />
    </button>
  );
}
