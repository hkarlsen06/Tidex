import { useReducedMotion } from "motion/react";
import { fade, spring } from "./motion";

/**
 * Props for a `motion` row that grows in when it is added and shrinks away when it is removed, so
 * the rows under it slide. The rows go in `<AnimatePresence initial={false}>`, so rows already there
 * when the list first shows stay still. In a flex or grid parent with a gap, pass that gap in px so
 * a row takes its gap with it, as `Collapse` does. With reduced motion a row takes or gives up its
 * height at once and only fades.
 */
export function useRowMotion(gap = 0) {
  const reduce = useReducedMotion();
  const size = reduce ? { duration: 0 } : spring.size;
  return {
    initial: reduce ? { opacity: 0 } : { opacity: 0, height: 0, marginTop: -gap, overflow: "hidden" },
    animate: { opacity: 1, height: "auto", marginTop: 0, transition: { default: size, opacity: fade.in }, transitionEnd: { overflow: "visible" } },
    exit: { opacity: 0, height: 0, marginTop: -gap, overflow: "hidden", transition: { default: size, opacity: fade.out } },
  } as const;
}
