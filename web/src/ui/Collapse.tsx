import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { type ReactNode, useRef, useState } from "react";
import { cn } from "./cn";
import { fade, spring } from "./motion";

/**
 * Content that opens and closes: its height grows from nothing while it fades in, and shrinks back
 * while it fades out, so whatever sits below it slides instead of jumping. It keeps showing its last
 * content while it closes, so `<Collapse open={!!error}>{error}</Collapse>` closes with the message.
 *
 * In a flex or grid parent with a gap, pass that gap in px: the closed box then takes back its gap
 * too, where it would otherwise leave one behind for the length of the exit.
 */
export function Collapse({
  open,
  children,
  className,
  gap = 0,
}: {
  open: boolean;
  children: ReactNode;
  className?: string;
  gap?: number;
}) {
  // AnimatePresence skips initial on the first render; remember whether this mount started open so
  // its overflow is visible at rest from frame 1 instead of waiting for an animation that never runs.
  const startedOpen = useRef(open);
  if (!open) startedOpen.current = false;

  return (
    <AnimatePresence initial={false}>
      {open && (
        <CollapseBody key="collapse" className={className} gap={gap} initiallyOpen={startedOpen.current}>
          {children}
        </CollapseBody>
      )}
    </AnimatePresence>
  );
}

function CollapseBody({
  children,
  className,
  gap,
  initiallyOpen,
}: {
  children: ReactNode;
  className?: string;
  gap: number;
  initiallyOpen: boolean;
}) {
  const present = useIsPresent();
  const reduce = useReducedMotion() ?? false;
  const [settled, setSettled] = useState(initiallyOpen || reduce);
  const closed = { height: 0, opacity: 0, marginTop: -gap };
  const openStyle = { height: "auto", opacity: 1, marginTop: 0 };

  return (
    <motion.div
      // flow-root contains children's vertical margins at rest too, so closing never jumps by a margin.
      className={cn("flow-root", !present && "pointer-events-none", className)}
      style={{ overflow: settled && present ? "visible" : "hidden" }}
      inert={!present}
      aria-hidden={!present || undefined}
      initial={reduce ? { opacity: 0 } : closed}
      animate={{
        ...openStyle,
        transition: reduce ? { duration: 0 } : { default: spring.size, opacity: fade.in },
      }}
      exit={
        reduce
          ? { opacity: 0, transition: { duration: 0 } }
          : { ...closed, transition: { default: spring.size, opacity: fade.out } }
      }
      onAnimationComplete={() => {
        if (present) setSettled(true);
      }}
    >
      {children}
    </motion.div>
  );
}
