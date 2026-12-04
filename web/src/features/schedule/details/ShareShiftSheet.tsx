import type { PricedShift } from "@payroll";
import { Eye, EyeOff } from "lucide-react";
import { useEffect, useState } from "react";
import { t } from "@/i18n";
import { Sheet, Spinner } from "@/ui";
import { renderShiftCard, shareImage } from "./shareCard";

type Rendered = { earnings: Blob; hidden: Blob } | "failed" | null;

const rowClass = "flex min-h-14 w-full items-center gap-3 rounded-lg bg-surface px-5 py-3 text-start hover:bg-surface-2/60 disabled:opacity-50";

/**
 * ShareOptionsSheet: the shift card as an image, with the earnings or without them. Both are
 * drawn when the sheet opens, so a tap can hand the file to the share sheet while it still counts
 * as the person's own gesture.
 */
export function ShareShiftSheet({ shift, currency, open, onOpenChange }: { shift: PricedShift | null; currency: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [rendered, setRendered] = useState<Rendered>(null);

  useEffect(() => {
    if (!open || !shift) return;
    let current = true;
    setRendered(null);
    Promise.all([renderShiftCard(shift, currency, true), renderShiftCard(shift, currency, false)]).then(
      ([earnings, hidden]) => current && setRendered({ earnings, hidden }),
      () => current && setRendered("failed"),
    );
    return () => {
      current = false;
    };
  }, [open, shift, currency]);

  const ready = rendered !== null && rendered !== "failed" ? rendered : null;
  const share = async (blob: Blob) => {
    if (!shift) return;
    if (await shareImage(blob, `tidex-shift-${shift.shift.shift_date}.png`, t("shifts.shareTitle"))) onOpenChange(false);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange} size="sm" title={t("shifts.shareTitle")}>
      <div className="flex flex-col gap-3 pb-2" data-testid="share-shift">
        <button type="button" className={rowClass} disabled={!ready} onClick={() => ready && void share(ready.earnings)}>
          <Eye className="size-6 shrink-0 text-text-2" aria-hidden />
          <span className="flex-1 text-body font-medium text-text">{t("shifts.shareShowEarnings")}</span>
          {rendered === null && <Spinner />}
        </button>
        <button type="button" className={rowClass} disabled={!ready} onClick={() => ready && void share(ready.hidden)}>
          <EyeOff className="size-6 shrink-0 text-text-2" aria-hidden />
          <span className="flex-1 text-body font-medium text-text">{t("shifts.shareHideEarnings")}</span>
        </button>
        {rendered === "failed" && <p className="text-footnote text-danger">{t("common.error.generic")}</p>}
      </div>
    </Sheet>
  );
}
