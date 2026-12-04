import { api } from "@convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useOptionalViewer } from "@/data/viewer";

// Typing, with the timings of FriendsThreadViewModel and FriendsMessagingRealtimeCoordinator.
// The server keeps a row per typer; queries don't rerun with time, so clients expire rows.

const REFRESH_MS = 2500;
const IDLE_STOP_MS = 4000;
const REMOTE_TIMEOUT_MS = 5000;
const REMOTE_STOP_GRACE_MS = 2000;
/** A row this old on first sight is a leftover from a client that went away. */
const MAX_FIRST_SIGHT_AGE_MS = 10_000;
const PUSH_DELAY_MS = 700;
const PUSH_COOLDOWN_MS = 120_000;

/** Every typing row in the viewer's threads, from threads:typing. */
export function useTypingRows() {
  return useQuery(api.threads.typing, useOptionalViewer() ? {} : "skip");
}

/**
 * Typing rows as they change: calls `onChange(threadId, userId, typing)` when a row appears or
 * refreshes (true) and when it goes away (false), skipping stale rows on first sight.
 */
export function useTypingChanges(onChange: (threadId: string, userId: string, typing: boolean) => void) {
  const rows = useTypingRows();
  const seen = useRef(new Map<string, number>());
  const callback = useRef(onChange);
  callback.current = onChange;
  useEffect(() => {
    if (!rows) return;
    const now = Date.now();
    const current = new Map<string, number>();
    for (const row of rows) {
      const key = `${row.thread_id}|${row.user_id}`;
      if (!seen.current.has(key) && now - row.sent_at_ms > MAX_FIRST_SIGHT_AGE_MS) continue;
      current.set(key, row.sent_at_ms);
    }
    for (const [key, sentAt] of current) {
      if (seen.current.get(key) !== sentAt) {
        const [threadId, userId] = key.split("|");
        callback.current(threadId, userId, true);
      }
    }
    for (const key of seen.current.keys()) {
      if (!current.has(key)) {
        const [threadId, userId] = key.split("|");
        callback.current(threadId, userId, false);
      }
    }
    seen.current = current;
  }, [rows]);
}

/**
 * Whether the other person is typing in the thread: true for 5 s after each refresh, still
 * true for 2 s after their row goes away, and false as soon as a new message from them lands.
 */
export function useCounterpartTyping(
  threadId: string,
  counterpartId: string | null | undefined,
  latestIncomingMessageId: string | null,
): boolean {
  const [typing, setTyping] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const lastIncoming = useRef(latestIncomingMessageId);
  useEffect(() => {
    if (latestIncomingMessageId === lastIncoming.current) return;
    lastIncoming.current = latestIncomingMessageId;
    if (latestIncomingMessageId === null) return;
    clearTimeout(timer.current);
    setTyping(false);
  }, [latestIncomingMessageId]);
  useTypingChanges((thread, user, isTyping) => {
    if (thread !== threadId || !counterpartId || user !== counterpartId) return;
    clearTimeout(timer.current);
    if (isTyping) {
      setTyping(true);
      timer.current = setTimeout(() => setTyping(false), REMOTE_TIMEOUT_MS);
    } else {
      timer.current = setTimeout(() => setTyping(false), REMOTE_STOP_GRACE_MS);
    }
  });
  useEffect(() => () => clearTimeout(timer.current), []);
  return typing;
}

/**
 * Sends the viewer's typing state: setTyping(true) at most every 2.5 s while the draft has
 * text, setTyping(false) after 4 s without a keystroke, and a typing push after 700 ms at
 * most every 2 minutes (the server decides whether it goes out).
 */
export function useTypingSender(threadId: string) {
  const setTyping = useMutation(api.threads.setTyping);
  const queuePush = useMutation(api.threads.queueTypingNotification);
  const state = useRef({ sentAt: 0, active: false, idle: undefined as ReturnType<typeof setTimeout> | undefined });
  const push = useRef({ timer: undefined as ReturnType<typeof setTimeout> | undefined, queuedAt: 0 });
  const draftRef = useRef("");

  const stop = useCallback(() => {
    clearTimeout(state.current.idle);
    clearTimeout(push.current.timer);
    push.current.timer = undefined;
    if (!state.current.active) return;
    state.current.active = false;
    state.current.sentAt = 0;
    void setTyping({ thread_id: threadId, typing: false }).catch(() => {});
  }, [setTyping, threadId]);

  const draftChanged = useCallback(
    (draft: string) => {
      draftRef.current = draft;
      if (!draft.trim()) {
        stop();
        return;
      }
      const now = Date.now();
      if (!state.current.active || now - state.current.sentAt >= REFRESH_MS) {
        state.current.active = true;
        state.current.sentAt = now;
        setTyping({ thread_id: threadId, typing: true }).catch(() => {
          state.current.active = false;
          state.current.sentAt = 0;
        });
      }
      if (now - push.current.queuedAt >= PUSH_COOLDOWN_MS && push.current.timer === undefined) {
        push.current.timer = setTimeout(() => {
          push.current.timer = undefined;
          if (!draftRef.current.trim() || Date.now() - push.current.queuedAt < PUSH_COOLDOWN_MS) return;
          queuePush({ thread_id: threadId })
            .then((queued) => {
              if (queued) push.current.queuedAt = Date.now();
            })
            .catch(() => {});
        }, PUSH_DELAY_MS);
      }
      clearTimeout(state.current.idle);
      state.current.idle = setTimeout(stop, IDLE_STOP_MS);
    },
    [queuePush, setTyping, stop, threadId],
  );

  /** After a send, like resetTypingNotificationCooldown. */
  const sent = useCallback(() => {
    push.current.queuedAt = 0;
    stop();
  }, [stop]);

  useEffect(() => stop, [stop]);
  return { draftChanged, stop, sent };
}

/** Threads where someone is typing now, with the same expiry as useCounterpartTyping. */
export function useTypingThreadIds(): Set<string> {
  const [typing, setTyping] = useState<Set<string>>(() => new Set());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useTypingChanges((threadId, _userId, isTyping) => {
    clearTimeout(timers.current.get(threadId));
    const off = () => setTyping((prev) => (prev.has(threadId) ? new Set([...prev].filter((id) => id !== threadId)) : prev));
    if (isTyping) {
      setTyping((prev) => (prev.has(threadId) ? prev : new Set(prev).add(threadId)));
      timers.current.set(threadId, setTimeout(off, REMOTE_TIMEOUT_MS));
    } else {
      timers.current.set(threadId, setTimeout(off, REMOTE_STOP_GRACE_MS));
    }
  });
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  return typing;
}
