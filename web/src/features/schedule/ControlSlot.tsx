import { type LucideIcon, Copy, Info, Move, Pencil, SquareCheckBig, Trash2, X } from "lucide-react";
import { motion, useIsPresent } from "motion/react";
import { type ReactNode, useRef } from "react";
import type { PricedShift } from "@/features/shifts/pricing";
import { t } from "@/i18n";
import { cn, SegmentedControl, Spinner } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { fade } from "@/ui/motion";
import { Swap } from "@/ui/Swap";
import type { DayOperation } from "./useScheduleActions";
import { deletionSummary, type SlotContent } from "./interaction";
import type { CellMode } from "./prefs";

const capsule = "glass-floating flex w-full items-center gap-1 rounded-full p-1";
const button =
  "press-control flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-full px-3 py-1 text-subheadline font-semibold text-balance wrap-anywhere disabled:opacity-50 aria-busy:cursor-progress [&>svg]:shrink-0";
const fill = "bg-surface hover:bg-surface-2 dark:bg-white/10 dark:hover:bg-white/15";
const plain = `${fill} text-text`;
const danger = "bg-danger/10 text-danger hover:bg-danger/15";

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

/**
 * The one place above the month picker (below the grid when side by side) whose content follows what
 * the screen is doing: actionBar on iOS. It opens and closes as it gains and loses content, the Times
 * and Earnings switch and the bar crossfade, and the bar keeps its capsule while new content fades in.
 */
export function ControlSlot(props: Props) {
  const { content } = props;
  const bar = content.kind !== "cell-mode";
  return (
    // 8 px is the dock's gap under the slot.
    <Collapse open={content.kind !== "none"} gap={8}>
      <Swap id={bar ? "bar" : "cell-mode"}>
        <Arriving>{bar ? <SlotBar {...props} /> : <CellModeSwitch {...props} />}</Arriving>
      </Swap>
    </Collapse>
  );
}

function CellModeSwitch({ cellMode, onCellMode }: Props) {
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
}

function SlotBar({ content, selectedShifts, copyConflicts, busy, onDayAction, onCancel, onDelete, onFinishCopy }: Props) {
  const cancel = (
    <button type="button" className={cn(button, plain, "px-4")} onClick={onCancel} disabled={busy}>
      {t("common.cancel")}
    </button>
  );

  switch (content.kind) {
    case "none":
    case "cell-mode":
      return null;
    case "choose-dates":
      return (
        <Bar kind="choose-dates" label={t("shifts.accessibility.toggleSelection")}>
          <Status icon={SquareCheckBig}>{t("shifts.chooseDates")}</Status>
          {cancel}
        </Bar>
      );
    case "copy":
      return (
        <Bar kind="copy" label={t("common.copy")}>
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
        <Bar kind="move" label={t("shifts.move")}>
          <Status icon={Move} busy={busy} tone="text-warning">
            {busy ? t("shifts.moving") : t("shifts.selectMoveTarget")}
          </Status>
          {cancel}
        </Bar>
      );
    case "days":
      return (
        <Bar kind="days" label={t("common.accessibility.selectedCount", content.count)}>
          <button type="button" className={cn(button, danger, "flex-1")} disabled={busy} aria-busy={busy || undefined} onClick={onDelete}>
            {busy ? <Spinner className="size-5" label={t("common.loading")} /> : <Trash2 className="size-5" aria-hidden />}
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
        <Bar kind="day" label={t("common.accessibility.selectedCount", 1)}>
          <IconAction icon={Pencil} label={t("shifts.editButton")} className={plain} onClick={() => onDayAction(content.date, "edit")} />
          <IconAction icon={Copy} label={t("common.copy")} className={cn(fill, "text-link")} onClick={() => onDayAction(content.date, "copy")} />
          {!onlyOccurrences && <IconAction icon={Move} label={t("shifts.move")} className={cn(fill, "text-warning")} onClick={() => onDayAction(content.date, "move")} />}
          <IconAction icon={Info} label={t("shifts.details")} className={cn(fill, "text-text-3")} onClick={() => onDayAction(content.date, "details")} />
          <button type="button" aria-label={t("shifts.actions.delete")} title={t("shifts.actions.delete")} className={cn(button, danger, "flex-1")} disabled={busy} aria-busy={busy || undefined} onClick={onDelete}>
            {busy ? <Spinner className="size-5" label={t("common.loading")} /> : <Trash2 className="size-5" aria-hidden />}
          </button>
        </Bar>
      );
    }
  }
}

function Bar({ kind, label, children }: { kind: SlotContent["kind"]; label: string; children: ReactNode }) {
  // The capsule stays while its content changes: the first content shows as it is, and each later one
  // fades in as the last goes at once, so the bar never holds two copies of a button such as Delete.
  const first = useRef(kind);
  const changed = useRef(false);
  if (kind !== first.current) changed.current = true;
  return (
    <div className={capsule} data-testid="selection-bar" role="region" aria-label={label}>
      <motion.div
        key={kind}
        className="flex min-w-0 flex-1 items-center gap-1"
        initial={changed.current ? { opacity: 0 } : false}
        animate={{ opacity: 1, transition: fade.in }}
      >
        {children}
      </motion.div>
    </div>
  );
}

/**
 * A Swap's content, which can't be pressed, focused or read once it is on its way out, as it lies
 * over the content arriving in its place for a moment.
 */
function Arriving({ className, children }: { className?: string; children: ReactNode }) {
  const present = useIsPresent();
  return (
    <div className={className} inert={!present} aria-hidden={present ? undefined : true}>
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
