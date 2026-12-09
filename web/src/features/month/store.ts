import { useSyncExternalStore } from "react";

/** One displayed month shared by Home, Schedule, Add and Stats, like iOS `SharedMonthContext`. */
export type SharedMonth = {
  year: number;
  /** 1-12 */
  month: number;
  /** Which way the last change moved, for the slide animation; null on first load. */
  direction: "previous" | "next" | null;
};

let preselectedDate: string | null = null;

/** The month the browser's clock is in now (iOS uses the device zone the same way). */
export function currentYearMonth(now = new Date()) {
  return { year: now.getFullYear(), month: now.getMonth() + 1 };
}

const index = (year: number, month: number) => year * 12 + (month - 1);

/** A month that starts at `start`, this month by default, and steps on its own, like a new `SharedMonthContext`. */
export function createMonthStore(start: { year: number; month: number } = currentYearMonth()) {
  const listeners = new Set<() => void>();
  let state: SharedMonth = { year: start.year, month: start.month, direction: null };

  function set(year: number, month: number) {
    const from = index(state.year, state.month);
    const to = index(year, month);
    if (from === to) return;
    state = { year, month, direction: to > from ? "next" : "previous" };
    for (const listener of listeners) listener();
  }

  return {
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    goTo(year: number, month: number) {
      if (month >= 1 && month <= 12) set(year, month);
    },
    goToPrevious() {
      set(state.month === 1 ? state.year - 1 : state.year, state.month === 1 ? 12 : state.month - 1);
    },
    goToNext() {
      set(state.month === 12 ? state.year + 1 : state.year, state.month === 12 ? 1 : state.month + 1);
    },
    goToCurrent() {
      const { year, month } = currentYearMonth();
      set(year, month);
    },
  };
}

export type MonthStore = ReturnType<typeof createMonthStore>;

export const sharedMonth = {
  ...createMonthStore(),
  /** An empty Schedule day hands its date (YYYY-MM-DD) to Add, which takes it once. */
  setPreselectedDate(date: string | null) {
    preselectedDate = date;
  },
  takePreselectedDate() {
    const date = preselectedDate;
    preselectedDate = null;
    return date;
  },
};

/** The shared month, or `store`'s for a calendar that keeps its own. */
export function useSharedMonth(store: MonthStore = sharedMonth): SharedMonth & { isCurrent: boolean } {
  const month = useSyncExternalStore(store.subscribe, store.get);
  const current = currentYearMonth();
  return { ...month, isCurrent: month.year === current.year && month.month === current.month };
}

/** First and last day of a month as YYYY-MM-DD, the format shift rows store. */
export function monthBounds(year: number, month: number) {
  const pad = (n: number) => String(n).padStart(2, "0");
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { start: `${year}-${pad(month)}-01`, end: `${year}-${pad(month)}-${pad(last)}` };
}
