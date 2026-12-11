import { motion, PresenceContext, useReducedMotion } from "motion/react";
import { type ReactNode, useRef } from "react";
import { textDirection } from "@/i18n";
import { fade, spring } from "@/ui/motion";

/** How far a month's content travels as it arrives, as far as the month pill's label does. */
const SLIDE = 24;

/**
 * One month's content, which arrives from the side the month came from as it fades in, as iOS's
 * cardTransition does. `month` is any number that grows with the month, such as year * 12 + month.
 * A new `id` in the same month, such as a filter, only fades. The old content goes at once, so the
 * page never holds two copies of a day. Nothing moves on the first render.
 */
export function MonthSlide({ month, id = month, className, children }: { month: number; id?: string | number; className?: string; children: ReactNode }) {
  const reduce = useReducedMotion();
  const state = useRef({ month, id, offset: 0, moved: false });
  const last = state.current;
  if (id !== last.id) {
    const step = reduce ? 0 : Math.sign(month - last.month);
    state.current = { month, id, offset: step * (textDirection() === "rtl" ? -1 : 1) * SLIDE, moved: true };
  }
  const { offset, moved } = state.current;
  return (
    // An AnimatePresence around this, such as a crossfading panel that skipped its first animation,
    // would otherwise hold back every later month too: motion passes initial={false} down to all of
    // a present child's descendants.
    <PresenceContext.Provider value={null}>
      <motion.div
        key={id}
        className={className}
        initial={moved ? { opacity: 0, x: offset } : false}
        animate={{ opacity: 1, x: 0, transition: { x: spring.page, opacity: fade.in } }}
      >
        {children}
      </motion.div>
    </PresenceContext.Provider>
  );
}
