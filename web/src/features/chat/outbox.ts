import { useMemo, useSyncExternalStore } from "react";
import type { EncodedImage } from "./images";
import type { ShiftSnapshot } from "./snapshot";
import type { SendAttachment } from "./upload";

// Messages sent from this tab that the server hasn't confirmed, like FriendsMessageOutbox on
// iOS but kept in memory: it survives moving between threads, not a reload.

export type PendingImage = {
  /** Object URL of the encoded JPEG, for the bubble. */
  preview: string;
  width: number;
  height: number;
  blob: Blob;
  /** Set once uploaded, so a retry sends the same file instead of uploading it again. */
  uploaded?: SendAttachment;
  /** Set on a picture the app drew with the sender's pay, such as a month card: draws it again without. */
  withoutEarnings?: () => Promise<EncodedImage | null>;
};

export type PendingMessage = {
  client_id: string;
  /** Who composed it. Every retry sends as this user and only this user sees it. */
  user_id: string;
  thread_id: string;
  body: string | null;
  reply_to_message_id: string | null;
  images: PendingImage[];
  /** A shift staged in the composer, sent as the message's rich content. */
  snapshot?: ShiftSnapshot;
  created_at: string;
  status: "sending" | "failed";
  /** Unclassified failures so far; the third one fails the message (maxUnclassifiedAttempts). */
  attempts: number;
  /** Deleted while its send was in flight: hidden now, removed on the server once it lands. */
  discarded?: boolean;
};

let pending: PendingMessage[] = [];
const removals = new Map<string, ReturnType<typeof setTimeout>>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const outbox = {
  add(message: PendingMessage) {
    pending = [...pending, message];
    emit();
  },
  update(clientId: string, change: Partial<PendingMessage>) {
    pending = pending.map((m) => (m.client_id === clientId ? { ...m, ...change } : m));
    emit();
  },
  setUploaded(clientId: string, index: number, uploaded: SendAttachment) {
    pending = pending.map((m) =>
      m.client_id === clientId ? { ...m, images: m.images.map((img, i) => (i === index ? { ...img, uploaded } : img)) } : m,
    );
    emit();
  },
  /**
   * Redraws the message's pictures that show the sender's pay without it, and forgets their
   * uploads, so the next attempt sends what the friend may see. False when one can't be drawn.
   */
  async dropEarnings(clientId: string): Promise<boolean> {
    const images = pending.find((m) => m.client_id === clientId)?.images ?? [];
    const redrawn = await Promise.all(images.map((image) => image.withoutEarnings?.() ?? undefined));
    if (redrawn.includes(null) || !pending.some((m) => m.client_id === clientId)) return false;
    pending = pending.map((m) =>
      m.client_id !== clientId
        ? m
        : {
            ...m,
            images: m.images.map((image, i) => {
              const plain = redrawn[i];
              if (!plain) return image;
              URL.revokeObjectURL(image.preview);
              return { preview: URL.createObjectURL(plain.blob), width: plain.width, height: plain.height, blob: plain.blob };
            }),
          },
    );
    emit();
    return true;
  },
  remove(clientId: string) {
    const gone = pending.find((m) => m.client_id === clientId);
    if (!gone) return;
    // The server copy draws from its own URL; let the bubble swap before the blob goes.
    removals.set(
      clientId,
      setTimeout(() => {
        removals.delete(clientId);
        gone.images.forEach((img) => URL.revokeObjectURL(img.preview));
      }, 30_000),
    );
    pending = pending.filter((m) => m.client_id !== clientId);
    emit();
  },
  get: (clientId: string) => pending.find((m) => m.client_id === clientId),
  /** Ends the session: nothing unsent outlives the account that wrote it. */
  clear() {
    const gone = pending;
    pending = [];
    for (const m of gone) for (const img of m.images) URL.revokeObjectURL(img.preview);
    for (const timer of removals.values()) clearTimeout(timer);
    removals.clear();
    if (gone.length) emit();
  },
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const snapshot = () => pending;

/** The signed-in user's unconfirmed messages for the thread, oldest first. */
export const visiblePending = (all: readonly PendingMessage[], threadId: string, userId: string) =>
  all.filter((m) => m.thread_id === threadId && m.user_id === userId && !m.discarded);

export function usePendingMessages(threadId: string, userId: string): PendingMessage[] {
  const all = useSyncExternalStore(subscribe, snapshot);
  return useMemo(() => visiblePending(all, threadId, userId), [all, threadId, userId]);
}

/** The newest unsent message of the signed-in user in each thread, for the friend cards. */
export function useLatestPendingByThread(userId: string): Map<string, PendingMessage> {
  const all = useSyncExternalStore(subscribe, snapshot);
  return useMemo(() => {
    const latest = new Map<string, PendingMessage>();
    for (const m of all) {
      if (m.user_id !== userId || m.discarded) continue;
      const current = latest.get(m.thread_id);
      if (!current || current.created_at <= m.created_at) latest.set(m.thread_id, m);
    }
    return latest;
  }, [all, userId]);
}
