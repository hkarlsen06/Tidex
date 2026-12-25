import { api } from "@convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import { useQuery } from "convex/react";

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
