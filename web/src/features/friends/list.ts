import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { useMemo } from "react";
import { useViewer } from "@/data/viewer";
import { isBottomed, usePlacements, useHiddenOutgoing } from "./localPrefs";
import { type Bootstrap, displayName, type Friend, type Sharer } from "./model";
import { addDays, type FriendShift, type Interval, isoDate, selectPreview, shiftsInRange, statusAt } from "./schedule";

/** How shifts flow, as the card shows it (FriendCard.Connection). */
export type CardConnection = "mutual" | "theyShareOnly" | "userSharesOnly";

export type FriendEntry = {
  friend: Friend;
  sharer: Sharer | null;
  connection: CardConnection;
  hidden: boolean;
  ownerTimeZone: string | null;
  preview: { shift: FriendShift; interval: Interval } | null;
  /** They share something to look at: false for chat-only friends and empty schedules. */
  calendarAvailable: boolean;
  lastMessageAt: string | null;
  unread: number;
  bottomed: boolean;
};

/** The direct thread with each friend, for message order and unread counts. */
export function useDirectThreads() {
  const inbox = useQuery(api.threads.inbox, { limit: 100 });
  return useMemo(() => {
    const byFriend = new Map<string, { threadId: string; lastMessageAt: string | null; unread: number }>();
    for (const thread of inbox?.threads ?? []) {
      if (thread.kind !== "direct" || !thread.counterpart_user_id) continue;
      byFriend.set(thread.counterpart_user_id, {
        threadId: thread.thread_id,
        lastMessageAt: thread.last_message_id ? (thread.last_message_at ?? null) : null,
        unread: thread.unread_count,
      });
    }
    return byFriend;
  }, [inbox]);
}

/** Every friend the list can show, hidden ones flagged, from friendsBootstrap (FriendsViewModel). */
export function useFriendEntries(bootstrap: Bootstrap | undefined, now: number): FriendEntry[] | undefined {
  const viewer = useViewer();
  const { hiddenIds } = useHiddenOutgoing(viewer.id);
  const { placements } = usePlacements(viewer.id);
  const threads = useDirectThreads();
  const day = isoDate(now - new Date(now).getTimezoneOffset() * 60_000);
  // Previews only move between statuses as time passes; recompute them each minute.
  const minute = Math.floor(now / 60_000);

  return useMemo(() => {
    if (!bootstrap) return undefined;
    const sharers = new Map(bootstrap.sharers.map((s) => [s.id, s]));
    const payloads = new Map(bootstrap.previewPayloads.map((p) => [p.sharer_id, p]));
    return bootstrap.friends.map((friend): FriendEntry => {
      const sharer = sharers.get(friend.id) ?? null;
      const payload = payloads.get(friend.id);
      const connection: CardConnection = !friend.sharesWithMe ? "userSharesOnly" : friend.iShareWith ? "mutual" : "theyShareOnly";
      const preview = payload ? selectPreview(shiftsInRange(payload, addDays(day, -30), addDays(day, 30)), payload.owner_time_zone, minute * 60_000) : null;
      const thread = threads.get(friend.id);
      return {
        friend,
        sharer,
        connection,
        hidden: friend.sharesWithMe ? friend.sharesWithMe.hidden : hiddenIds.includes(friend.id),
        ownerTimeZone: payload?.owner_time_zone ?? null,
        preview,
        calendarAvailable:
          connection !== "userSharesOnly" &&
          (!!sharer?.hasSharedCalendarContent || (!!payload && (payload.shifts.length > 0 || payload.recurring_shifts.length > 0))),
        lastMessageAt: thread?.lastMessageAt ?? null,
        unread: thread?.unread ?? 0,
        bottomed: isBottomed(placements[friend.id], thread?.lastMessageAt ?? null),
      };
    });
  }, [bootstrap, hiddenIds, placements, threads, day, minute]);
}

const statusRank = { active: 0, upcoming: 1, past: 2 } as const;

/**
 * FriendsListOrdering.sortedSharers: moved-to-bottom friends last, then friends with messages
 * (newest first, unread before read), then by shift (active, next soonest, latest past), then name.
 */
export function sortEntries(entries: FriendEntry[], now: number): FriendEntry[] {
  const collator = new Intl.Collator(undefined, { sensitivity: "base" });
  const name = (a: FriendEntry, b: FriendEntry) => collator.compare(displayName(a.friend), displayName(b.friend));
  const hasPreviews = entries.some((e) => e.preview);
  return [...entries].sort((a, b) => {
    if (a.bottomed !== b.bottomed) return a.bottomed ? 1 : -1;
    const aMessages = a.unread > 0 || a.lastMessageAt !== null;
    const bMessages = b.unread > 0 || b.lastMessageAt !== null;
    if (aMessages !== bMessages) return aMessages ? -1 : 1;
    if (aMessages) {
      if (a.lastMessageAt !== b.lastMessageAt) {
        if (!a.lastMessageAt) return 1;
        if (!b.lastMessageAt) return -1;
        return a.lastMessageAt > b.lastMessageAt ? -1 : 1;
      }
      const aPriority = a.unread > 0 ? 1 : 4;
      const bPriority = b.unread > 0 ? 1 : 4;
      if (aPriority !== bPriority) return aPriority - bPriority;
    }
    if (!hasPreviews) return name(a, b);
    const aStatus = a.preview ? statusAt(a.preview.interval, now) : null;
    const bStatus = b.preview ? statusAt(b.preview.interval, now) : null;
    const aRank = aStatus ? statusRank[aStatus] : 3;
    const bRank = bStatus ? statusRank[bStatus] : 3;
    if (aRank !== bRank) return aRank - bRank;
    if (!a.preview || !b.preview) return name(a, b);
    if (aStatus === "upcoming" && a.preview.interval.start !== b.preview.interval.start) {
      return a.preview.interval.start - b.preview.interval.start;
    }
    if (aStatus === "past" && a.preview.interval.start !== b.preview.interval.start) {
      return b.preview.interval.start - a.preview.interval.start;
    }
    return name(a, b);
  });
}

/** Visible friends in list order. A hidden friend shows while they have an unread message. */
export const visibleEntries = (entries: FriendEntry[], now: number) =>
  sortEntries(
    entries.filter((e) => !e.hidden || e.unread > 0),
    now,
  );
