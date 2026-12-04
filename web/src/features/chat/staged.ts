import { useSyncExternalStore } from "react";
import type { ShiftSnapshot } from "./snapshot";

// A shift staged for a thread's composer by "Send to chat" or Forward (FriendsComposerDraftStore's
// attachment drafts). It waits there, in this tab, until the person sends or removes it.

const staged = new Map<string, ShiftSnapshot>();
const listeners = new Set<() => void>();
let version = 0;
const emit = () => {
  version += 1;
  listeners.forEach((l) => l());
};

const keyOf = (viewerId: string, threadId: string) => `${viewerId}:${threadId}`;

export const stagedSnapshots = {
  set(viewerId: string, threadId: string, snapshot: ShiftSnapshot) {
    staged.set(keyOf(viewerId, threadId), snapshot);
    emit();
  },
  clear(viewerId: string, threadId: string) {
    if (staged.delete(keyOf(viewerId, threadId))) emit();
  },
  get: (viewerId: string, threadId: string) => staged.get(keyOf(viewerId, threadId)) ?? null,
  /** Ends the session: nothing staged outlives the account that staged it. */
  reset() {
    if (staged.size === 0) return;
    staged.clear();
    emit();
  },
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useStagedSnapshot(viewerId: string, threadId: string): ShiftSnapshot | null {
  useSyncExternalStore(subscribe, () => version);
  return stagedSnapshots.get(viewerId, threadId);
}
