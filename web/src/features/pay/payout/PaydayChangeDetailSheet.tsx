import { Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { t } from "@/i18n";
import { Button, confirm, ListRow, ListSection } from "@/ui";
import { PaySheet } from "../PaySheet";
import { adjustedPayout, type PaydayTimelineChange, type PayoutSchedule, windowContaining } from "../model/schedule";
import { formatFullDate, formatRange, paydayMove } from "./format";

export type PaydayChangeDetailSheetProps = {
  open: boolean;
  change: PaydayTimelineChange;
  schedule: PayoutSchedule;
  /** The last day the change covers, or null for the latest change. */
  through: string | null;
  onEdit: () => void;
  onRemove: () => Promise<void>;
  onClose: () => void;
};

/** One saved payday change, with the actions to correct or remove it (PaydayChangeDetailSheet.swift). */
export function PaydayChangeDetailSheet({ open, change, schedule, through, onEdit, onRemove, onClose }: PaydayChangeDetailSheetProps) {
  const [removing, setRemoving] = useState(false);
  const first = windowContaining(schedule, change.firstWindowStart);

  const remove = async () => {
    const confirmed = await confirm({
      title: t("settings.pay.payday.removeConfirmTitle"),
      message: t("settings.pay.payday.removeConfirmMessage"),
      confirmLabel: t("settings.pay.payday.remove"),
      destructive: true,
    });
    if (!confirmed) return;
    setRemoving(true);
    try {
      await onRemove();
    } finally {
      setRemoving(false);
    }
  };

  return (
    <PaySheet open={open} onOpenChange={(next) => !next && onClose()} title={t("settings.pay.payday.detailTitle")} dismissible={!removing}>
      <ListSection>
        <ListRow title={t("settings.pay.current.payday")} value={paydayMove(change)} />
        <ListRow title={t("settings.pay.entry.period")} value={formatRange(change.firstWindowStart, through)} />
        <ListRow title={t("settings.pay.payday.firstPayout")} value={formatFullDate(adjustedPayout(first))} />
      </ListSection>
      <div className="flex flex-col gap-2">
        <Button variant="secondary" block onClick={onEdit} disabled={removing}>
          <Pencil className="size-4" aria-hidden />
          {t("settings.pay.entry.correct")}
        </Button>
        <button
          type="button"
          onClick={remove}
          disabled={removing}
          className="pressable inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full text-callout font-semibold text-danger hover:bg-danger/10 disabled:opacity-50"
        >
          <Trash2 className="size-4" aria-hidden />
          {t("settings.pay.payday.remove")}
        </button>
      </div>
    </PaySheet>
  );
}
