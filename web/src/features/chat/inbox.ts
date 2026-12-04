import { api } from "@convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import { useMutation, useQuery } from "convex/react";
import { useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";
import { useOptionalViewer } from "@/data/viewer";

export type Inbox = FunctionReturnType<typeof api.threads.inbox>;
export type ThreadSummary = Inbox["threads"][number];

/** threads:inbox as the iOS friend list subscribes to it: the newest 100 threads, live. */
export function useInbox(): Inbox | undefined {
  return useQuery(api.threads.inbox, useOptionalViewer() ? { limit: 100 } : "skip");
}

/** The Friends tab badge: unread messages across direct threads, as the server counts them. */
export function useUnreadThreadCount(): number {
  return useInbox()?.unread_direct_message_count ?? 0;
}

/**
 * Opens (creating if needed) the direct thread with another user through
 * threads:getOrCreateDirect, then shows it. Resolves to the thread id; rejects with the
 * server error (`direct_thread_not_allowed` for a blocked pair or one with no share).
 */
export function useOpenDirectThread() {
  const getOrCreate = useMutation(api.threads.getOrCreateDirect);
  const navigate = useNavigate();
  return useCallback(
    async (otherUserId: string, options: { replace?: boolean } = {}) => {
      const thread = await getOrCreate({ other_user_id: otherUserId });
      if (!thread) throw new Error("direct_thread_not_allowed");
      await navigate({ to: "/friends/chat/$threadId", params: { threadId: thread.thread_id }, replace: options.replace });
      return thread.thread_id;
    },
    [getOrCreate, navigate],
  );
}
