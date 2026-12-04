import { useSyncExternalStore } from "react";

// CelebrationManager (ios/TidexApp/Shared/Managers/CelebrationManager.swift): highlights newly
// added shift dates for a few seconds, and holds the first-shift confetti until the shell plays it.

const HIGHLIGHT_MS = 3000;

type State = {
  newlyAddedDates: ReadonlySet<string>;
  /** When not empty, only these shifts on the dates are lit, as a link naming shifts asks. */
  highlightedShiftIds: ReadonlySet<string>;
  firstShiftPending: boolean;
};

let state: State = { newlyAddedDates: new Set(), highlightedShiftIds: new Set(), firstShiftPending: false };
let clearTimer: number | undefined;
const listeners = new Set<() => void>();

function set(next: Partial<State>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Highlights the dates (YYYY-MM-DD) of shifts just added, or only the shifts `shiftIds` names on them, for three seconds or `ms`. */
export function celebrateDates(dates: Iterable<string>, ms = HIGHLIGHT_MS, shiftIds: Iterable<string> = []) {
  const next = new Set(dates);
  if (next.size === 0) return;
  window.clearTimeout(clearTimer);
  set({ newlyAddedDates: next, highlightedShiftIds: new Set(shiftIds) });
  clearTimer = window.setTimeout(() => set({ newlyAddedDates: new Set(), highlightedShiftIds: new Set() }), ms);
}

/** Plays the confetti for a user's first shift. It waits until the shell is there to play it. */
export function celebrateFirstShift() {
  set({ firstShiftPending: true });
}

/** Whether a first-shift celebration was pending, clearing it. */
export function consumeFirstShiftCelebration(): boolean {
  const pending = state.firstShiftPending;
  if (pending) set({ firstShiftPending: false });
  return pending;
}

/** Clears highlights and pending confetti, for a sign-out or a user change. */
export function resetCelebrations() {
  window.clearTimeout(clearTimer);
  set({ newlyAddedDates: new Set(), highlightedShiftIds: new Set(), firstShiftPending: false });
}

/** The dates to highlight now; Schedule rings them. */
export function useNewlyAddedDates(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => state.newlyAddedDates);
}

/** The shifts to light on those dates, or every shift on them when empty. */
export function useHighlightedShiftIds(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => state.highlightedShiftIds);
}

export function useFirstShiftPending(): boolean {
  return useSyncExternalStore(subscribe, () => state.firstShiftPending);
}

/**
 * Whether saving now would add the user's first shift: no live shifts and no live recurring
 * shifts. Ask before the first write. Rows still loading count as not first, like iOS before
 * the first sync, so a returning user is never "new".
 */
export function isFirstShiftSave(
  shifts: readonly { deleted_at?: string | null }[] | null | undefined,
  recurring: readonly { deleted_at?: string | null }[] | null | undefined,
): boolean {
  if (!Array.isArray(shifts) || !Array.isArray(recurring)) return false;
  return !shifts.some((s) => s.deleted_at == null) && !recurring.some((r) => r.deleted_at == null);
}
