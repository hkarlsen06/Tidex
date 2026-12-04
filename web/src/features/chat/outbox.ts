import { useMemo, useSyncExternalStore } from "react";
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
};

export type PendingMessage = {
  client_id: string;
  thread_id: string;
  body: string | null;
  reply_to_message_id: string | null;
  images: PendingImage[];
  created_at: string;
  status: "sending" | "failed";
  /** Unclassified failures so far; the third one fails the message (maxUnclassifiedAttempts). */
  attempts: number;
  /** Deleted while its send was in flight: hidden now, removed on the server once it lands. */
  discarded?: boolean;
};

let pending: PendingMessage[] = [];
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
  remove(clientId: string) {
    const gone = pending.find((m) => m.client_id === clientId);
    if (!gone) return;
    // The server copy draws from its own URL; let the bubble swap before the blob goes.
    setTimeout(() => gone.images.forEach((img) => URL.revokeObjectURL(img.preview)), 30_000);
    pending = pending.filter((m) => m.client_id !== clientId);
    emit();
  },
  get: (clientId: string) => pending.find((m) => m.client_id === clientId),
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const snapshot = () => pending;

/** This tab's unconfirmed messages for the thread, oldest first. */
export function usePendingMessages(threadId: string): PendingMessage[] {
  const all = useSyncExternalStore(subscribe, snapshot);
  return useMemo(() => all.filter((m) => m.thread_id === threadId && !m.discarded), [all, threadId]);
}
