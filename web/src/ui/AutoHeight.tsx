import { type ReactNode, useLayoutEffect, useRef } from "react";
import { cn } from "./cn";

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
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const outer = box.current;
    const inner = content.current;
    if (!outer || !inner) return;
    let width = -1;
    let shown = -1;
    let changedAt = Number.NEGATIVE_INFINITY;
    let followEnd = 0;
    const settle = () => {
      outer.style.overflow = "";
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
    // ResizeObserver runs after layout and before paint, so the new height lands in the same frame
    // as the content change and nothing spills out for a frame first.
    const observer = new ResizeObserver(([entry]) => {
      // A dialog scales on entry. Its transformed bounds would leave the body too short after it settles.
      const height = entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height;
      const nextWidth = entry?.contentRect.width ?? width;
      const now = performance.now();
      const quick = now - changedAt < FOLLOW_MS;
      const initial = width === -1;
      const widthChanged = !initial && Math.abs(nextWidth - width) > 0.5;
      const jump = initial || widthChanged || matchMedia("(prefers-reduced-motion: reduce)").matches;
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
      if (jump) {
        setHeight(`${height}px`);
        settle();
        return;
      }
      // offsetHeight also stays in layout coordinates while an ancestor scales.
      if (quick && (following || Math.abs(height - outer.offsetHeight) <= FOLLOW_PX)) {
        // Height auto tracks the content inside layout. A height set here would reach a box around
        // this one, such as a phone sheet that positions itself from its size, a frame late.
        setHeight("auto");
        settle();
        followEnd = window.setTimeout(() => setHeight(`${shown}px`), FOLLOW_MS * 2);
        return;
      }
      // Coming from auto, start where the content was, not where it is now. Mid-glide, the
      // transition turns towards the new height from where it is.
      if (following) setHeight(`${from}px`);
      outer.style.overflow = "hidden";
      outer.style.height = `${height}px`;
    });
    observer.observe(inner);
    outer.addEventListener("transitionend", onEnd);
    return () => {
      observer.disconnect();
      window.clearTimeout(followEnd);
      outer.removeEventListener("transitionend", onEnd);
    };
  }, []);

  return (
    <div ref={box} className={cn("[transition:height_var(--spring-size)]", className)}>
      {/* flow-root keeps the children's margins inside, so the measured height includes them. */}
      <div ref={content} className="flow-root">
        {children}
      </div>
    </div>
  );
}
