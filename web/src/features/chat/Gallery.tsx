import { ChevronLeft, ChevronRight, CircleArrowDown, CircleCheck, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { t } from "@/i18n";
import { toast } from "@/ui/Toast";
import { AttachmentImage, useAttachmentUrl } from "./AttachmentImage";
import type { ChatAttachment } from "./useChatThread";
import { clampZoom, DOUBLE_TAP_SCALE, NO_ZOOM, zoomAt, type Zoom } from "./zoom";

export type GalleryItem = { messageKey: string; attachment: ChatAttachment };

const DISMISS_DRAG_PX = 120;
const TAP_SLOP_PX = 10;
const DOUBLE_TAP_MS = 300;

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
 * keys or a swipe; a swipe down or Escape closes it; save downloads the original. Pinch,
 * ctrl+wheel or a double tap zooms up to 4x and a drag pans; paging and the swipe-down close
 * only work at 1x.
 */
export function Gallery({ items, start, onClose }: { items: GalleryItem[]; start: number; onClose: () => void }) {
  const [index, setIndex] = useState(start);
  const [drag, setDrag] = useState({ x: 0, y: 0 });
  const origin = useRef<{ x: number; y: number } | null>(null);
  const close = useRef<HTMLButtonElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const tap = useRef<{ x: number; y: number; at: number; moved: boolean } | null>(null);
  const lastTap = useRef<{ x: number; y: number; at: number } | null>(null);
  const item = items[index];
  const itemKey = item ? (item.attachment.id ?? item.attachment.localSrc ?? "") : "";
  const [zoomState, setZoomState] = useState<Zoom & { key: string; smooth: boolean }>({ ...NO_ZOOM, key: "", smooth: false });
  const zoom = zoomState.key === itemKey ? zoomState : { ...NO_ZOOM, key: itemKey, smooth: false };
  const zoomed = zoom.scale > 1;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  const box = () => {
    const rect = stage.current?.getBoundingClientRect();
    return { rect, width: rect?.width ?? 0, height: rect?.height ?? 0 };
  };
  const apply = (next: Zoom, smooth = false) => setZoomState({ ...next, key: itemKey, smooth });
  const centred = (clientX: number, clientY: number) => {
    const { rect, width, height } = box();
    return { px: clientX - (rect?.left ?? 0) - width / 2, py: clientY - (rect?.top ?? 0) - height / 2, width, height };
  };
  const toggleZoom = (clientX: number, clientY: number) => {
    const { px, py, width, height } = centred(clientX, clientY);
    const current = zoomRef.current;
    apply(current.scale > 1 ? NO_ZOOM : zoomAt(NO_ZOOM, DOUBLE_TAP_SCALE, px, py, width, height), true);
  };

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

  // Native listeners: React's wheel handler is passive, and ctrl+wheel must not zoom the page.
  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      const current = zoomRef.current;
      if (!event.ctrlKey && current.scale === 1) return;
      event.preventDefault();
      const rect = node.getBoundingClientRect();
      const next = event.ctrlKey
        ? zoomAt(
            current,
            Math.exp(-event.deltaY * 0.01),
            event.clientX - rect.left - rect.width / 2,
            event.clientY - rect.top - rect.height / 2,
            rect.width,
            rect.height,
          )
        : clampZoom({ ...current, x: current.x - event.deltaX, y: current.y - event.deltaY }, rect.width, rect.height);
      setZoomState({ ...next, key: current.key, smooth: false });
    };
    const stop = (event: Event) => event.preventDefault();
    node.addEventListener("wheel", onWheel, { passive: false });
    node.addEventListener("gesturestart", stop);
    node.addEventListener("gesturechange", stop);
    return () => {
      node.removeEventListener("wheel", onWheel);
      node.removeEventListener("gesturestart", stop);
      node.removeEventListener("gesturechange", stop);
    };
  }, [item]);

  useEffect(() => {
    if (!item) onClose();
  }, [item, onClose]);
  if (!item) return null;

  const fade = Math.max(0.4, 1 - Math.abs(drag.y) / 400);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture?.(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size > 1) {
      origin.current = null;
      tap.current = null;
      setDrag({ x: 0, y: 0 });
    } else {
      origin.current = zoomed ? null : { x: event.clientX, y: event.clientY };
      tap.current = { x: event.clientX, y: event.clientY, at: event.timeStamp, moved: false };
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) return;
    const gesture = tap.current;
    if (gesture && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > TAP_SLOP_PX) gesture.moved = true;
    const others = [...pointers.current.entries()].filter(([id]) => id !== event.pointerId).map(([, point]) => point);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const { width, height } = box();
    if (others[0]) {
      const other = others[0];
      const before = Math.hypot(previous.x - other.x, previous.y - other.y);
      const after = Math.hypot(event.clientX - other.x, event.clientY - other.y);
      if (before === 0) return;
      const mid = centred((event.clientX + other.x) / 2, (event.clientY + other.y) / 2);
      const shiftX = (event.clientX - previous.x) / 2;
      const shiftY = (event.clientY - previous.y) / 2;
      const scaled = zoomAt(zoomRef.current, after / before, mid.px, mid.py, width, height);
      apply(clampZoom({ ...scaled, x: scaled.x + shiftX, y: scaled.y + shiftY }, width, height));
    } else if (zoomRef.current.scale > 1) {
      const current = zoomRef.current;
      apply(clampZoom({ ...current, x: current.x + event.clientX - previous.x, y: current.y + event.clientY - previous.y }, width, height));
    } else if (origin.current) {
      const dx = event.clientX - origin.current.x;
      const dy = event.clientY - origin.current.y;
      setDrag(Math.abs(dy) > Math.abs(dx) ? { x: 0, y: Math.max(0, dy) } : { x: dx, y: 0 });
    }
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.delete(event.pointerId)) return;
    const gesture = tap.current;
    tap.current = null;
    if (pointers.current.size > 0) return;
    if (gesture && !gesture.moved) {
      const earlier = lastTap.current;
      if (earlier && gesture.at - earlier.at < DOUBLE_TAP_MS && Math.hypot(gesture.x - earlier.x, gesture.y - earlier.y) < 3 * TAP_SLOP_PX) {
        lastTap.current = null;
        toggleZoom(gesture.x, gesture.y);
      } else {
        lastTap.current = { x: gesture.x, y: gesture.y, at: gesture.at };
      }
    } else if (!zoomed) {
      if (drag.y > DISMISS_DRAG_PX) onClose();
      else if (drag.x < -60) setIndex((i) => Math.min(items.length - 1, i + 1));
      else if (drag.x > 60) setIndex((i) => Math.max(0, i - 1));
    }
    origin.current = null;
    setDrag({ x: 0, y: 0 });
  };

  const onPointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
    tap.current = null;
    if (pointers.current.size === 0) origin.current = null;
    setDrag({ x: 0, y: 0 });
  };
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
        ref={stage}
        className="relative flex flex-1 touch-none items-center justify-center overflow-hidden overscroll-contain"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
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
            <div
              data-zoom={zoom.scale}
              className={`size-full ${zoom.smooth ? "transition-transform duration-200 motion-reduce:transition-none" : ""}`}
              style={{ transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})` }}
            >
              <AttachmentImage
                attachmentId={item.attachment.id}
                src={item.attachment.localSrc}
                fit="contain"
                className="size-full"
              />
            </div>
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
