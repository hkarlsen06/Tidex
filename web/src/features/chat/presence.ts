import { useEffect } from "react";

// Which thread is on screen, so notifications skip it (activeFriendThreadId on iOS).

const open = new Map<string, number>();

export const isThreadOpen = (threadId: string) => (open.get(threadId) ?? 0) > 0;

/** Marks the thread as on screen while the component is mounted. */
export function useThreadPresence(threadId: string) {
  useEffect(() => {
    open.set(threadId, (open.get(threadId) ?? 0) + 1);
    return () => {
      const next = (open.get(threadId) ?? 1) - 1;
      if (next <= 0) open.delete(threadId);
      else open.set(threadId, next);
    };
  }, [threadId]);
}
