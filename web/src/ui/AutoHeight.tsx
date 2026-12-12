import { type ReactNode, useLayoutEffect, useRef } from "react";
import { cn } from "./cn";
import { useMediaQuery } from "./useMediaQuery";

/** Changes closer together than this can be one animation inside the box, which the box follows. */
const FOLLOW_MS = 40;
/**
 * How far the content may be from the drawn box for a quick change to count as part of such an
 * animation. Content that animates its own height starts slowly, so its second frame lands close.
 * A second step right after another, such as a list arriving just after its header, lands further
 * away and glides instead.
 */
const FOLLOW_PX = 48;

/**
 * A box that glides to its content's height when the content grows or shrinks, instead of
 * snapping. The first height, and a change that comes with a new width such as a window resize,
 * apply at once. When the content animates its own height, such as a Collapse opening inside it,
 * the box follows it frame by frame. It clips its content only while it moves, so focus rings and
 * shadows inside it are whole at rest.
 */
export function AutoHeight({ children, className }: { children: ReactNode; className?: string }) {
  const reduce = useMediaQuery("(prefers-reduced-motion: reduce)");
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const outer = box.current;
    const inner = content.current;
    if (!outer || !inner || reduce) return;
    let width = -1;
    let shown = -1;
    let changedAt = Number.NEGATIVE_INFINITY;
    let followEnd = 0;
    let frame = 0;
    const settle = () => {
      outer.style.overflowY = "";
    };
    const setHeight = (height: string) => {
      outer.style.transition = "none";
      outer.style.height = height;
      void outer.offsetHeight;
      outer.style.transition = "";
    };
    const onEnd = (event: TransitionEvent) => {
      if (event.target === outer && event.propertyName === "height") settle();
    };
    const observer = new ResizeObserver(([entry]) => {
      // A dialog scales on entry. Its transformed bounds would leave the body too short after it settles.
      const height = entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height;
      const nextWidth = entry.contentRect.width;
      const now = performance.now();
      const quick = now - changedAt < FOLLOW_MS;
      const initial = width === -1;
      const widthChanged = !initial && Math.abs(nextWidth - width) > 0.5;
      width = nextWidth;
      // Ignore sub-pixel rounding jitter from nested AutoHeights or fractional text metrics.
      if (!initial && !widthChanged && Math.abs(height - shown) < 0.5) return;
      const from = shown;
      shown = height;
      // Don't start the follow window on mount: a fast query landing within 40 ms of a sheet
      // opening should glide to its new height instead of snapping.
      if (!initial) changedAt = now;
      const following = outer.style.height === "auto";
      window.clearTimeout(followEnd);
      window.cancelAnimationFrame(frame);

      // Keep focus rings visible at the sides. Resize on the next frame so a nested box
      // doesn't notify its sheet or parent AutoHeight again in the same observer pass.
      if (!initial && !following) outer.style.overflowY = "clip";
      const follow = quick && (following || Math.abs(height - outer.offsetHeight) <= FOLLOW_PX);
      frame = window.requestAnimationFrame(() => {
        if (initial || widthChanged) {
          setHeight(`${height}px`);
          settle();
          return;
        }
        if (follow) {
          // Let layout track an inner animation without adding a second transition.
          if (!following) setHeight("auto");
          settle();
          followEnd = window.setTimeout(() => setHeight(`${shown}px`), FOLLOW_MS * 2);
          return;
        }
        if (following) setHeight(`${from}px`);
        outer.style.overflowY = "clip";
        outer.style.height = `${height}px`;
      });
    });
    observer.observe(inner);
    outer.addEventListener("transitionend", onEnd);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
      window.clearTimeout(followEnd);
      outer.style.height = "";
      settle();
      outer.removeEventListener("transitionend", onEnd);
    };
  }, [reduce]);

  return (
    <div ref={box} className={cn("[transition:height_var(--spring-size)]", className)}>
      {/* flow-root keeps the children's margins inside, so the measured height includes them. */}
      <div ref={content} className="flow-root">
        {children}
      </div>
    </div>
  );
}
