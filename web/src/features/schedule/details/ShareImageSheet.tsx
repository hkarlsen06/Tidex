import { Eye, EyeOff } from "lucide-react";
import { useEffect, useState } from "react";
import { t } from "@/i18n";
import { Button, ErrorBanner, Sheet, Spinner } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { shareImage } from "./shareCard";

type Rendered = { earnings: Blob | null; hidden: Blob } | "failed" | null;

/** A tappable option row of the share sheets. */
export const shareRow =
  "pressable flex min-h-14 w-full items-center gap-3 rounded-lg bg-surface px-5 py-3 text-start wrap-anywhere shadow-subtle hover:bg-[color-mix(in_srgb,var(--color-surface-2)_60%,var(--color-surface))] disabled:opacity-50";

type OptionsProps = {
  title: string;
  filename: string;
  render: (includeEarnings: boolean) => Promise<Blob>;
  withEarnings?: boolean;
  testId: string;
  /** Called once the image went to the share sheet or downloaded. */
  onShared: () => void;
};

/**
 * ShareOptionsSheet and CalendarShareOptionsSheet's content: a card as an image, with the earnings
 * or without them. Both are drawn when it shows, so a tap can hand the file to the share sheet while
 * it still counts as the person's own gesture. `render` must change identity when what it draws
 * does. `withEarnings` false leaves the earnings option out.
 */
export function ShareImageOptions({ title, filename, render, withEarnings = true, testId, onShared }: OptionsProps) {
  const [rendered, setRendered] = useState<Rendered>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setRendered(null);
    Promise.all([withEarnings ? render(true) : null, render(false)]).then(
      ([earnings, hidden]) => current && setRendered({ earnings, hidden }),
      () => current && setRendered("failed"),
    );
    return () => {
      current = false;
    };
  }, [render, withEarnings, attempt]);

  const ready = rendered !== null && rendered !== "failed" ? rendered : null;
  const share = async (blob: Blob) => {
    if (await shareImage(blob, filename, title)) onShared();
  };

  return (
    <div className="flex flex-col gap-3 pb-2" data-testid={testId} aria-busy={rendered === null}>
      {withEarnings && (
        <button type="button" className={shareRow} disabled={!ready?.earnings} onClick={() => ready?.earnings && void share(ready.earnings)}>
          <Eye className="size-6 shrink-0 text-text-2" aria-hidden />
          <span className="flex-1 text-body font-medium text-text">{t("shifts.shareShowEarnings")}</span>
          <span className="size-5 shrink-0">{rendered === null && <Spinner label={t("common.loading")} />}</span>
        </button>
      )}
      <button type="button" className={shareRow} disabled={!ready} onClick={() => ready && void share(ready.hidden)}>
        <EyeOff className="size-6 shrink-0 text-text-2" aria-hidden />
        <span className="flex-1 text-body font-medium text-text">{t("shifts.shareHideEarnings")}</span>
        {!withEarnings && <span className="size-5 shrink-0">{rendered === null && <Spinner label={t("common.loading")} />}</span>}
      </button>
      <Collapse open={rendered === "failed"} gap={12}>
        <ErrorBanner action={<Button variant="plain" onClick={() => setAttempt((n) => n + 1)}>{t("common.retry")}</Button>}>
          {t("common.error.generic")}
        </ErrorBanner>
      </Collapse>
    </div>
  );
}

/** The image options as a sheet of their own. */
export function ShareImageSheet({
  open,
  onOpenChange,
  title,
  ...options
}: Omit<OptionsProps, "onShared"> & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} size="sm" title={title}>
      {open && <ShareImageOptions title={title} {...options} onShared={() => onOpenChange(false)} />}
    </Sheet>
  );
}
