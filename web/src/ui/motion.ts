import { useRef } from "react";
import { useReducedMotion, type Transition } from "motion/react";

/*
 * MotionTokens.swift for motion/react. app.css has the same values for CSS: the eases as Tailwind
 * `ease-*` classes and the springs as `--spring-*` transition timings.
 *
 * Durations: 100 ms for a press, 150 ms for an exit, 200 ms for a state change or a fade, 250 ms for
 * a subtle change, and the springs for anything that moves or changes size.
 */

export const ease = {
  /** Things arriving: fast out of the gate, then settling. */
  out: [0.22, 1, 0.36, 1],
  /** Things leaving: they speed up as they go. */
  in: [0.55, 0, 1, 0.45],
  /** Things moving from one place on screen to another. */
  inOut: [0.65, 0, 0.35, 1],
} as const;

export const spring = {
  /** navigationPush and pageTransition: something sliding into place. */
  page: { type: "spring", visualDuration: 0.35, bounce: 0.15 },
  /** A box growing or shrinking to fit new content. No overshoot, so its edges don't wobble. */
  size: { type: "spring", visualDuration: 0.35, bounce: 0 },
  /** emphasis: something that should catch the eye, such as a celebration's details arriving. */
  emphasis: { type: "spring", visualDuration: 0.4, bounce: 0.2 },
} as const satisfies Record<string, Transition>;

export const fade = {
  in: { duration: 0.2, ease: ease.out },
  out: { duration: 0.15, ease: ease.in },
} as const satisfies Record<string, Transition>;

/** How far content rises as it fades in, in px. */
export const RISE = 8;

const latinDigits = new Map<string, boolean>();

/** The rolling counter parses individual digits as 0–9. Other numbering systems use native text. */
export function useRollingNumbers(locale: string) {
  const reduce = useReducedMotion();
  let supported = latinDigits.get(locale);
  if (supported === undefined) {
    supported = new Intl.NumberFormat(locale).resolvedOptions().numberingSystem === "latn";
    latinDigits.set(locale, supported);
  }
  return supported && !reduce;
}

/** Whether `value` has differed from its first value at any point, for content that animates only once something changed. */
export function useChangedOnce(value: string) {
  const first = useRef(value);
  const changed = useRef(false);
  if (value !== first.current) changed.current = true;
  return changed.current;
}
