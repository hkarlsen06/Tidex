/** Smooth scrolling unless the user asked for reduced motion; a script's `behavior` ignores the CSS opt-out. */
export const scrollBehavior = (): ScrollBehavior => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
