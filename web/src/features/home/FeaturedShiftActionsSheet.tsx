import { Clock, FileText, X } from "lucide-react";
import { t } from "@/i18n";
import { Sheet } from "@/ui";

const row = "flex min-h-12 w-full items-center gap-3 px-5 text-start text-body text-text transition-colors hover:bg-surface-2/60 active:bg-surface-2";

/** What a tap on a running featured shift offers when the clock buttons are hidden (the iOS action dialog). */
export function FeaturedShiftActionsSheet({
  open,
  onOpenChange,
  onDetails,
  onEndNow,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDetails: () => void;
  onEndNow: () => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t("common.inProgress")} size="sm" hideClose>
      <div className="flex flex-col pb-3 [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-separator">
        <button type="button" className={row} onClick={onDetails}>
          <FileText className="size-5 text-text-2" aria-hidden />
          {t("shifts.details")}
        </button>
        <button type="button" className={row} onClick={onEndNow}>
          <Clock className="size-5 text-text-2" aria-hidden />
          {t("dashboard.featuredShift.actions.endNow")}
        </button>
        <button type="button" className={row} onClick={() => onOpenChange(false)}>
          <X className="size-5 text-text-2" aria-hidden />
          {t("common.cancel")}
        </button>
      </div>
    </Sheet>
  );
}
