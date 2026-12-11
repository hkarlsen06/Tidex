import { useSyncExternalStore } from "react";
import {
  type CelebrationData,
  type CelebrationResult,
  type CelebrationState,
  paydayCelebration,
  paydayCelebrationEligible,
  paydayStateKey,
} from "./evaluator";

// ShiftCompletionCelebrationManager's presentation: idle, showing, or dismissing while the sheet
// slides out. Nothing new starts until the sheet has fully closed.

type PendingSave = { key: string; state: CelebrationState };
type Presentation =
  | { phase: "idle" }
  | { phase: "showing" | "dismissing"; data: CelebrationData; pendingSave: PendingSave | null };

let presentation: Presentation = { phase: "idle" };
const listeners = new Set<() => void>();
/** Runs after a sheet has closed, so a check skipped while it was up runs again. */
let afterDismiss: (() => void) | null = null;

function set(next: Presentation) {
  presentation = next;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const isCelebrationBusy = () => presentation.phase !== "idle";

export function useCelebrationPresentation(): Presentation {
  return useSyncExternalStore(subscribe, () => presentation);
}

/** True while no celebration sheet is up or closing. */
export function useCelebrationIdle(): boolean {
  return useSyncExternalStore(subscribe, () => presentation.phase === "idle");
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

export const readCelebrationState = read;

/** Applies an evaluation: a baseline is saved at once; a sheet saves its baseline as it starts to close. */
export function applyCelebrationResult(result: CelebrationResult, key: string) {
  if (isCelebrationBusy()) return;
  if (result.kind === "store") {
    write(key, JSON.stringify(result.state));
    return;
  }
  set({ phase: "showing", data: result.data, pendingSave: { key, state: result.state } });
}

/**
 * Home calls this while a payout can be marked received. It shows once per payout date, and the
 * date is recorded before the sheet shows.
 */
export function celebratePaydayIfNeeded(input: {
  userId: string;
  payoutDate: string;
  today: string;
  amount: number;
  currency: string;
}) {
  const key = paydayStateKey(input.userId);
  const eligible = paydayCelebrationEligible({
    userId: input.userId,
    amount: input.amount,
    payoutDate: input.payoutDate,
    today: input.today,
    lastCelebrated: read(key),
    busy: isCelebrationBusy(),
  });
  if (!eligible) return;
  write(key, input.payoutDate);
  set({ phase: "showing", data: paydayCelebration(input.amount, input.currency), pendingSave: null });
}

/**
 * The sheet started closing (Continue, Escape, a tap outside or a swipe). Its baseline is saved
 * now, so a reload while it slides out doesn't show it again.
 */
export function beginDismissCelebration() {
  if (presentation.phase !== "showing") return;
  if (presentation.pendingSave) write(presentation.pendingSave.key, JSON.stringify(presentation.pendingSave.state));
  set({ ...presentation, phase: "dismissing", pendingSave: null });
}

/** The sheet has closed: look again. */
export function finishDismissCelebration() {
  if (presentation.phase === "idle") return;
  set({ phase: "idle" });
  afterDismiss?.();
}

export function onCelebrationDismissed(callback: (() => void) | null) {
  afterDismiss = callback;
}

/** A sign-out or user change drops a showing sheet without saving it. */
export function resetCelebrationPresentation() {
  set({ phase: "idle" });
}
