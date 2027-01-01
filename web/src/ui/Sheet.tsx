import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@ui-sdk/react/dialog";
import { X } from "lucide-react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { type ReactNode, type RefObject, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { t } from "@/i18n";
import { AutoHeight } from "./AutoHeight";
import { Button } from "./Button";
import { cn } from "./cn";
import { Collapse } from "./Collapse";
import { fade, spring } from "./motion";
import { useBackCloses } from "./useBackCloses";
import { WIDE } from "./useMediaQuery";

export type SheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Runs after the open or close animation finishes. */
  onOpenChangeComplete?: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  /** Boxes go edge to edge here. Text outside a box takes `label-inset-lg`, which puts it on the title's line. */
  children?: ReactNode;
  /** Buttons pinned under the content. */
  footer?: ReactNode;
  /** Blocks Escape, outside presses and swipe-down, e.g. while a form has unsaved changes. */
  dismissible?: boolean;
  onDismissAttempt?: () => void;
  /** Hides the close button for flows that need an explicit answer. */
  hideClose?: boolean;
  /** Width of the centered dialog on wide screens. */
  size?: "sm" | "md" | "lg";
  /** The element that takes focus on open, such as the main action. Defaults to the first focusable one, often Close. */
  initialFocus?: RefObject<HTMLElement | null>;
};

const widths = { sm: "md:w-[min(26rem,calc(100%-2rem))]", md: "md:w-[min(32rem,calc(100%-2rem))]", lg: "md:w-[min(40rem,calc(100%-2rem))]" };

// Sheets that are open, oldest first. A sheet opened from another one is a sibling in the React tree,
// so the dialog SDK doesn't see it as nested and the one underneath has to find out here.
let openSheets: string[] = [];
const listeners = new Set<() => void>();
const publish = (next: string[]) => {
  openSheets = next;
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** True while another sheet is open on top of this one. */
function useCovered(id: string, open: boolean) {
  useEffect(() => {
    if (!open) return;
    publish([...openSheets, id]);
    return () => publish(openSheets.filter((other) => other !== id));
  }, [id, open]);
  return useSyncExternalStore(
    subscribe,
    () => open && openSheets.includes(id) && openSheets.at(-1) !== id,
    () => false,
  );
}

/**
 * The element that had focus when the sheet opened, such as the row that opens it. A sheet has no
 * dialog trigger, so without this the dialog sends focus back to the page's first link on close.
 * Read during render, before the dialog moves focus inside itself.
 */
function useOpener(open: boolean) {
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current && typeof document !== "undefined") {
    const active = document.activeElement;
    opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
  }
  wasOpen.current = open;
  return opener;
}

/**
 * What the sheet showed while it was open. Callers often clear the state their content reads as
 * they close the sheet, which would empty it during its exit, so a closing sheet keeps its last look.
 */
function useWhileOpen<T>(open: boolean, value: T): T {
  const last = useRef(value);
  if (open) last.current = value;
  return open ? value : last.current;
}

/**
 * Whether the body has more content below its visible part, so the pinned footer needs a hairline to
 * show where that content goes, like an iOS toolbar once content scrolls under it.
 */
function useContentBelow() {
  const [below, setBelow] = useState(false);
  const ref = useCallback((body: HTMLDivElement | null) => {
    if (!body) return;
    const update = () => setBelow(body.scrollHeight - body.scrollTop - body.clientHeight > 1);
    // The body keeps its height once it reaches the sheet's maximum, so watch what's inside it too.
    const resize = new ResizeObserver(update);
    const watch = () => {
      resize.observe(body);
      for (const child of body.children) resize.observe(child);
    };
    watch();
    const added = new MutationObserver(watch);
    added.observe(body, { childList: true });
    body.addEventListener("scroll", update, { passive: true });
    return () => {
      resize.disconnect();
      added.disconnect();
      body.removeEventListener("scroll", update);
    };
  }, []);
  return [ref, below] as const;
}

