import { Eye, EyeOff } from "lucide-react";
import { useEffect, useState } from "react";
import { t } from "@/i18n";
import { Sheet, Spinner } from "@/ui";
import { shareImage } from "./shareCard";

type Rendered = { earnings: Blob | null; hidden: Blob } | "failed" | null;

const rowClass = "flex min-h-14 w-full items-center gap-3 rounded-lg bg-surface px-5 py-3 text-start hover:bg-surface-2/60 disabled:opacity-50";

/**
 * ShareOptionsSheet and CalendarShareOptionsSheet: a card as an image, with the earnings or
 * without them. Both are drawn when the sheet opens, so a tap can hand the file to the share
 * sheet while it still counts as the person's own gesture. `render` must change identity when
 * what it draws does. `withEarnings` false leaves the earnings option out.
 */
export function ShareImageSheet({
  open,
  onOpenChange,
  title,
  filename,
  render,
  withEarnings = true,
  testId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  filename: string;
  render: (includeEarnings: boolean) => Promise<Blob>;
  withEarnings?: boolean;
  testId: string;
}) {
  const [rendered, setRendered] = useState<Rendered>(null);

  useEffect(() => {
    if (!open) return;
    let current = true;
    setRendered(null);
    Promise.all([withEarnings ? render(true) : null, render(false)]).then(
      ([earnings, hidden]) => current && setRendered({ earnings, hidden }),
      () => current && setRendered("failed"),
    );
    return () => {
      current = false;
    };
  }, [open, render, withEarnings]);

  const ready = rendered !== null && rendered !== "failed" ? rendered : null;
  const share = async (blob: Blob) => {
    if (await shareImage(blob, filename, title)) onOpenChange(false);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange} size="sm" title={title}>
      <div className="flex flex-col gap-3 pb-2" data-testid={testId}>
        {withEarnings && (
          <button type="button" className={rowClass} disabled={!ready?.earnings} onClick={() => ready?.earnings && void share(ready.earnings)}>
            <Eye className="size-6 shrink-0 text-text-2" aria-hidden />
            <span className="flex-1 text-body font-medium text-text">{t("shifts.shareShowEarnings")}</span>
            {rendered === null && <Spinner />}
          </button>
        )}
        <button type="button" className={rowClass} disabled={!ready} onClick={() => ready && void share(ready.hidden)}>
          <EyeOff className="size-6 shrink-0 text-text-2" aria-hidden />
          <span className="flex-1 text-body font-medium text-text">{t("shifts.shareHideEarnings")}</span>
        </button>
        {rendered === "failed" && <p className="text-footnote text-danger">{t("common.error.generic")}</p>}
      </div>
    </Sheet>
  );
}
