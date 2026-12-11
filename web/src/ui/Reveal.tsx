import { motion, stagger } from "motion/react";
import type { ReactNode } from "react";
import { ease, RISE, spring } from "./motion";

const hidden = { opacity: 0, y: RISE };
const shown = {
  opacity: 1,
  y: 0,
  transition: { opacity: { duration: 0.25, ease: ease.out }, y: spring.page },
};

/** Content that rises into place as it fades in when it mounts, such as data that just loaded. */
export function FadeIn({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <motion.div
      className={className}
      initial={hidden}
      animate={{ ...shown, transition: { opacity: { ...shown.transition.opacity, delay }, y: { ...spring.page, delay } } }}
    >
      {children}
    </motion.div>
  );
}

/**
 * Reveals its `StaggerItem` children one after another, `gap` seconds apart, once `show` is true.
 * Reduced motion keeps the fades and drops the rise (MotionConfig reducedMotion="user").
 */
export function Stagger({
  children,
  show = true,
  gap = 0.06,
  delay = 0,
  className,
}: {
  children: ReactNode;
  show?: boolean;
  gap?: number;
  delay?: number;
  className?: string;
}) {
  return (
    <motion.div
      className={className}
      initial="hidden"
      animate={show ? "shown" : "hidden"}
      variants={{ hidden: {}, shown: { transition: { delayChildren: stagger(gap, { startDelay: delay }) } } }}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div className={className} variants={{ hidden, shown }}>
      {children}
    </motion.div>
  );
}
