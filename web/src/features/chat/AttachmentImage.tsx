import { api } from "@convex/_generated/api";
import { useAction } from "convex/react";
import { ImageOff, LoaderCircle, RotateCw } from "lucide-react";
import { useIsPresent } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { cn } from "@/ui/cn";
import { acquire } from "./attachmentCache";

/**
 * A chat image's blob URL: undefined while loading, null when this user may not read it.
 * `retry` asks again after a failed fetch.
 */
export function useAttachmentUrl(id: string | null, localSrc?: string) {
  const attachmentId = localSrc ? null : id;
  const fetchBytes = useAction(api.messages.attachmentBytes);
  const fetchRef = useRef(fetchBytes);
  fetchRef.current = fetchBytes;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ id: string | null; url: string | null | undefined; failed: boolean }>({
    id: null,
    url: undefined,
    failed: false,
  });

  useEffect(() => {
    if (!attachmentId) return;
    let live = true;
    const hold = acquire(attachmentId, () => fetchRef.current({ attachment_id: attachmentId }));
    hold.url.then(
      (url) => live && setResult({ id: attachmentId, url, failed: false }),
      () => live && setResult({ id: attachmentId, url: undefined, failed: true }),
    );
    return () => {
      live = false;
      hold.release();
    };
  }, [attachmentId, attempt]);

  const current = result.id === attachmentId && attachmentId !== null;
  return {
    url: localSrc ?? (current ? result.url : undefined),
    failed: current && result.failed,
    retry: () => {
      setResult({ id: attachmentId, url: undefined, failed: false });
      setAttempt((n) => n + 1);
    },
  };
}

type ImageProps = {
  className?: string;
  open?: { label: string; onClick: () => void };
  fit?: "cover" | "contain";
};

export function AttachmentImage({ attachmentId, src, ...props }: ImageProps & { attachmentId: string | null; src?: string }) {
  const source = useAttachmentUrl(attachmentId, src);
  return <AttachmentView source={source} {...props} />;
}

/** The gallery shares this source with Save so both recover together after a retry. */
export function AttachmentView({ source, className, open, fit = "cover", onRetry }: ImageProps & {
  source: ReturnType<typeof useAttachmentUrl>;
  onRetry?: () => void;
}) {
  const present = useIsPresent();
  const src = source.url ?? undefined;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<"loading" | "loaded" | "failed">("loading");
  const missing = source.url === null;
  const failedFetch = source.failed;

  const image = src && state !== "failed" && (
    <img
      key={attempt}
      src={src}
      alt=""
      draggable={false}
      onLoad={() => setState("loaded")}
      onError={() => setState("failed")}
      className={cn(
        "size-full transition-opacity duration-200",
        fit === "cover" ? "object-cover" : "object-contain",
        state === "loaded" ? "opacity-100" : "opacity-0",
      )}
    />
  );
  return (
    <span inert={!present} className={cn("relative block overflow-hidden", fit === "cover" && "bg-surface-2", className)}>
      {open && !missing && !failedFetch && state !== "failed" ? (
        <button
          type="button"
          onClick={open.onClick}
          aria-label={open.label}
          className="block size-full rounded-[inherit] transition-[filter] hover:brightness-95 focus-visible:-outline-offset-4 active:brightness-90"
        >
          {image}
        </button>
      ) : image}
      {state === "loading" && !missing && !failedFetch &&
        (fit === "cover" ? (
          <span className="pointer-events-none absolute inset-0 animate-pulse bg-text/10 motion-reduce:animate-none" aria-hidden />
        ) : (
          // Full screen on black: a grey slab the size of the screen reads as a broken photo.
          <span className="absolute inset-0 grid place-items-center" aria-hidden>
            <LoaderCircle className="size-6 animate-spin text-white/60 motion-reduce:animate-none" />
          </span>
        ))}
      {(state === "failed" || missing || failedFetch) && (
        <span className={cn("absolute inset-0 grid place-items-center", fit === "cover" ? "text-text-3" : "text-white/80")}>
          {missing ? (
            <ImageOff className="size-6" aria-hidden />
          ) : (
            <button
              type="button"
              aria-label={t("common.retry")}
              onClick={(event) => {
                event.stopPropagation();
                onRetry?.();
                setState("loading");
                setAttempt((n) => n + 1);
                if (failedFetch) source.retry();
              }}
              className="press-control relative z-[2] grid size-11 max-h-full max-w-full place-items-center rounded-full bg-surface text-text-2 hover:text-text focus-visible:-outline-offset-2"
            >
              <RotateCw className="size-5" aria-hidden />
            </button>
          )}
        </span>
      )}
    </span>
  );
}
