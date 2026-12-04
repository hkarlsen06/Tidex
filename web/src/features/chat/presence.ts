import { useEffect } from "react";
import { closeNotifications } from "@/features/push";

// Which thread is on screen, so notifications skip it (activeFriendThreadId on iOS).

const open = new Map<string, number>();

export const isThreadOpen = (threadId: string) => (open.get(threadId) ?? 0) > 0;

/** Marks the thread as on screen while the component is mounted, and clears its delivered notifications as iOS does. */
export function useThreadPresence(threadId: string) {
  useEffect(() => {
    void closeNotifications((url) => url.split("?")[0] === `/friends/chat/${threadId}`);
    open.set(threadId, (open.get(threadId) ?? 0) + 1);
    return () => {
      const next = (open.get(threadId) ?? 1) - 1;
      if (next <= 0) open.delete(threadId);
      else open.set(threadId, next);
    };
  }, [threadId]);
}
