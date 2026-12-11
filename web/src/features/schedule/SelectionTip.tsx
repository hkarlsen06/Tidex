import { MousePointerClick, Pointer, X } from "lucide-react";
import { t } from "@/i18n";
import { useMediaQuery } from "@/ui";

/** ShiftSelectionTip: how to select days, until the first selection or a dismissal. Touch gets iOS's wording; a mouse needs a modifier key. */
export function SelectionTip({ onDismiss }: { onDismiss: () => void }) {
  const touch = useMediaQuery("(pointer: coarse)");
  const Icon = touch ? Pointer : MousePointerClick;
  return (
    <div className="flex items-start gap-3 rounded-card bg-surface-2 p-3" data-testid="selection-tip">
      <Icon className="mt-0.5 size-5 shrink-0 text-link" aria-hidden />
      <div className="min-w-0 flex-1 text-pretty">
        <p className="text-subheadline font-semibold text-text">{touch ? t("shifts.selectionTip.title") : t("web.schedule.selectionTip.title")}</p>
        <p className="text-footnote text-text-2">{touch ? t("shifts.selectionTip.message") : t("web.schedule.selectionTip.message")}</p>
      </div>
      <button type="button" onClick={onDismiss} aria-label={t("common.dismiss")} className="-m-2 grid size-11 shrink-0 place-items-center rounded-full text-text-3 transition-[color,scale] duration-200 ease-spring hover:text-text active:scale-90 active:duration-100 active:ease-out motion-reduce:active:scale-100">
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}
