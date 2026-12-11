import { AnimatePresence, motion, useIsPresent } from "motion/react";
import type { ReactNode, Ref } from "react";
import { AutoHeight } from "./AutoHeight";
import { cn } from "./cn";
import { ease, fade } from "./motion";

// Leaving content drops opacity fast at the start so dense layouts don't clash during a crossfade.
const swapOut = { duration: 0.14, ease: ease.out } as const;

function SwapPane({ children, ref }: { children: ReactNode; ref?: Ref<HTMLDivElement> }) {
  const present = useIsPresent();
  return (
    <motion.div
      ref={ref}
      inert={!present}
      aria-hidden={!present || undefined}
      className={present ? undefined : "pointer-events-none"}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: fade.in }}
      exit={{ opacity: 0, transition: swapOut }}
    >
      {children}
    </motion.div>
  );
}

/**
 * Crossfades between states of one place, such as loading, empty and the loaded list, or the
 * panels of a segmented control. A new `id` fades the old content out while the new one fades in
 * over it, and the box glides between their heights. Content that only updates keeps its `id`.
 */
export function Swap({
  id,
  children,
  className,
  resize = true,
}: {
  id: string | number;
  children: ReactNode;
  className?: string;
  /** Glide the height between states. Off when the box has a fixed height, such as a full-screen state. */
  resize?: boolean;
}) {
  const swap = (
    // popLayout lifts the leaving content out of the flow, positioned against this box.
    <div className={cn("relative", !resize && className)}>
      <AnimatePresence initial={false} mode="popLayout">
        <SwapPane key={id}>{children}</SwapPane>
      </AnimatePresence>
    </div>
  );
  return resize ? <AutoHeight className={className}>{swap}</AutoHeight> : swap;
}