/**
 * A form sheet's `footer` row, like iOS's Cancel and Save toolbar items: Cancel at the start and the
 * sheet's main action, passed as `children`, at the end, at equal widths. Anything else, such as
 * Delete, goes in the footer under this row.
 */
export function SheetActions({
  onCancel,
  cancelDisabled,
  cancelLabel = t("common.cancel"),
  children,
}: {
  onCancel: () => void;
  cancelDisabled?: boolean;
  cancelLabel?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <Button variant="secondary" disabled={cancelDisabled} onClick={onCancel}>
        {cancelLabel}
      </Button>
      {children}
    </div>
  );
}

function SheetCloseButton({ transition }: { transition: typeof spring.size | { duration: number } }) {
  const present = useIsPresent();
  return (
    <motion.div
      inert={!present}
      aria-hidden={!present || undefined}
      className={cn("shrink-0 overflow-visible", !present && "pointer-events-none")}
      initial={{ opacity: 0, scale: 0.85, width: 0, marginInlineStart: -12 }}
      animate={{ opacity: 1, scale: 1, width: 30, marginInlineStart: 0, transition: { default: transition, opacity: fade.in } }}
      exit={{ opacity: 0, scale: 0.85, width: 0, marginInlineStart: -12, transition: { default: transition, opacity: fade.out } }}
    >
      <DialogClose
        aria-label={t("common.done")}
        className="relative grid size-[30px] shrink-0 place-items-center rounded-full bg-surface-2 text-text-2 transition-[color,background-color,scale] duration-200 ease-spring before:absolute before:-inset-[7px] before:content-[''] hover:bg-[color-mix(in_srgb,var(--tx-surface-2)_93%,var(--tx-text))] hover:text-text active:scale-90 active:duration-100 active:ease-out motion-reduce:active:scale-100"
      >
        <X className="size-4" strokeWidth={2.5} aria-hidden />
      </DialogClose>
    </motion.div>
  );
}

/**
 * A bottom sheet under 768 px (swipe down to close) and a centered dialog above,
 * decided each time it opens.
 */
