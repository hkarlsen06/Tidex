import { animate, useReducedMotion } from "motion/react";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";

/** The width of an element, kept current. Zero until it is measured. */
export function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => setWidth(element.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

const EMPHASIS = [0.2, 0.9, 0.3, 1] as const;

/**
 * Numbers that glide to a new target together, point by point, like the animatable vectors of
 * the iOS Stats lines. The first value is shown as it is, and reduced motion jumps.
 */
export function useTweened(target: readonly number[], duration = 0.5): number[] {
  const reduce = useReducedMotion();
  const [value, setValue] = useState<number[]>(() => [...target]);
  const shown = useRef<number[]>([...target]);
  const key = target.join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for the target's contents.
  useEffect(() => {
    const to = [...target];
    if (reduce) {
      shown.current = to;
      setValue(to);
      return;
    }
    const from = shown.current;
    const controls = animate(0, 1, {
      duration,
      ease: EMPHASIS,
      onUpdate: (progress) => {
        const next = to.map((v, i) => (from[i] ?? v) + (v - (from[i] ?? v)) * progress);
        shown.current = next;
        setValue(next);
      },
    });
    return () => controls.stop();
  }, [key, reduce, duration]);
  return value;
}

/** 0 to 1 once, when the chart first appears, for the left-to-right reveal of new lines. */
export function useReveal(duration = 0.7): number {
  const reduce = useReducedMotion();
  const [progress, setProgress] = useState(reduce ? 1 : 0);
  useEffect(() => {
    if (reduce) {
      setProgress(1);
      return;
    }
    const controls = animate(0, 1, { duration, ease: EMPHASIS, onUpdate: setProgress });
    return () => controls.stop();
  }, [reduce, duration]);
  return progress;
}
