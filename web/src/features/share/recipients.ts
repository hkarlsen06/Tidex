import { localDate } from "@/features/shifts/dates";
import { addDays } from "@payroll";
import { useMemo, useState } from "react";
import { useInbox } from "@/features/chat";
import { useFriendsBootstrap } from "@/features/friends/data";
import { displayName, type Friend } from "@/features/friends/model";
import { selectPreview, shiftsInRange, statusAt } from "@/features/friends/schedule";

const statusRank = { active: 0, upcoming: 1, past: 2 } as const;

/**
 * ShareExtensionMessagingClient.fetchRecipients: friends with a share either way, in
 * ShareRecipientFeedOrdering. Friends with a chat come first, the newest first and unread first on a
 * tie. Then by shift: at work now, the next to start, the latest past shift, none. Then by name.
 */
export function useShareRecipients(): Friend[] | undefined {
  const bootstrap = useFriendsBootstrap();
  const inbox = useInbox();
  // Shift statuses as of opening the screen, as the extension takes them when it loads.
  const [now] = useState(Date.now);
  return useMemo(() => {
    if (!bootstrap || !inbox) return undefined;
    const threads = new Map<string, { at: string; unread: boolean }>();
    for (const thread of inbox.threads) {
      if (thread.kind === "direct" && thread.counterpart_user_id) threads.set(thread.counterpart_user_id, { at: thread.last_message_at, unread: thread.unread_count > 0 });
    }
    const today = localDate(now);
    const previews = new Map(
      bootstrap.previewPayloads.map((p) => [p.sharer_id, selectPreview(shiftsInRange(p, addDays(today, -30), addDays(today, 30)), p.owner_time_zone, now)]),
    );
    const collator = new Intl.Collator(undefined, { sensitivity: "base" });
    return bootstrap.friends
      .filter((f) => f.sharesWithMe || f.iShareWith)
      .sort((a, b) => {
        const aThread = threads.get(a.id);
        const bThread = threads.get(b.id);
        if (aThread && bThread) {
          if (aThread.at !== bThread.at) return aThread.at > bThread.at ? -1 : 1;
          if (aThread.unread !== bThread.unread) return aThread.unread ? -1 : 1;
        } else if (aThread || bThread) {
          return aThread ? -1 : 1;
        }
        const aPreview = previews.get(a.id) ?? null;
        const bPreview = previews.get(b.id) ?? null;
        const aStatus = aPreview ? statusAt(aPreview.interval, now) : null;
        const bStatus = bPreview ? statusAt(bPreview.interval, now) : null;
        const aRank = aStatus ? statusRank[aStatus] : 3;
        const bRank = bStatus ? statusRank[bStatus] : 3;
        if (aRank !== bRank) return aRank - bRank;
        const sooner = aPreview && bPreview ? aPreview.interval.start - bPreview.interval.start : 0;
        if (sooner !== 0 && aStatus === "upcoming") return sooner;
        if (sooner !== 0 && aStatus === "past") return -sooner;
        return collator.compare(displayName(a), displayName(b));
      });
  }, [bootstrap, inbox, now]);
}
