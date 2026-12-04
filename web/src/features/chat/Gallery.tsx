import { ChevronLeft, ChevronRight, CircleArrowDown, CircleCheck, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "@/i18n";
import { toast } from "@/ui/Toast";
import { AttachmentImage, useAttachmentUrl } from "./AttachmentImage";
import type { ChatAttachment } from "./useChatThread";

export type GalleryItem = { messageKey: string; attachment: ChatAttachment };

const DISMISS_DRAG_PX = 120;

async function download(url: string, name: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(String(response.status));
  const blob = await response.blob();
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

function SaveButton({ item }: { item: GalleryItem }) {
  const remote = useAttachmentUrl(item.attachment.localSrc ? null : item.attachment.id);
  const url = item.attachment.localSrc ?? remote.url;
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  useEffect(() => setState("idle"), [item.attachment.id]);
  if (!url) return <span className="size-11" />;
  const saved = state === "saved";
  return (
    <button
      type="button"
      disabled={state === "saving"}
      aria-label={saved ? t("friends.chat.image.saved") : t("friends.chat.action.save_image")}
      onClick={async () => {
        setState("saving");
        try {
          await download(url, `tidex-${item.attachment.id ?? "image"}.jpg`);
          setState("saved");
        } catch {
          setState("idle");
          toast.error(t("friends.chat.image.save_failed"));
        }
      }}
      className="grid size-11 place-items-center rounded-full bg-black/30 text-white/90 disabled:opacity-60"
    >
      {saved ? <CircleCheck className="size-7" aria-hidden /> : <CircleArrowDown className="size-7" aria-hidden />}
    </button>
  );
}

/**
 * FriendsChatImageGalleryOverlay: every image in the thread on black, paged with arrows,
 * keys or a swipe; a swipe down or Escape closes it; save downloads the original.
 */
export function Gallery({ items, start, onClose }: { items: GalleryItem[]; start: number; onClose: () => void }) {
  const [index, setIndex] = useState(start);
  const [drag, setDrag] = useState({ x: 0, y: 0 });
  const origin = useRef<{ x: number; y: number } | null>(null);
  const close = useRef<HTMLButtonElement>(null);
  const item = items[index];

  useEffect(() => {
    close.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowRight") setIndex((i) => Math.min(items.length - 1, i + 1));
      if (event.key === "ArrowLeft") setIndex((i) => Math.max(0, i - 1));
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [items.length, onClose]);

  useEffect(() => {
    if (!item) onClose();
  }, [item, onClose]);
  if (!item) return null;

  const fade = Math.max(0.4, 1 - Math.abs(drag.y) / 400);
  const button = "grid size-11 place-items-center rounded-full bg-black/30 text-white/90";

  return createPortal(
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label={t("friends.chat.preview.image")}
      className="fixed inset-0 z-[70] flex flex-col bg-black text-white select-none"
      style={{ backgroundColor: `rgb(0 0 0 / ${fade})` }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <SaveButton item={item} />
        <button ref={close} type="button" onClick={onClose} aria-label={t("common.dismiss")} className={button}>
          <X className="size-6" aria-hidden />
        </button>
      </div>
      <div
        className="relative flex flex-1 touch-none items-center justify-center overflow-hidden"
        onPointerDown={(event) => {
          origin.current = { x: event.clientX, y: event.clientY };
          (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (!origin.current) return;
          const dx = event.clientX - origin.current.x;
          const dy = event.clientY - origin.current.y;
          setDrag(Math.abs(dy) > Math.abs(dx) ? { x: 0, y: Math.max(0, dy) } : { x: dx, y: 0 });
        }}
        onPointerUp={() => {
          if (drag.y > DISMISS_DRAG_PX) onClose();
          else if (drag.x < -60) setIndex((i) => Math.min(items.length - 1, i + 1));
          else if (drag.x > 60) setIndex((i) => Math.max(0, i - 1));
          origin.current = null;
          setDrag({ x: 0, y: 0 });
        }}
        onPointerCancel={() => {
          origin.current = null;
          setDrag({ x: 0, y: 0 });
        }}
      >
        <AnimatePresence initial={false} mode="popLayout">
          <motion.div
            key={item.attachment.id ?? item.attachment.localSrc}
            className="flex size-full items-center justify-center p-2 md:p-12"
            style={{ x: drag.x, y: drag.y }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <AttachmentImage
              attachmentId={item.attachment.id}
              src={item.attachment.localSrc}
              fit="contain"
              className="size-full"
            />
          </motion.div>
        </AnimatePresence>
        {items.length > 1 && (
          <>
            <button
              type="button"
              disabled={index === 0}
              onClick={() => setIndex((i) => i - 1)}
              aria-label={t("common.back")}
              className={`${button} absolute start-3 top-1/2 hidden -translate-y-1/2 disabled:opacity-0 md:grid`}
            >
              <ChevronLeft className="size-6 rtl:-scale-x-100" aria-hidden />
            </button>
            <button
              type="button"
              disabled={index === items.length - 1}
              onClick={() => setIndex((i) => i + 1)}
              aria-label={t("common.next")}
              className={`${button} absolute end-3 top-1/2 hidden -translate-y-1/2 disabled:opacity-0 md:grid`}
            >
              <ChevronRight className="size-6 rtl:-scale-x-100" aria-hidden />
            </button>
          </>
        )}
      </div>
      {items.length > 1 && (
        <p
          className="pointer-events-none absolute inset-x-0 bottom-[max(1.5rem,env(safe-area-inset-bottom))] mx-auto w-fit rounded-full bg-black/35 px-3 py-1 text-footnote text-white/90 tabular"
          aria-label={t("friends.accessibility.position", index + 1, items.length)}
        >
          {index + 1} / {items.length}
        </p>
      )}
    </motion.div>,
    document.body,
  );
}
