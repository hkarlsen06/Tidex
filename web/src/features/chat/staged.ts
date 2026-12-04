import { useSyncExternalStore } from "react";
import type { PendingImage } from "./outbox";
import type { ShiftSnapshot } from "./snapshot";

// A shift or a picture staged for a thread's composer by "Send to chat" or Forward
// (FriendsComposerDraftStore's attachment drafts). It waits there, in this tab, until the person
// sends or removes it.

const staged = new Map<string, ShiftSnapshot>();
const stagedPhotos = new Map<string, PendingImage[]>();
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
    if (staged.size === 0 && stagedPhotos.size === 0) return;
    staged.clear();
    stagedPhotos.clear();
    emit();
  },
};

export const stagedImages = {
  add(viewerId: string, threadId: string, image: PendingImage) {
    const key = keyOf(viewerId, threadId);
    stagedPhotos.set(key, [...(stagedPhotos.get(key) ?? []), image]);
    emit();
  },
  /** Hands the images to the composer, which owns them from then on. */
  take(viewerId: string, threadId: string): PendingImage[] {
    const key = keyOf(viewerId, threadId);
    const images = stagedPhotos.get(key) ?? [];
    if (stagedPhotos.delete(key)) emit();
    return images;
  },
  has: (viewerId: string, threadId: string) => stagedPhotos.has(keyOf(viewerId, threadId)),
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useStagedSnapshot(viewerId: string, threadId: string): ShiftSnapshot | null {
  useSyncExternalStore(subscribe, () => version);
  return stagedSnapshots.get(viewerId, threadId);
}

/** Whether images wait for this thread's composer to take them. */
export function useHasStagedImages(viewerId: string, threadId: string): boolean {
  useSyncExternalStore(subscribe, () => version);
  return stagedImages.has(viewerId, threadId);
}
