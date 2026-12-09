import type { AnyRouter } from "@tanstack/react-router";

/** Whether this tab showed a signed-in screen at each history index, as far as this page load has seen. */
const signedIn = new Map<number, boolean>();

export function trackAppHistory(router: AnyRouter) {
  router.subscribe("onResolved", ({ toLocation }) => {
    signedIn.set(toLocation.state.__TSR_index ?? 0, router.state.matches.some((match) => match.routeId.startsWith("/_app")));
  });
}

/**
 * True when the entry before `index` is a signed-in screen. Sign-up and onboarding replace their
 * way into the app, so the entry before a first screen can be Welcome or Sign up.
 */
export const backStaysInApp = (index: number) => signedIn.get(index - 1) === true;
