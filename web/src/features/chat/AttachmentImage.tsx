import { api } from "@convex/_generated/api";
import { useAction } from "convex/react";
import { ImageOff, LoaderCircle, RotateCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { cn } from "@/ui/cn";
import { acquire } from "./attachmentCache";
import { PRESS } from "./press";

/**
 * A chat image's blob URL: undefined while loading, null when this user may not read it.
 * `retry` asks again after a failed fetch.
 */
export function useAttachmentUrl(attachmentId: string | null) {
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
    url: current ? result.url : undefined,
    failed: current && result.failed,
    retry: () => setAttempt((n) => n + 1),
  };
}

/**
 * A chat image: a placeholder while it loads, and a retry button when it fails, like
 * FriendsChatImageLoader's didFail state. `src` skips the lookup for a pending local image.
 */
export function AttachmentImage({
  attachmentId,
  src: localSrc,
  className,
  fit = "cover",
}: {
  attachmentId: string | null;
  src?: string;
  className?: string;
  fit?: "cover" | "contain";
}) {
  const remote = useAttachmentUrl(localSrc ? null : attachmentId);
  const src = localSrc ?? remote.url ?? undefined;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<"loading" | "loaded" | "failed">("loading");
  const missing = !localSrc && remote.url === null;
  const failedFetch = !localSrc && remote.failed;

  return (
    <div className={cn("relative overflow-hidden", fit === "cover" && "bg-surface-2", className)}>
      {src && state !== "failed" && (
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
      )}
      {state === "loading" && !missing && !failedFetch &&
        (fit === "cover" ? (
          <div className="absolute inset-0 animate-pulse bg-surface-2 motion-reduce:animate-none" aria-hidden />
        ) : (
          // Full screen on black: a grey slab the size of the screen reads as a broken photo.
          <div className="absolute inset-0 grid place-items-center" aria-hidden>
            <LoaderCircle className="size-6 animate-spin text-white/60 motion-reduce:animate-none" />
          </div>
        ))}
      {(state === "failed" || missing || failedFetch) && (
        <div className="absolute inset-0 grid animate-fade-in place-items-center text-text-3">
          {missing ? (
            <ImageOff className="size-6" aria-hidden />
          ) : (
            <button
              type="button"
              aria-label={t("common.retry")}
              onClick={(event) => {
                event.stopPropagation();
                setState("loading");
                setAttempt((n) => n + 1);
                if (failedFetch) remote.retry();
              }}
              className={cn("grid size-11 place-items-center rounded-full bg-surface/80 text-text-2 hover:text-text", PRESS)}
            >
              <RotateCw className="size-5" aria-hidden />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
