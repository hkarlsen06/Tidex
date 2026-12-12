import { Check, ChevronLeft, ChevronRight, Download, LoaderCircle, X } from "lucide-react";
import { animate, AnimatePresence, motion, useIsPresent, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { t, textDirection } from "@/i18n";
import { cn } from "@/ui/cn";
import { fade, spring } from "@/ui/motion";
import { toast } from "@/ui/Toast";
import { AttachmentView, useAttachmentUrl } from "./AttachmentImage";
import type { ChatAttachment } from "./useChatThread";
import { clampZoom, containedSize, DOUBLE_TAP_SCALE, NO_ZOOM, SNAP_BACK_SCALE, zoomAt, type Zoom } from "./zoom";

type GalleryItem = { messageKey: string; attachment: ChatAttachment };

/** Stable when older messages load, a sender deletes a photo, or a local upload finishes. */
export const galleryKey = (messageKey: string, attachment: ChatAttachment) => `${messageKey}:${attachment.index}`;

const DISMISS_DRAG_PX = 120;
const TAP_SLOP_PX = 10;
const DOUBLE_TAP_MS = 300;

type ZoomState = Zoom & { key: string; smooth: boolean };

async function download(url: string, name: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(String(response.status));
  const blob = await response.blob();
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  const extension = /^image\/(png|webp|heic|heif)$/.exec(blob.type)?.[1] ?? "jpg";
  link.download = `${name}.${extension}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

const galleryButton = "press-control grid size-11 place-items-center rounded-full bg-black/60 text-white hover:bg-black/75 focus-visible:outline-white";

function SaveButton({ id, url }: { id: string | null; url: string | null | undefined }) {
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  if (url === null) return <span className="size-11" />;
  const saved = state === "saved";
  return (
    <button
      type="button"
      tabIndex={url ? 0 : -1}
      aria-disabled={!url || state === "saving"}
      aria-busy={state === "saving"}
      aria-label={saved ? t("friends.chat.image.saved") : t("friends.chat.action.save_image")}
      onClick={async () => {
        if (!url || state === "saving") return;
        setState("saving");
        try {
          await download(url, `tidex-${id ?? "image"}`);
          setState("saved");
        } catch {
          setState("idle");
          toast.error(t("friends.chat.image.save_failed"));
        }
      }}
      className={cn(galleryButton, !url && "opacity-40")}
    >
      {state === "saving" ? (
        <LoaderCircle className="size-6 animate-spin motion-reduce:animate-none" aria-hidden />
      ) : saved ? (
        <Check className="size-6 animate-pop-in" aria-hidden />
      ) : (
        <Download className="size-6" aria-hidden />
      )}
    </button>
  );
}

/** A page slides in from the side it was swiped or stepped toward; with reduced motion it fades instead. */
const pageVariants = {
  // x stays in % throughout: a page caught between px and % jumps when it is interrupted.
  enter: ({ direction, reduce }: PageMotion) => ({ x: `${reduce ? 0 : direction * 100}%`, opacity: reduce ? 0 : 1 }),
  center: { x: "0%", opacity: 1 },
  exit: ({ direction, reduce }: PageMotion) => ({ x: `${reduce ? 0 : -direction * 100}%`, opacity: reduce ? 0 : 1 }),
};
type PageMotion = { direction: number; reduce: boolean };

/**
 * FriendsChatImageGalleryOverlay: every image in the thread on black, paged with arrows,
 * keys or a swipe; a swipe down or Escape closes it; save downloads the original. A pinch
 * (touch or trackpad), ctrl+wheel or a double tap zooms up to 4x and a drag pans; paging and
 * the swipe-down close only work at 1x. Render it inside AnimatePresence, so it fades out on close.
 */
export function Gallery({ items, start, onClose }: { items: GalleryItem[]; start: string; onClose: () => void }) {
  const [{ itemKey, direction }, setPage] = useState({ itemKey: start, direction: 0 });
  const keys = useMemo(() => items.map((item) => galleryKey(item.messageKey, item.attachment)), [items]);
  const index = keys.indexOf(itemKey);
  const go = useCallback((step: number) => {
    setPage((page) => {
      const current = keys.indexOf(page.itemKey);
      const next = current < 0 ? undefined : keys[current + step];
      return next ? { itemKey: next, direction: step } : page;
    });
  }, [keys]);
  const reduce = useReducedMotion() ?? false;
  // The drag follows the finger through motion values, so a let-go springs back instead of jumping.
  const dragX = useMotionValue(0);
  const dragY = useMotionValue(0);
  const backdrop = useTransform(dragY, (y) => `rgb(0 0 0 / ${Math.max(0.4, 1 - Math.abs(y) / 400)})`);
  const settle = () => {
    for (const value of [dragX, dragY]) {
      if (reduce) value.set(0);
      else animate(value, 0, spring.page);
    }
  };
  const origin = useRef<{ x: number; y: number } | null>(null);
  const close = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const stage = useRef<HTMLDivElement>(null);
  const zoomBox = useRef<HTMLDivElement | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const tap = useRef<{ x: number; y: number; at: number; moved: boolean } | null>(null);
  const lastTap = useRef<{ x: number; y: number; at: number } | null>(null);
  const item = items[index];
  const source = useAttachmentUrl(item?.attachment.id ?? null, item?.attachment.localSrc);
  const forward = textDirection() === "rtl" ? -1 : 1;
  const [zoomState, setZoomState] = useState<ZoomState>({ ...NO_ZOOM, key: itemKey, smooth: false });
  // Like updateUIView's resetZoom: a photo paged away from is back at 1x when it returns.
  if (zoomState.key !== itemKey) setZoomState({ ...NO_ZOOM, key: itemKey, smooth: false });
  const zoom = zoomState.key === itemKey ? zoomState : { ...NO_ZOOM, key: itemKey, smooth: false };
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  // Writes the ref too, so the second finger's move in the same frame builds on the first's.
  const apply = (next: Zoom, smooth = false) => {
    const clean = {
      ...next,
      x: Math.abs(next.x) < 0.01 ? 0 : next.x,
      y: Math.abs(next.y) < 0.01 ? 0 : next.y,
    };
    zoomRef.current = { ...clean, key: zoomRef.current.key, smooth };
    setZoomState(zoomRef.current);
  };
  /** The stage's centre and size, and the photo's drawn size at 1x inside the padded zoom box. */
  const measure = () => {
    const rect = stage.current?.getBoundingClientRect() ?? new DOMRect();
    const box = zoomBox.current;
    const img = box?.querySelector("img");
    const image = containedSize(
      { width: img?.naturalWidth ?? 0, height: img?.naturalHeight ?? 0 },
      { width: box?.offsetWidth ?? rect.width, height: box?.offsetHeight ?? rect.height },
    );
    const centre = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    return { centre, view: { width: rect.width, height: rect.height }, image };
  };
  const zoomBy = (factor: number, clientX: number, clientY: number) => {
    const { centre, view, image } = measure();
    apply(clampZoom(zoomAt(zoomRef.current, factor, clientX - centre.x, clientY - centre.y), view, image));
  };
  // handleDoubleTap: zoom to 2x with the tapped point moved to the centre, or back to 1x.
  const toggleZoom = (clientX: number, clientY: number) => {
    const { centre, view, image } = measure();
    const zoomIn = { scale: DOUBLE_TAP_SCALE, x: DOUBLE_TAP_SCALE * (centre.x - clientX), y: DOUBLE_TAP_SCALE * (centre.y - clientY) };
    apply(zoomRef.current.scale > 1 ? NO_ZOOM : clampZoom(zoomIn, view, image), true);
  };

  // Once per opening: the thread re-renders while the gallery is open, and must not pull focus back to the close button.
  // Focus and scrolling go back as soon as it closes, so the page is in use again while the gallery fades out.
  const present = useIsPresent();
  const presentRef = useRef(present);
  presentRef.current = present;
  const restore = useRef<(() => void) | null>(null);
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    close.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    restore.current = () => {
      restore.current = null;
      document.body.style.overflow = overflow;
      if (opener?.isConnected) opener.focus();
    };
    return () => restore.current?.();
  }, []);
  useEffect(() => {
    if (!present) restore.current?.();
    else if (document.activeElement === document.body || document.activeElement?.matches(":disabled, [inert] *")) {
      close.current?.focus({ preventScroll: true });
    }
  }, [present, itemKey, index, items.length, source.url]);

  useEffect(() => {
    const trapTab = (event: KeyboardEvent) => {
      const root = dialog.current;
      if (!root) return;
      const buttons = [...root.querySelectorAll<HTMLElement>('button:enabled:not([tabindex="-1"], [inert] *)')].filter((el) => el.offsetParent !== null);
      const first = buttons[0];
      const last = buttons.at(-1);
      if (!first || !last) return;
      const active = document.activeElement;
      const inside = root.contains(active);
      if (event.shiftKey && (active === first || !inside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !inside)) {
        event.preventDefault();
        first.focus();
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (!presentRef.current) return;
      if (event.key === "Escape") onCloseRef.current();
      if (event.key === "Tab") trapTab(event);
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "ArrowRight") go(forward);
      if (event.key === "ArrowLeft") go(-forward);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [forward, go]);

  // Native listeners: React's wheel handler is passive, and a pinch must not zoom the page.
  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      const current = zoomRef.current;
      if (!event.ctrlKey && current.scale === 1) return;
      event.preventDefault();
      if (event.ctrlKey) {
        zoomBy(Math.exp(-event.deltaY * 0.01), event.clientX, event.clientY);
      } else {
        const { view, image } = measure();
        apply(clampZoom({ ...current, x: current.x - event.deltaX, y: current.y - event.deltaY }, view, image));
      }
    };
    // Safari sends a trackpad pinch as gesture events whose scale runs from 1 since gesturestart. iOS
    // Safari also sends them during a touch pinch, which the pointer handlers already follow.
    let gestureScale = 1;
    const onGestureStart = (event: Event) => {
      event.preventDefault();
      gestureScale = 1;
    };
    const onGestureChange = (event: Event) => {
      event.preventDefault();
      const { scale, clientX, clientY } = event as Event & { scale: number; clientX: number; clientY: number };
      const factor = scale / gestureScale;
      gestureScale = scale;
      if (pointers.current.size === 0) zoomBy(factor, clientX, clientY);
    };
    const onGestureEnd = (event: Event) => {
      event.preventDefault();
      if (pointers.current.size === 0 && zoomRef.current.scale <= SNAP_BACK_SCALE) apply(NO_ZOOM, true);
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    node.addEventListener("gesturestart", onGestureStart);
    node.addEventListener("gesturechange", onGestureChange);
    node.addEventListener("gestureend", onGestureEnd);
    return () => {
      node.removeEventListener("wheel", onWheel);
      node.removeEventListener("gesturestart", onGestureStart);
      node.removeEventListener("gesturechange", onGestureChange);
      node.removeEventListener("gestureend", onGestureEnd);
    };
  }, [item]);

  useEffect(() => {
    if (!item) onClose();
  }, [item, onClose]);
  if (!item) return null;

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    // Capturing on the stage would send a chevron's or retry button's click to the stage instead.
    if ((event.target as Element).closest("button")) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size > 1) {
      origin.current = null;
      tap.current = null;
      settle();
    } else {
      dragX.stop();
      dragY.stop();
      // A finger that catches the photo mid spring-back picks it up where it is.
      origin.current = zoomRef.current.scale > 1 ? null : { x: event.clientX - dragX.get(), y: event.clientY - dragY.get() };
      tap.current = { x: event.clientX, y: event.clientY, at: event.timeStamp, moved: false };
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) return;
    const gesture = tap.current;
    if (gesture && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > TAP_SLOP_PX) gesture.moved = true;
    const other = [...pointers.current.entries()].find(([id]) => id !== event.pointerId)?.[1];
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const current = zoomRef.current;
    if (other) {
      // Scale about the old midpoint, then move with it, so the photo stays under both fingers.
      const before = Math.hypot(previous.x - other.x, previous.y - other.y);
      if (before === 0) return;
      const after = Math.hypot(event.clientX - other.x, event.clientY - other.y);
      const { centre, view, image } = measure();
      const scaled = zoomAt(current, after / before, (previous.x + other.x) / 2 - centre.x, (previous.y + other.y) / 2 - centre.y);
      const shift = { x: (event.clientX - previous.x) / 2, y: (event.clientY - previous.y) / 2 };
      apply(clampZoom({ ...scaled, x: scaled.x + shift.x, y: scaled.y + shift.y }, view, image));
    } else if (current.scale > 1) {
      const { view, image } = measure();
      apply(clampZoom({ ...current, x: current.x + event.clientX - previous.x, y: current.y + event.clientY - previous.y }, view, image));
    } else if (origin.current) {
      const dx = event.clientX - origin.current.x;
      const dy = event.clientY - origin.current.y;
      const down = Math.abs(dy) > Math.abs(dx);
      dragX.set(down ? 0 : dx);
      dragY.set(down ? Math.max(0, dy) : 0);
    }
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.delete(event.pointerId)) return;
    const gesture = tap.current;
    tap.current = null;
    // scrollViewDidEndZooming: a pinch that ends just above 1x goes back to 1x.
    if (pointers.current.size === 1 && zoomRef.current.scale <= SNAP_BACK_SCALE) apply(NO_ZOOM, true);
    if (pointers.current.size > 0) return;
    if (gesture && !gesture.moved) {
      const earlier = lastTap.current;
      if (earlier && gesture.at - earlier.at < DOUBLE_TAP_MS && Math.hypot(gesture.x - earlier.x, gesture.y - earlier.y) < 3 * TAP_SLOP_PX) {
        lastTap.current = null;
        toggleZoom(gesture.x, gesture.y);
      } else {
        lastTap.current = { x: gesture.x, y: gesture.y, at: gesture.at };
      }
    } else if (zoomRef.current.scale === 1) {
      // Closing leaves the photo where the finger let go while the gallery fades out.
      if (dragY.get() > DISMISS_DRAG_PX) {
        origin.current = null;
        onClose();
        return;
      }
      if (dragX.get() < -60) go(forward);
      else if (dragX.get() > 60) go(-forward);
    }
    origin.current = null;
    settle();
  };

  const onPointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
    tap.current = null;
    if (pointers.current.size === 0) origin.current = null;
    settle();
  };

  return createPortal(
    <motion.div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label={t("friends.chat.preview.image")}
      aria-hidden={!present || undefined}
      inert={!present}
      className={cn("fixed inset-0 z-[70] flex flex-col bg-black text-white select-none", !present && "pointer-events-none")}
      style={{ backgroundColor: backdrop }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: fade.in }}
      exit={{ opacity: 0, transition: fade.out }}
    >
      <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <SaveButton key={itemKey} id={item.attachment.id} url={source.url} />
        <button ref={close} type="button" onClick={onClose} aria-label={t("common.dismiss")} className={galleryButton}>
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
        <motion.div
          className="relative size-full"
          style={{ x: dragX, y: dragY }}
          initial={reduce ? false : { scale: 0.96 }}
          animate={{ scale: 1, transition: spring.page }}
          exit={{ scale: reduce ? 1 : 0.96, transition: fade.out }}
        >
          {/* Pages slide without overshoot, like the paged TabView on iOS. */}
          <AnimatePresence initial={false} mode="popLayout" custom={{ direction: direction * forward, reduce }}>
            <motion.div
              key={itemKey}
              className="flex size-full items-center justify-center p-2 md:p-12"
              custom={{ direction: direction * forward, reduce }}
              variants={pageVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ x: spring.size, opacity: fade.in }}
            >
              <div
                ref={(node) => {
                  // The page leaving under AnimatePresence detaches later and must not clear the new one.
                  if (node) zoomBox.current = node;
                }}
                data-zoom={zoom.scale}
                className={`size-full ${zoom.smooth ? "transition-transform duration-200 motion-reduce:transition-none" : ""}`}
                style={{ transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})` }}
              >
                <AttachmentView
                  key={item.attachment.localSrc ?? item.attachment.id}
                  source={source}
                  fit="contain"
                  className="size-full"
                  onRetry={() => close.current?.focus({ preventScroll: true })}
                />
              </div>
            </motion.div>
          </AnimatePresence>
        </motion.div>
        {items.length > 1 && (
          <>
            <button
              type="button"
              disabled={index === 0}
              onClick={() => go(-1)}
              aria-label={t("common.back")}
              className={cn(galleryButton, "absolute start-3 top-1/2 hidden -translate-y-1/2 disabled:opacity-0 md:grid")}
            >
              <ChevronLeft className="size-6 rtl:-scale-x-100" aria-hidden />
            </button>
            <button
              type="button"
              disabled={index === items.length - 1}
              onClick={() => go(1)}
              aria-label={t("common.next")}
              className={cn(galleryButton, "absolute end-3 top-1/2 hidden -translate-y-1/2 disabled:opacity-0 md:grid")}
            >
              <ChevronRight className="size-6 rtl:-scale-x-100" aria-hidden />
            </button>
          </>
        )}
      </div>
      {items.length > 1 && (
        <p
          className="pointer-events-none absolute inset-x-0 bottom-[max(1.5rem,env(safe-area-inset-bottom))] mx-auto md:bottom-3 w-fit rounded-full bg-black/65 px-3 py-1 text-footnote text-white tabular"
          role="status"
        >
          <span aria-hidden dir="ltr">{index + 1} / {items.length}</span>
          <span className="sr-only">{t("friends.accessibility.position", index + 1, items.length)}</span>
        </p>
      )}
    </motion.div>,
    document.body,
  );
}
