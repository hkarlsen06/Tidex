import { api } from "@convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import { useConvex, useQuery_experimental } from "convex/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export type ThreadSnapshot = FunctionReturnType<typeof api.messages.thread>;
export type Message = ThreadSnapshot["messages"][number];
export type Attachment = Message["attachments"][number];
export type Reaction = Message["reactions"][number];

const HEAD_LIMIT = 50;
const PAGE_LIMIT = 50;
const CHANGES_LIMIT = 200;
/** A failed page isn't asked for again this soon: the failure itself re-renders and scrolls the list. */
const OLDER_RETRY_MS = 2000;

/** Oldest first, by created_at then id, the order the server pages in. */
export const byTime = (a: Message, b: Message) =>
  a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

export function absorb(into: Map<string, Message>, messages: readonly Message[]) {
  for (const m of messages) {
    const known = into.get(m.id);
    if (!known || m.revision >= known.revision) into.set(m.id, m);
  }
}

/**
 * Every message seen, oldest first, from the oldest message in the head and older pages on.
 * The changes feed also carries reactions and edits to messages no page has loaded. Showing
 * one would leave a gap above the loaded history and make "load older" start before it, so
 * it waits until its page loads.
 */
export function mergeMessages(pages: readonly Message[], updates: readonly Message[]): Message[] {
  const map = new Map<string, Message>();
  absorb(map, pages);
  const oldest = [...map.values()].reduce<Message | undefined>((min, m) => (min && byTime(min, m) <= 0 ? min : m), undefined);
  absorb(map, updates);
  const merged = [...map.values()].sort(byTime);
  return oldest ? merged.filter((m) => byTime(m, oldest) >= 0) : merged;
}

export type SeenHead = { threadId: string; messages: Map<string, Message> };

/** The head messages seen so far in this thread, plus the snapshot's; a new thread starts empty. */
export function retainHead(seen: SeenHead, threadId: string, snapshot: readonly Message[]): SeenHead {
  const next = seen.threadId === threadId ? seen : { threadId, messages: new Map<string, Message>() };
  absorb(next.messages, snapshot);
  return next;
}

/**
 * The open thread, live. Like FriendsMessagingRealtimeCoordinator: the newest page comes from
 * messages:thread, older pages from messages:list, and messages:changes after the first
 * snapshot's revision carries edits, deletes and reactions on every message already shown.
 * Each message keeps its highest revision, so the sources can arrive in any order.
 */
export function useThreadMessages(threadId: string) {
  const convex = useConvex();
  const head = useQuery_experimental({ query: api.messages.thread, args: { thread_id: threadId, message_limit: HEAD_LIMIT } });
  const snapshot = head.status === "success" ? head.data : undefined;

  // The last good snapshot, so a thread that turns read-only (a block) keeps its messages.
  const lastSnapshot = useRef<ThreadSnapshot | undefined>(undefined);
  if (snapshot) lastSnapshot.current = snapshot;

  const [base, setBase] = useState<{ revision: number; messages: Message[] } | null>(null);
  useEffect(() => {
    if (snapshot && base === null) setBase({ revision: snapshot.latest_revision, messages: [] });
  }, [snapshot, base]);

  // Not thrown like useQuery would: a thread that turns read-only must keep rendering.
  const changesResult = useQuery_experimental({
    query: api.messages.changes,
    args: base === null || head.status === "error" ? "skip" : { thread_id: threadId, after: base.revision, limit: CHANGES_LIMIT },
  });
  const changes = changesResult.status === "success" ? changesResult.data : undefined;
  // A full page means more changes wait: keep these and ask again after its cursor.
  useEffect(() => {
    if (changes && !changes.done) {
      setBase((prev) => (prev ? { revision: changes.cursor, messages: [...prev.messages, ...changes.messages] } : prev));
    }
  }, [changes]);

  // The head page is a window: the 51st message pushes the oldest out of every later snapshot,
  // and nothing else lists it (older pages start before it, changes only carry new revisions).
  // Keep what the head has shown until the thread closes.
  const seenHead = useRef<SeenHead>({ threadId, messages: new Map() });
  seenHead.current = retainHead(seenHead.current, threadId, snapshot?.messages ?? []);

  const [older, setOlder] = useState<{ messages: Message[]; hasMore: boolean | null }>({ messages: [], hasMore: null });
  const [loadingOlder, setLoadingOlder] = useState(false);

  const merged = useMemo(
    () => mergeMessages([...older.messages, ...seenHead.current.messages.values()], [...(base?.messages ?? []), ...(changes?.messages ?? [])]),
    [older.messages, base, changes, snapshot],
  );

  const hasMore = older.hasMore ?? (snapshot ?? lastSnapshot.current)?.has_more ?? false;

  const mergedRef = useRef(merged);
  mergedRef.current = merged;
  const busy = useRef(false);
  const failedAt = useRef(0);
  const hasMoreRef = useRef(hasMore);
  hasMoreRef.current = hasMore;
  /** Loads the page before the oldest message shown; resolves to whether it loaded and more remain. */
  const loadOlder = useCallback(async (): Promise<boolean> => {
    if (busy.current || !hasMoreRef.current) return hasMoreRef.current;
    if (Date.now() - failedAt.current < OLDER_RETRY_MS) return false;
    const oldest = mergedRef.current[0];
    if (!oldest) return false;
    busy.current = true;
    setLoadingOlder(true);
    try {
      const page = await convex.query(api.messages.list, {
        thread_id: threadId,
        limit: PAGE_LIMIT,
        before_created_at: oldest.created_at,
        before_message_id: oldest.id,
      });
      hasMoreRef.current = page.has_more;
      setOlder((prev) => ({ messages: [...page.messages, ...prev.messages], hasMore: page.has_more }));
      return page.has_more;
    } catch {
      failedAt.current = Date.now();
      return false;
    } finally {
      busy.current = false;
      setLoadingOlder(false);
    }
  }, [convex, threadId]);

  return {
    status: head.status,
    error: head.status === "error" ? head.error : null,
    snapshot: snapshot ?? lastSnapshot.current,
    /** Every message seen, deleted ones included, oldest first. */
    messages: merged,
    hasMore,
    loadingOlder,
    loadOlder,
  };
}
