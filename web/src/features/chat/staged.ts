import { useSyncExternalStore } from "react";
import { MAX_IMAGES_PER_MESSAGE } from "./images";
import type { PendingImage } from "./outbox";
import type { ShiftSnapshot } from "./snapshot";

// What waits in a thread's composer, in this tab, until the person sends or removes it
// (FriendsComposerDraftStore's attachment drafts): a shift, or up to four pictures. Staging
// one replaces the other, as on iOS.

const snapshots = new Map<string, ShiftSnapshot>();
const pictures = new Map<string, PendingImage[]>();
const NONE: PendingImage[] = [];
const listeners = new Set<() => void>();
let version = 0;
const emit = () => {
  version += 1;
  listeners.forEach((l) => l());
};

const keyOf = (viewerId: string, threadId: string) => `${viewerId}:${threadId}`;

function releasePictures(key: string, keep: readonly PendingImage[] = NONE) {
  for (const image of pictures.get(key) ?? NONE) if (!keep.includes(image)) URL.revokeObjectURL(image.preview);
  pictures.delete(key);
}

export const stagedSnapshots = {
  set(viewerId: string, threadId: string, snapshot: ShiftSnapshot) {
    const key = keyOf(viewerId, threadId);
    releasePictures(key);
    snapshots.set(key, snapshot);
    emit();
  },
  clear(viewerId: string, threadId: string) {
    if (snapshots.delete(keyOf(viewerId, threadId))) emit();
  },
  get: (viewerId: string, threadId: string) => snapshots.get(keyOf(viewerId, threadId)) ?? null,
  /** Ends the session: nothing staged outlives the account that staged it. */
  reset() {
    if (snapshots.size === 0 && pictures.size === 0) return;
    for (const key of [...pictures.keys()]) releasePictures(key);
    snapshots.clear();
    emit();
  },
};

export const stagedImages = {
  /** Replaces the thread's pictures with the first four of `images`, and releases any it drops. */
  set(viewerId: string, threadId: string, images: readonly PendingImage[]) {
    const key = keyOf(viewerId, threadId);
    const kept = images.slice(0, MAX_IMAGES_PER_MESSAGE);
    for (const image of images.slice(MAX_IMAGES_PER_MESSAGE)) URL.revokeObjectURL(image.preview);
    releasePictures(key, kept);
    snapshots.delete(key);
    if (kept.length > 0) pictures.set(key, kept);
    emit();
  },
  get: (viewerId: string, threadId: string) => pictures.get(keyOf(viewerId, threadId)) ?? NONE,
};

/** Empties the thread's composer after a send. The outbox shows the pictures now, so they stay loaded. */
export function clearSent(viewerId: string, threadId: string) {
  const key = keyOf(viewerId, threadId);
  const hadPictures = pictures.delete(key);
  const hadShift = snapshots.delete(key);
  if (hadPictures || hadShift) emit();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useStagedSnapshot(viewerId: string, threadId: string): ShiftSnapshot | null {
  useSyncExternalStore(subscribe, () => version);
  return stagedSnapshots.get(viewerId, threadId);
}

export function useStagedImages(viewerId: string, threadId: string): PendingImage[] {
  useSyncExternalStore(subscribe, () => version);
  return stagedImages.get(viewerId, threadId);
}
