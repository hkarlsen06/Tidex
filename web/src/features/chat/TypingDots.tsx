import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/ui/cn";
import { ease } from "@/ui/motion";

/**
 * The three dots of someone typing, pulsing one after another (FriendsChatTypingRow), in the
 * thread, on a friend's card and in the inbox. With reduced motion they hold still.
 */
export function TypingDots({ className, dotClassName }: { className?: string; dotClassName?: string }) {
  // MotionConfig stops the scale only; the looping fade would keep going without this.
  const still = useReducedMotion();
  return (
    <span className={cn("inline-flex items-center", className)} aria-hidden>
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className={cn("rounded-full bg-text-3", dotClassName)}
          initial={still ? false : { scale: 0.5, opacity: 0.4 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={still ? { duration: 0 } : { duration: 0.5, delay: i * 0.15, repeat: Infinity, repeatType: "reverse", ease: ease.inOut }}
        />
      ))}
    </span>
  );
}
