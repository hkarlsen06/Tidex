import { localDate } from "@/features/shifts/dates";
import { addDays } from "@payroll";
import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { useMemo } from "react";
import { useViewer } from "@/data/viewer";
import { type PreviewKind, previewText } from "@/features/chat/format";
import { type PendingMessage, useLatestPendingByThread } from "@/features/chat/outbox";
import { useTypingThreadIds } from "@/features/chat/typing";
import { isBottomed, usePlacements, useHiddenOutgoing } from "./localPrefs";
import { type Bootstrap, displayName, type Friend, type Sharer } from "./model";
import { type FriendShift, type Interval, selectPreview, shiftsInRange, statusAt } from "./schedule";

/** How shifts flow, as the card shows it (FriendCard.Connection). */
export type CardConnection = "mutual" | "theyShareOnly" | "userSharesOnly";

/** The last message as the card's bubble shows it (FriendCardMessageState). */
export type CardMessageState = "outgoingSending" | "outgoingSent" | "outgoingFailed" | "incomingUnread" | "incomingOpened";

export type CardMessage = {
  text: string;
  /** ISO time of the message. */
  at: string;
  /** The server's id for it; null while it is still being sent. */
  id: string | null;
  state: CardMessageState;
  /** True when the counterpart has read this outgoing message (from threads.inbox). */
  opened?: boolean;
};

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
  threadId: string | null;
  message: CardMessage | null;
  /** They are typing to the viewer now. */
  typing: boolean;
  unread: number;
  bottomed: boolean;
};

type DirectThread = {
  threadId: string;
  lastMessageId: string | null;
  lastMessageAt: string | null;
  unread: number;
  lastSenderId: string | null;
  lastText: string | null;
  counterpartLastReadMessageId: string | null;
  counterpartLastReadAt: string | null;
};

/** The direct thread with each friend, for message order, unread counts and the card's bubble. */
export function useDirectThreads() {
  const inbox = useQuery(api.threads.inbox, { limit: 100 });
  return useMemo(() => {
    const byFriend = new Map<string, DirectThread>();
    for (const thread of inbox?.threads ?? []) {
      if (thread.kind !== "direct" || !thread.counterpart_user_id) continue;
      const hasMessage = Boolean(thread.last_message_id);
      byFriend.set(thread.counterpart_user_id, {
        threadId: thread.thread_id,
        lastMessageId: thread.last_message_id ?? null,
        lastMessageAt: hasMessage ? (thread.last_message_at ?? null) : null,
        unread: thread.unread_count,
        lastSenderId: hasMessage ? (thread.last_message_sender_id ?? null) : null,
        lastText: hasMessage ? previewText(thread.last_message_body, thread.last_message_preview_kind as PreviewKind) : null,
        counterpartLastReadMessageId: thread.counterpart_last_read_message_id ?? null,
        counterpartLastReadAt: thread.counterpart_last_read_at ?? null,
      });
    }
    return byFriend;
  }, [inbox]);
}

/** What a message still in the outbox says on the card. */
function pendingText(message: PendingMessage): string {
  if (message.body) return message.body.replace(/\s*\n\s*/g, " ");
  return previewText(null, message.snapshot ? "shift_snapshot" : message.images.length > 0 ? "image" : "unknown");
}

/** makeChatPreview: the newest message, unsent ones first, as the bubble's text, time and state. */
function cardMessage(thread: DirectThread | undefined, pending: PendingMessage | undefined, viewerId: string): CardMessage | null {
  if (pending && (!thread?.lastMessageAt || pending.created_at >= thread.lastMessageAt)) {
    return { text: pendingText(pending), at: pending.created_at, id: null, state: pending.status === "failed" ? "outgoingFailed" : "outgoingSending" };
  }
  if (!thread?.lastMessageAt || !thread.lastText) return null;
  const state: CardMessageState =
    thread.lastSenderId === viewerId ? "outgoingSent" : thread.unread > 0 ? "incomingUnread" : "incomingOpened";
  const opened =
    state === "outgoingSent" &&
    ((thread.lastMessageId !== null && thread.counterpartLastReadMessageId === thread.lastMessageId) ||
      (thread.counterpartLastReadAt !== null && thread.counterpartLastReadAt >= thread.lastMessageAt));
  return { text: thread.lastText, at: thread.lastMessageAt, id: thread.lastMessageId, state, opened };
}

/** Every friend the list can show, hidden ones flagged, from friendsBootstrap (FriendsViewModel). */
export function useFriendEntries(bootstrap: Bootstrap | undefined, now: number): FriendEntry[] | undefined {
  const viewer = useViewer();
  const { hiddenIds } = useHiddenOutgoing(viewer.id);
  const { placements } = usePlacements(viewer.id);
  const threads = useDirectThreads();
  const pendingByThread = useLatestPendingByThread(viewer.id);
  const typingThreads = useTypingThreadIds();
  const day = localDate(now);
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
      const message = cardMessage(thread, thread ? pendingByThread.get(thread.threadId) : undefined, viewer.id);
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
        threadId: thread?.threadId ?? null,
        message,
        typing: thread ? typingThreads.has(thread.threadId) : false,
        unread: thread?.unread ?? 0,
        bottomed: isBottomed(placements[friend.id], thread?.lastMessageAt ?? null),
      };
    });
  }, [bootstrap, hiddenIds, placements, threads, pendingByThread, typingThreads, viewer.id, day, minute]);
}

const statusRank = { active: 0, upcoming: 1, past: 2 } as const;

/** FriendsListOrdering.messagePriority: typing, unread, failed, sending, then everything sent or read. */
function messagePriority(e: FriendEntry): number {
  if (e.typing) return 0;
  if (e.unread > 0) return 1;
  switch (e.message?.state) {
    case "outgoingFailed":
      return 2;
    case "outgoingSending":
      return 3;
    case undefined:
      return 5;
    default:
      return 4;
  }
}

/**
 * FriendsListOrdering.sortedSharers: moved-to-bottom friends last (unless they are typing), then
 * friends with message activity (typing first, newest message, then priority), then by shift
 * (active, next soonest, latest past), then name.
 */
export function sortEntries(entries: FriendEntry[], now: number): FriendEntry[] {
  const collator = new Intl.Collator(undefined, { sensitivity: "base" });
  const name = (a: FriendEntry, b: FriendEntry) => collator.compare(displayName(a.friend), displayName(b.friend));
  const hasPreviews = entries.some((e) => e.preview);
  return [...entries].sort((a, b) => {
    const aBottomed = a.bottomed && !a.typing;
    const bBottomed = b.bottomed && !b.typing;
    if (aBottomed !== bBottomed) return aBottomed ? 1 : -1;
    const aMessages = a.typing || a.unread > 0 || a.message !== null;
    const bMessages = b.typing || b.unread > 0 || b.message !== null;
    if (aMessages !== bMessages) return aMessages ? -1 : 1;
    if (aMessages) {
      if (a.typing !== b.typing) return a.typing ? -1 : 1;
      const aAt = a.message?.at ?? null;
      const bAt = b.message?.at ?? null;
      if (aAt !== bAt) {
        if (!aAt) return 1;
        if (!bAt) return -1;
        return aAt > bAt ? -1 : 1;
      }
      const aPriority = messagePriority(a);
      const bPriority = messagePriority(b);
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
