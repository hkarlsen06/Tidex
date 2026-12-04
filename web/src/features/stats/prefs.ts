import { useSyncExternalStore } from "react";

export type StatsPeriod = "month" | "year";

// What the Stats tab keeps while the user is on other tabs, like the iOS tab view that owns
// the period and the view model that owns the job filter.
type Prefs = { period: StatsPeriod; jobId: string | null };

const listeners = new Set<() => void>();
let state: Prefs = { period: "month", jobId: null };

function set(next: Partial<Prefs>) {
  const merged = { ...state, ...next };
  if (merged.period === state.period && merged.jobId === state.jobId) return;
  state = merged;
  for (const listener of listeners) listener();
}

export const statsPrefs = {
  get: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  setPeriod: (period: StatsPeriod) => set({ period }),
  setJob: (jobId: string | null) => set({ jobId }),
};

export const useStatsPrefs = () => useSyncExternalStore(statsPrefs.subscribe, statsPrefs.get);
