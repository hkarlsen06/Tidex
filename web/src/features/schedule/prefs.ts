import { useCallback, useState } from "react";

/** A choice that survives reloads, like the iOS @AppStorage view preferences. */
export function useStoredChoice<T extends string>(key: string, options: readonly T[], fallback: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const stored = localStorage.getItem(key);
      return options.find((option) => option === stored) ?? fallback;
    } catch {
      return fallback;
    }
  });
  const choose = useCallback(
    (next: T) => {
      setValue(next);
      try {
        localStorage.setItem(key, next);
      } catch {}
    },
    [key],
  );
  return [value, choose] as const;
}

export const VIEW_MODES = ["calendar", "list"] as const;
export const CELL_MODES = ["hours", "money"] as const;
export type ViewMode = (typeof VIEW_MODES)[number];
export type CellMode = (typeof CELL_MODES)[number];
export const VIEW_MODE_KEY = "shiftsViewMode";
export const CELL_MODE_KEY = "shifts_calendar_view_mode";