export function Sheet({
  open,
  onOpenChange,
  onOpenChangeComplete,
  title,
  description,
  children,
  footer,
  dismissible = true,
  onDismissAttempt,
  hideClose,
  size = "md",
  initialFocus,
}: SheetProps) {
  const covered = useCovered(useId(), open);
  useBackCloses(open);
  const opener = useOpener(open);
  const reduce = useReducedMotion() ?? false;
  const presentation = typeof window !== "undefined" && matchMedia(WIDE).matches ? "dialog" : "sheet";
  const [body, contentBelow] = useContentBelow();
  // A sheet mounted already open (e.g. a keyed form) would skip its entrance in ui-sdk because
  // opener === "initial". Mounting closed for one pre-paint tick lets it slide/fade in every time.
  const [mounted, setMounted] = useState(!open);
  useLayoutEffect(() => {
    if (!mounted) setMounted(true);
  }, [mounted]);
  const [nudging, setNudging] = useState(false);
  const shown = useWhileOpen(open, { title, description, children, footer, hideClose });
  // Keep the last description while its Collapse folds closed on a step change.
  const lastDescription = useRef<ReactNode>(null);
  if (shown.description) lastDescription.current = shown.description;
  const closeTransition = reduce ? { duration: 0 } : spring.size;

  return (
    <Dialog
      open={mounted && open}
      onOpenChange={(next) => onOpenChange(next)}
      onOpenChangeComplete={onOpenChangeComplete}
      presentation={presentation}
      dismissible={dismissible}
      onDismissAttempt={() => {
        if (!reduce && presentation === "dialog") setNudging(true);
        onDismissAttempt?.();
      }}
    >
      {/* The bottom sheet dims the page itself; the centered dialog needs this backdrop. */}
      {presentation === "dialog" && (
        <DialogBackdrop className="fixed inset-0 z-50 bg-scrim transition-opacity duration-200 data-ending-style:opacity-0 data-ending-style:duration-150 data-ending-style:ease-in data-starting-style:opacity-0" />
      )}
      <DialogContent
        initialFocus={initialFocus && (() => initialFocus.current)}
        finalFocus={() => opener.current}
        data-covered={covered ? "" : undefined}
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget && event.animationName === "dialog-nudge") setNudging(false);
        }}
        className={cn(
          "gap-0 border-0 bg-background p-0 text-body text-text shadow-floating",
          // In dark mode the shadow is black on a dimmed black page, so a hairline marks the edge.
          "dark:ring-1 dark:ring-separator dark:ring-inset",
          "data-[presentation=sheet]:bottom-0 data-[presentation=sheet]:max-h-[92dvh] data-[presentation=sheet]:w-full data-[presentation=sheet]:rounded-t-card",
          "data-[presentation=dialog]:rounded-card data-[presentation=dialog]:opacity-100 data-[presentation=dialog]:transition-[opacity,scale] data-[presentation=dialog]:duration-200",
          // It leaves faster than it came, as everything else does.
          "data-[presentation=dialog]:data-starting-style:scale-95 data-[presentation=dialog]:data-starting-style:opacity-0 data-[presentation=dialog]:data-ending-style:scale-[0.97] data-[presentation=dialog]:data-ending-style:opacity-0 data-[presentation=dialog]:data-ending-style:duration-150 data-[presentation=dialog]:data-ending-style:ease-in",
          // A sheet opened over this one dims it with its own backdrop, and this one steps back under it, as on iOS.
          "data-covered:scale-[0.96] data-[presentation=sheet]:origin-bottom data-[presentation=sheet]:transition-[scale] data-[presentation=sheet]:duration-200",
          nudging && "animate-nudge",
          widths[size],
        )}
      >
        <div className="mx-auto mt-2 h-1.5 w-9 shrink-0 rounded-full bg-text-3/40 md:hidden" aria-hidden />
        {/* A grid, so the close button centres on the title row, whether that is one line or an avatar, and a description runs under it.
            The title row stays at least 30 px tall so toggling hideClose never jumps the header height. */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto] grid-rows-[minmax(30px,auto)_auto] items-center gap-x-3 px-5 pt-4 pb-2">
          <DialogTitle className="min-w-0 text-title3 font-semibold tracking-tight text-balance wrap-anywhere text-text">{shown.title}</DialogTitle>
          <AnimatePresence initial={false}>
            {!shown.hideClose && <SheetCloseButton key="sheet-close" transition={closeTransition} />}
          </AnimatePresence>
          <Collapse open={!!shown.description} className="col-span-2">
            {lastDescription.current && (
              <DialogDescription className="pt-1 text-subheadline text-pretty wrap-anywhere text-text-2">{lastDescription.current}</DialogDescription>
            )}
          </Collapse>
        </div>
        <div ref={body} className={cn("min-h-0 flex-1 scroll-py-4 overflow-y-auto overscroll-contain sheet-gutter", shown.footer ? "pb-4" : "pb-[max(1.25rem,env(safe-area-inset-bottom))]")}>
          {/* Content that grows or shrinks while the sheet is open glides the sheet to its new height. */}
          <AutoHeight>{shown.children}</AutoHeight>
        </div>
        {/* A footer that comes or goes with a step, such as Edit's Cancel and Save, grows or shrinks
            with the body instead of popping in. shrink-0, or a sheet at its full height would squeeze
            it while its overflow is hidden. */}
        <Collapse open={!!shown.footer} className="shrink-0">
          {shown.footer && (
            <div
              className={cn(
                "flex flex-col gap-2 border-t sheet-gutter pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] transition-colors",
                contentBelow ? "border-separator" : "border-transparent",
              )}
            >
              {shown.footer}
            </div>
          )}
        </Collapse>
      </DialogContent>
    </Dialog>
  );
}
