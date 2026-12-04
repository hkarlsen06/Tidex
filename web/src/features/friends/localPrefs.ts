import { useCallback, useSyncExternalStore } from "react";

// Friend list choices iOS keeps on the device only (FriendsVisibilityStore and
// LocalThreadFeedPlacement), stored per signed-in user.

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => e.key?.startsWith("friends.") && listener();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
};

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
  emit();
}

const parsed = new WeakMap<(raw: string | null) => unknown, Map<string | null, unknown>>();

/** The parsed value under `key`, the same object until the stored string changes. */
function useStored<T>(key: string, parse: (raw: string | null) => T): T {
  const raw = useSyncExternalStore(subscribe, () => read(key));
  let cache = parsed.get(parse);
  if (!cache) parsed.set(parse, (cache = new Map()));
  if (!cache.has(raw)) {
    if (cache.size > 20) cache.clear();
    cache.set(raw, parse(raw));
  }
  return cache.get(raw) as T;
}

const hiddenKey = (viewerId: string) => `friends.hiddenOutgoingFriendIds.${viewerId}`;

function parseIds(raw: string | null): string[] {
  try {
    const value = JSON.parse(raw ?? "[]");
    return Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
  } catch {
    return [];
  }
}

/** Friends who only see the viewer's shifts and were hidden from the list on this device. */
export function useHiddenOutgoing(viewerId: string) {
  const ids = useStored(hiddenKey(viewerId), parseIds);
  const setHidden = useCallback(
    (friendId: string, hidden: boolean) => {
      const next = new Set(parseIds(read(hiddenKey(viewerId))));
      if (hidden) next.add(friendId);
      else next.delete(friendId);
      write(hiddenKey(viewerId), [...next].sort());
    },
    [viewerId],
  );
  return { hiddenIds: ids, setHidden };
}

/**
 * "Move to bottom" placements, with the direct thread's last message at the time. A placement
 * lapses once the thread has a newer message (fetchActiveBottomedFriendIds on iOS).
 */
export type Placement = { baselineLastMessageAt: string | null };
type Placements = Record<string, Placement>;
const placementKey = (viewerId: string) => `friends.feedPlacement.${viewerId}`;

function parsePlacements(raw: string | null): Placements {
  try {
    const value = JSON.parse(raw ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Placements) : {};
  } catch {
    return {};
  }
}

export function usePlacements(viewerId: string) {
  const placements = useStored(placementKey(viewerId), parsePlacements);
  const moveToBottom = useCallback(
    (friendId: string, lastMessageAt: string | null) => {
      write(placementKey(viewerId), { ...parsePlacements(read(placementKey(viewerId))), [friendId]: { baselineLastMessageAt: lastMessageAt } });
    },
    [viewerId],
  );
  const restore = useCallback(
    (friendId: string) => {
      const { [friendId]: _, ...rest } = parsePlacements(read(placementKey(viewerId)));
      write(placementKey(viewerId), rest);
    },
    [viewerId],
  );
  return { placements, moveToBottom, restore };
}

/** Whether a placement still holds: no message newer than the one it was made at. */
export function isBottomed(placement: Placement | undefined, lastMessageAt: string | null): boolean {
  if (!placement) return false;
  if (!lastMessageAt) return true;
  return placement.baselineLastMessageAt !== null && lastMessageAt <= placement.baselineLastMessageAt;
}
