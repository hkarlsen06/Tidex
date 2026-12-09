import type { ParsedLocation } from "@tanstack/react-router";
import { WIDE } from "@/ui/useMediaQuery";

export type NavDirection = "push" | "pop";

/** The screen a path shows. Admin's sections are tabs on one screen, as on iOS. */
const screen = (pathname: string) => (pathname.replace(/\/+$/, "") || "/").replace(/^\/settings\/admin\/.*/, "/settings/admin");

/** Screens iOS pushes onto a tab's stack: Add, a friend, a chat, the chat list, and every settings page. */
const isPushed = (pathname: string) => pathname === "/add" || /^\/(friends|settings)\//.test(pathname);

/**
 * How a phone navigation from `from` to `to` slides, as a NavigationStack would on iOS, or null
 * when it shouldn't: moves between tab roots and changes to the search string only.
 * `step` is the history index change: below 0 for Back, 0 for a replace.
 */
export function navDirection(from: string, to: string, step: number): NavDirection | null {
  from = screen(from);
  to = screen(to);
  if (from === to || step === 0) return null;
  if (step < 0) return isPushed(from) ? "pop" : null;
  if (isPushed(to)) return from.startsWith(`${to}/`) ? "pop" : "push";
  // Out to a tab root, as Add's Save does. The tab bar's links turn transitions off.
  return isPushed(from) ? "pop" : null;
}

const historyIndex = (location: ParsedLocation) => location.state.__TSR_index ?? 0;

// Safari animates its own swipe back, so a pop it already drew must not slide again.
let browserAnimatedIndex: number | null = null;

/**
 * The router's view transition on phones, typed `push` or `pop` for app.css. Browsers that can't
 * type a view transition get none, because the router would otherwise cross-fade every navigation.
 */
export function navTransition() {
  if (!CSS.supports("selector(:active-view-transition-type(a))")) return undefined;
  // Not in TypeScript's DOM types yet.
  addEventListener("popstate", (event: PopStateEvent & { hasUAVisualTransition?: boolean }) => {
    browserAnimatedIndex = event.hasUAVisualTransition ? (history.state?.__TSR_index ?? null) : null;
  });
  return {
    types: ({ fromLocation, toLocation, pathChanged }: { fromLocation?: ParsedLocation; toLocation: ParsedLocation; pathChanged: boolean }) => {
      const browserAnimated = browserAnimatedIndex !== null && browserAnimatedIndex === historyIndex(toLocation);
      browserAnimatedIndex = null;
      if (!fromLocation || !pathChanged || browserAnimated) return false;
      if (matchMedia(WIDE).matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
      const direction = navDirection(fromLocation.pathname, toLocation.pathname, historyIndex(toLocation) - historyIndex(fromLocation));
      return direction ? [direction] : false;
    },
  };
}
