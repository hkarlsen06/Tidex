/**
 * Button.tsx's press for the round icon buttons chat and friends draw themselves: a press sinks
 * the button in 100 ms and a release springs it back.
 */
export const PRESS =
  "transition-[scale,opacity,background-color,color] duration-200 ease-spring enabled:active:scale-[0.97] enabled:active:opacity-90 enabled:active:duration-100 enabled:active:ease-out motion-reduce:enabled:active:scale-100";

/** The same press for a link drawn as an icon button, which has no :enabled state. */
export const PRESS_LINK =
  "transition-[scale,opacity,background-color,color] duration-200 ease-spring active:scale-[0.97] active:opacity-90 active:duration-100 active:ease-out motion-reduce:active:scale-100";
