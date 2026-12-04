import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { ImageOff, LoaderCircle, RotateCw } from "lucide-react";
import { useState } from "react";
import { t } from "@/i18n";
import { cn } from "@/ui/cn";

/** A chat image's storage URL, through messages:attachmentUrl (same access rule as GET /attachments). */
export function useAttachmentUrl(attachmentId: string | null) {
  return useQuery(api.messages.attachmentUrl, attachmentId ? { attachment_id: attachmentId } : "skip");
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
  const src = localSrc ?? remote ?? undefined;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<"loading" | "loaded" | "failed">("loading");
  const missing = !localSrc && remote === null;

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
      {state === "loading" && !missing &&
        (fit === "cover" ? (
          <div className="absolute inset-0 animate-pulse bg-surface-2 motion-reduce:animate-none" aria-hidden />
        ) : (
          // Full screen on black: a grey slab the size of the screen reads as a broken photo.
          <div className="absolute inset-0 grid place-items-center" aria-hidden>
            <LoaderCircle className="size-6 animate-spin text-white/60 motion-reduce:animate-none" />
          </div>
        ))}
      {(state === "failed" || missing) && (
        <div className="absolute inset-0 grid place-items-center text-text-3">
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
              }}
              className="grid size-11 place-items-center rounded-full bg-surface/80 text-text-2"
            >
              <RotateCw className="size-5" aria-hidden />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
