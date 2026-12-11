import { useIsPresent } from "motion/react";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/ui/cn";
import { Sheet, type SheetProps } from "@/ui/Sheet";
import { Swap } from "@/ui/Swap";

/** What the page on show decides about the sheet around it. */
type Frame = { dismissible: boolean; hideClose: boolean; hasFooter: boolean };
type Handlers = Pick<SheetProps, "onOpenChange" | "onDismissAttempt">;

type Host = {
  title: HTMLElement | null;
  footer: HTMLElement | null;
  /** False once the host has moved on from the page it opened with, so the next page's title and footer fade in. */
  opening: boolean;
  report(frame: Frame, handlers: Handlers): void;
};

const HostContext = createContext<Host | null>(null);

const sameFrame = (a: Frame, b: Frame) => a.dismissible === b.dismissible && a.hideClose === b.hideClose && a.hasFooter === b.hasFooter;

/**
 * One sheet for pay sheets that lead into each other, such as "What changed?" and then the editor
 * (`presentedSheet` on iOS). Each page renders a `PaySheet`. Moving to another page crossfades the
 * content while the sheet glides to its new height, where two sheets would cut from one to the
 * other. A new `page` starts the next page with fresh state. Keep `size` the same for every page a
 * flow can reach, because the sheet cuts to a new width.
 */
export function PaySheetHost({ open, page, size = "lg", children }: { open: boolean; page: string | number; size?: SheetProps["size"]; children: ReactNode }) {
  const [title, setTitle] = useState<HTMLElement | null>(null);
  const [footer, setFooter] = useState<HTMLElement | null>(null);
  const [frame, setFrame] = useState<Frame>({ dismissible: true, hideClose: false, hasFooter: false });
  const handlers = useRef<Handlers>({ onOpenChange: () => {} });
  const reported = useRef(frame);
  const report = useCallback((next: Frame, nextHandlers: Handlers) => {
    handlers.current = nextHandlers;
    reported.current = next;
    setFrame((current) => (sameFrame(current, next) ? current : next));
  }, []);

  const [firstPage, setFirstPage] = useState(page);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setFirstPage(page);
  }
  const opening = page === firstPage;
  const host = useMemo<Host>(() => ({ title, footer, opening, report }), [title, footer, opening, report]);

  // The control that moved to the next page leaves with the last one, so focus starts over on the
  // new page the way it does when a sheet opens. The new page has reported its frame by now, but the
  // sheet still shows the last page's close button, which a page that hides it is about to remove.
  const shownPage = useRef(page);
  useEffect(() => {
    if (shownPage.current === page) return;
    shownPage.current = page;
    const dialog = title?.closest<HTMLElement>('[role="dialog"]');
    if (!open || !dialog) return;
    const close = reported.current.hideClose ? null : dialog.querySelector<HTMLElement>('[data-slot="dialog-close"]');
    (close ?? dialog).focus({ preventScroll: true });
  }, [page, open, title]);

  return (
    <HostContext.Provider value={host}>
      <Sheet
        open={open}
        onOpenChange={(next) => handlers.current.onOpenChange(next)}
        onDismissAttempt={() => handlers.current.onDismissAttempt?.()}
        dismissible={frame.dismissible}
        hideClose={frame.hideClose}
        size={size}
        title={<span ref={setTitle} className="block" />}
        footer={frame.hasFooter ? <div ref={setFooter} className="contents" /> : undefined}
      >
        <Swap id={page} resize={false}>
          {children}
        </Swap>
      </Sheet>
    </HostContext.Provider>
  );
}

/** A `Sheet` that, inside a `PaySheetHost`, becomes one of its pages. */
export function PaySheet(props: SheetProps) {
  const host = useContext(HostContext);
  return host ? <HostedPage host={host} {...props} /> : <Sheet {...props} />;
}

function HostedPage({ host, title, footer, children, onOpenChange, onDismissAttempt, dismissible = true, hideClose = false }: SheetProps & { host: Host }) {
  // A page on its way out leaves the title and footer to the page coming in.
  const present = useIsPresent();
  const hasFooter = !!footer;
  const { report } = host;
  useLayoutEffect(() => {
    if (present) report({ dismissible, hideClose, hasFooter }, { onOpenChange, onDismissAttempt });
  });
  const enter = !host.opening && "animate-fade-in";
  return (
    <>
      {present && host.title && createPortal(<span className={cn("block", enter)}>{title}</span>, host.title)}
      {present && hasFooter && host.footer && createPortal(<div className={cn("flex flex-col gap-2", enter)}>{footer}</div>, host.footer)}
      {children}
    </>
  );
}
