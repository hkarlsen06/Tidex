import { useEffect, useSyncExternalStore } from "react";
import { themeCache } from "./storage";

export type ThemePreference = "system" | "light" | "dark";
const BACKGROUNDS = { light: "#F5F5F3", dark: "#070B12" };

let preference: ThemePreference = (themeCache.get() as ThemePreference | null) ?? "system";
const listeners = new Set<() => void>();
const systemDark = () => matchMedia("(prefers-color-scheme: dark)").matches;

export const resolveTheme = (pref: ThemePreference): "light" | "dark" =>
  pref === "system" ? (systemDark() ? "dark" : "light") : pref;

function apply() {
  const resolved = resolveTheme(preference);
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = preference === "system" ? BACKGROUNDS[meta.media.includes("dark") ? "dark" : "light"] : BACKGROUNDS[resolved];
  }
  for (const listener of listeners) listener();
}

/** Switches the theme now and remembers it for the next load. The setting itself is saved by the caller. */
export function setThemePreference(next: ThemePreference) {
  preference = next;
  themeCache.set(next === "system" ? null : next);
  apply();
}

/** Follows the user's saved setting once it is known, and the system appearance while it is "system". */
export function useThemeSync(saved: ThemePreference | undefined) {
  useEffect(() => {
    if (saved !== undefined && saved !== preference) setThemePreference(saved);
  }, [saved]);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => preference === "system" && apply();
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
}

export function useTheme(): { preference: ThemePreference; resolved: "light" | "dark" } {
  const pref = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => preference,
  );
  return { preference: pref, resolved: resolveTheme(pref) };
}
