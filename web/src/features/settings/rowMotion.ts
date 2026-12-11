import { type HTMLMotionProps, useReducedMotion } from "motion/react";
import { fade, spring } from "@/ui/motion";

/**
 * Motion props for a list row that is inserted or removed: it opens from no height as it fades in,
 * and closes back as it fades out, so the rows under it slide. Put the rows in
 * `<AnimatePresence initial={false}>`, mounted once the list has loaded, so rows that arrive with
 * the page don't animate.
 */
export function useRowMotion(): Pick<HTMLMotionProps<"div">, "initial" | "animate" | "exit"> {
  const reduce = useReducedMotion();
  const instant = { duration: 0 };
  return {
    initial: { opacity: 0, height: 0, overflow: "hidden" },
    animate: {
      opacity: 1,
      height: "auto",
      transition: reduce ? instant : { default: spring.size, opacity: fade.in },
      transitionEnd: { overflow: "visible" },
    },
    exit: { opacity: 0, height: 0, overflow: "hidden", transition: reduce ? instant : { default: spring.size, opacity: fade.out } },
  };
}
