import { useSyncExternalStore } from "react";

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    () => matchMedia(query).matches,
    () => false,
  );
}

/** True at 768 px and up, where the app shows the sidebar and centered dialogs. */
export const WIDE = "(min-width: 48rem)";
export const useIsWide = () => useMediaQuery(WIDE);
