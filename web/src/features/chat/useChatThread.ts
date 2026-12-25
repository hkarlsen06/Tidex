import { api } from "@convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { errorCode } from "@/data/errors";
import { newId } from "@/data/ids";
import { useViewer } from "@/data/viewer";
import { useFriendsBootstrap } from "@/features/friends/data";
import { seesMyEarnings } from "@/features/friends/model";
import { type MessageKey, t } from "@/i18n";
import { askForNotifications } from "@/features/push";
import { outbox, type PendingImage, type PendingMessage, usePendingMessages } from "./outbox";
import { toggled } from "./reactions";
import { type ShiftSnapshot, snapshotMetadata, snapshotOf } from "./snapshot";
import { UploadRejected, useUploadImage } from "./upload";
import { byTime, type Message, type Reaction, useThreadMessages } from "./useThreadMessages";

const MAX_UNCLASSIFIED_ATTEMPTS = 3;

export type SendState = "sent" | "sending" | "failed";

export type ChatAttachment = {
  /** Server id; null while the image is still local. */
  id: string | null;
  index: number;
  width: number | null;
  height: number | null;
  /** Object URL of a local image not yet on the server. */
  localSrc?: string;
  reactions: Reaction[];
};

/** One row of the thread: a server message or this tab's unconfirmed one. */
export type ChatMessage = {
  /** "client:<client_id>" for own messages, so a pending bubble becomes the server one in place. */
  key: string;
  /** Server id, null while pending. */
  id: string | null;
  client_id: string | null;
  sender_user_id: string;
  message_type: string;
  body: string | null;
  reply_to_message_id: string | null;
  created_at: string;
  edited_at: string | null;
  attachments: ChatAttachment[];
  reactions: Reaction[];
  isShiftSnapshot: boolean;
  /** The shift a snapshot message carries, when this build can draw it. */
  snapshot: ShiftSnapshot | null;
  sendState: SendState;
  server: Message | null;
};

export const isShiftSnapshot = (m: Message) =>
  (m.metadata as { content?: { kind?: unknown } } | null)?.content?.kind === "shift_snapshot";

function fromServer(m: Message, viewerId: string): ChatMessage {
  return {
    key: m.sender_user_id === viewerId && m.client_id ? `client:${m.client_id.toLowerCase()}` : `message:${m.id}`,
    id: m.id,
    client_id: m.client_id,
    sender_user_id: m.sender_user_id,
    message_type: m.message_type,
    body: m.body,
    reply_to_message_id: m.reply_to_message_id,
    created_at: m.created_at,
    edited_at: m.edited_at,
    attachments: [...m.attachments]
      .sort((a, b) => a.attachment_index - b.attachment_index)
      .map((a) => ({ id: a.id, index: a.attachment_index, width: a.width, height: a.height, reactions: a.reactions })),
    reactions: m.reactions,
    isShiftSnapshot: isShiftSnapshot(m),
    snapshot: snapshotOf(m.metadata),
    sendState: "sent",
    server: m,
  };
}

function fromPending(p: PendingMessage, viewerId: string): ChatMessage {
  return {
    key: `client:${p.client_id}`,
    id: null,
    client_id: p.client_id,
    sender_user_id: viewerId,
    message_type: "user",
    body: p.body,
    reply_to_message_id: p.reply_to_message_id,
    created_at: p.created_at,
    edited_at: null,
    attachments: p.images.map((img, index) => ({
      id: img.uploaded?.attachment_id ?? null,
      index,
      width: img.width,
      height: img.height,
      localSrc: img.preview,
      reactions: [],
    })),
    reactions: [],
    isShiftSnapshot: p.snapshot !== undefined,
    snapshot: p.snapshot ?? null,
    sendState: p.status,
    server: null,
  };
}

/** The (created_at, id) order the server reads with. */
const before = (a: { at: string; id: string }, b: { at: string; id: string }) => a.at < b.at || (a.at === b.at && a.id < b.id);

/**
 * The open thread and everything a person can do in it, like FriendsThreadViewModel:
 * optimistic sends through the outbox, edits, deletes and reactions shown at once and
 * rolled back with the iOS error copy when the server says no.
 */
export function useChatThread(threadId: string) {
  const viewer = useViewer();
  const data = useThreadMessages(threadId);
  const pending = usePendingMessages(threadId, viewer.id);
  const states = useQuery(api.threads.states, { thread_id: threadId });

  const sendMutation = useMutation(api.messages.send);
  const editMutation = useMutation(api.messages.edit);
  const removeMutation = useMutation(api.messages.remove);
  const reactMutation = useMutation(api.messages.toggleReaction);
  const markReadMutation = useMutation(api.threads.markRead);
  const blockMutation = useMutation(api.sharing.blockUser);
  const reportMutation = useMutation(api.threads.reportAbuse);
  const upload = useUploadImage();
  const bootstrap = useFriendsBootstrap();

  const [error, setError] = useState<string | null>(null);
  const [blockedHere, setBlockedHere] = useState(false);
  const [reactionOverrides, setReactionOverrides] = useState<Map<string, Reaction[]>>(new Map());
  const [editOverrides, setEditOverrides] = useState<Map<string, string>>(new Map());
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const inFlightReactions = useRef(new Set<string>());

  const snapshot = data.snapshot;
  const counterpart = snapshot?.counterpart_state ?? null;
  const counterpartState = states?.find((s) => s.user_id === counterpart?.user_id) ?? null;
  const viewerState = states?.find((s) => s.user_id === viewer.id) ?? snapshot?.viewer_state ?? null;
  const readOnly = blockedHere || data.status === "error";
  // Whether the friend may see the viewer's pay now, for pictures drawn with it; null until known.
  const seesEarnings = useRef<boolean | null>(null);
  seesEarnings.current = bootstrap && counterpart ? seesMyEarnings(bootstrap.friends.find((f) => f.id === counterpart.user_id)) : null;

  const messages = useMemo(() => {
    const confirmed = new Set<string>();
    const rows: ChatMessage[] = [];
    for (const m of data.messages) {
      if (m.deleted_at !== null || hidden.has(m.id)) continue;
      if (m.client_id) confirmed.add(m.client_id.toLowerCase());
      const row = fromServer(m, viewer.id);
      const body = editOverrides.get(m.id);
      if (body !== undefined) {
        row.body = body;
        row.edited_at = row.edited_at ?? new Date().toISOString();
      }
      const reactions = reactionOverrides.get(`${m.id}:message`);
      if (reactions) row.reactions = reactions;
      row.attachments = row.attachments.map((a) => {
        const override = a.id ? reactionOverrides.get(`${m.id}:${a.id}`) : undefined;
        return override ? { ...a, reactions: override } : a;
      });
      rows.push(row);
    }
    for (const p of pending) if (!confirmed.has(p.client_id)) rows.push(fromPending(p, viewer.id));
    return rows.sort((a, b) =>
      a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0,
    );
  }, [data.messages, pending, hidden, editOverrides, reactionOverrides, viewer.id]);

  // A pending message the server already has (another tab, or a retry that landed) is done.
  useEffect(() => {
    const ids = new Set(data.messages.map((m) => m.client_id?.toLowerCase()));
    for (const p of pending) if (ids.has(p.client_id) && !p.discarded) outbox.remove(p.client_id);
  }, [data.messages, pending]);

  const deliver = useCallback(
    async (clientId: string) => {
      const queued = outbox.get(clientId);
      if (!queued || queued.user_id !== viewer.id) return;
      // Deleted while it waited for the network or a retry: it never leaves this tab.
      if (queued.discarded) return outbox.remove(clientId);
      try {
        // The share can change while the message waits, so this runs before every upload. The
        // server checks again on send, in case this tab hasn't heard of the change yet.
        if (seesEarnings.current === false && queued.images.some((i) => i.withoutEarnings) && !(await outbox.dropEarnings(clientId))) {
          throw new UploadRejected("redraw_failed");
        }
        const message = outbox.get(clientId);
        if (!message) return;
        const attachments = [];
        for (const [index, image] of message.images.entries()) {
          let uploaded = outbox.get(clientId)?.images[index]?.uploaded;
          if (!uploaded) {
            uploaded = await upload(threadId, { blob: image.blob, width: image.width, height: image.height, mimeType: "image/jpeg" });
            outbox.setUploaded(clientId, index, uploaded);
          }
          attachments.push(uploaded);
        }
        if (outbox.get(clientId)?.discarded) return outbox.remove(clientId);
        const sent = await sendMutation({
          expected_user_id: message.user_id,
          thread_id: threadId,
          client_id: clientId,
          ...(message.body ? { body: message.body } : {}),
          ...(message.reply_to_message_id ? { reply_to_message_id: message.reply_to_message_id } : {}),
          ...(attachments.length ? { attachments } : {}),
          ...(message.snapshot ? { metadata: snapshotMetadata(message.snapshot) } : {}),
          ...(message.images.some((i) => i.withoutEarnings) ? { attachments_include_earnings: true } : {}),
        });
        if (outbox.get(clientId)?.discarded) await removeMutation({ message_id: sent.id }).catch(() => {});
        outbox.remove(clientId);
      } catch (cause) {
        const current = outbox.get(clientId);
        if (!current) return;
        if (errorCode(cause) === "earnings_not_shared" && (await outbox.dropEarnings(clientId))) {
          void deliver(clientId);
          return;
        }
        const definitive = cause instanceof UploadRejected || errorCode(cause) !== null;
        if (!definitive && !navigator.onLine) {
          // Waiting for network: try again once the browser is back online.
          window.addEventListener("online", () => void deliver(clientId), { once: true });
          return;
        }
        const attempts = current.attempts + 1;
        if (!definitive && attempts < MAX_UNCLASSIFIED_ATTEMPTS) {
          outbox.update(clientId, { attempts });
          setTimeout(() => void deliver(clientId), 1000 * attempts);
          return;
        }
        if (current.discarded) outbox.remove(clientId);
        else outbox.update(clientId, { status: "failed", attempts: 0 });
      }
    },
    [removeMutation, sendMutation, threadId, upload, viewer.id],
  );

  const send = useCallback(
    (input: { body: string; images: PendingImage[]; replyTo: string | null; snapshot?: ShiftSnapshot }) => {
      askForNotifications();
      const clientId = newId();
      outbox.add({
        client_id: clientId,
        user_id: viewer.id,
        thread_id: threadId,
        body: input.body.trim() || null,
        reply_to_message_id: input.replyTo,
        images: input.images,
        ...(input.snapshot ? { snapshot: input.snapshot } : {}),
        created_at: new Date().toISOString(),
        status: "sending",
        attempts: 0,
      });
      setError(null);
      void deliver(clientId);
    },
    [deliver, threadId, viewer.id],
  );

  const retry = useCallback(
    (clientId: string) => {
      outbox.update(clientId, { status: "sending", attempts: 0 });
      void deliver(clientId);
    },
    [deliver],
  );

  const fail = (key: MessageKey) => setError(t(key));

  const edit = useCallback(
    async (message: ChatMessage, body: string) => {
      const text = body.trim();
      if (!message.id || !text) return false;
      if (text === (message.body ?? "").trim()) return true;
      const id = message.id;
      setEditOverrides((prev) => new Map(prev).set(id, text));
      setError(null);
      try {
        await editMutation({ message_id: id, body: text });
        return true;
      } catch (cause) {
        const code = errorCode(cause);
        fail(code === "safety_filter" ? "friends.chat.composer.safetyFilter" : !navigator.onLine ? "friends.chat.waitingForNetwork" : "friends.chat.edit_failed");
        return false;
      } finally {
        setEditOverrides((prev) => {
          const next = new Map(prev);
          next.delete(id);
          return next;
        });
      }
    },
    [editMutation],
  );

  const serverMessages = useRef(data.messages);
  serverMessages.current = data.messages;

  const remove = useCallback(
    async (message: ChatMessage) => {
      let id = message.id;
      if (message.sendState !== "sent" && message.client_id) {
        const clientId = message.client_id;
        const entry = outbox.get(clientId);
        if (entry) {
          if (entry.status === "failed") outbox.remove(clientId);
          else outbox.update(clientId, { discarded: true });
          return;
        }
        // The send landed while the person was confirming: delete the copy the server now has.
        id = serverMessages.current.find((m) => m.deleted_at === null && m.client_id?.toLowerCase() === clientId)?.id ?? null;
      }
      if (!id) return;
      setHidden((prev) => new Set(prev).add(id));
      setError(null);
      try {
        await removeMutation({ message_id: id });
      } catch {
        fail("friends.chat.delete_failed");
      } finally {
        setHidden((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }
    },
    [removeMutation],
  );

  const toggleReaction = useCallback(
    async (message: ChatMessage, emoji: string, attachmentId: string | null) => {
      const e = emoji.trim();
      if (!e || readOnly || !message.id || message.sendState !== "sent") return;
      const key = `${message.id}:${attachmentId ?? "message"}`;
      const flight = `${key}:${e}`;
      if (inFlightReactions.current.has(flight)) return;
      inFlightReactions.current.add(flight);
      const current = attachmentId
        ? (message.attachments.find((a) => a.id === attachmentId)?.reactions ?? [])
        : message.reactions;
      setReactionOverrides((prev) => new Map(prev).set(key, toggled(current, e)));
      setError(null);
      try {
        await reactMutation({ message_id: message.id, emoji: e, ...(attachmentId ? { attachment_id: attachmentId } : {}) });
      } catch {
        fail("friends.chat.reaction.failed");
      } finally {
        inFlightReactions.current.delete(flight);
        setReactionOverrides((prev) => {
          const next = new Map(prev);
          next.delete(key);
          return next;
        });
      }
    },
    [reactMutation, readOnly],
  );

  // markRead only moves forward, so ask only when the message is past the viewer's marker.
  const markedThrough = useRef<string | null>(null);
  const markRead = useCallback(
    (messageId: string) => {
      const message = data.messages.find((m) => m.id === messageId);
      if (!message || readOnly) return;
      const target = { at: message.created_at, id: message.id };
      const lastId = viewerState?.last_read_message_id ?? null;
      if (lastId === message.id || markedThrough.current === message.id) return;
      const lastMessage = lastId ? data.messages.find((m) => m.id === lastId) : undefined;
      const marker = lastMessage
        ? { at: lastMessage.created_at, id: lastMessage.id }
        : viewerState?.last_read_at
          ? { at: viewerState.last_read_at, id: lastId ?? "" }
          : null;
      if (marker && !before(marker, target)) return;
      markedThrough.current = message.id;
      markReadMutation({ thread_id: threadId, through_message_id: message.id }).catch(() => {
        markedThrough.current = null;
      });
    },
    [data.messages, markReadMutation, readOnly, threadId, viewerState],
  );

  const block = useCallback(async () => {
    if (!counterpart) return;
    await blockMutation({ other_user_id: counterpart.user_id });
    setBlockedHere(true);
  }, [blockMutation, counterpart]);

  const report = useCallback(
    (reason: Parameters<typeof reportMutation>[0]["reason"], messageId?: string) =>
      reportMutation({
        thread_id: threadId,
        reported_user_id: counterpart?.user_id ?? "",
        reason,
        ...(messageId ? { message_id: messageId } : {}),
      }),
    [counterpart?.user_id, reportMutation, threadId],
  );

  // Receipts (FriendsThreadMessageStatusResolver): one "Read" on the newest own message the
  // other person has read through, one "Sent" on the newest own message when it isn't read.
  const receipts = useMemo(() => {
    const own = messages.filter((m) => m.sender_user_id === viewer.id && m.message_type === "user");
    const latestOutgoing = own.at(-1)?.key ?? null;
    let read: string | null = null;
    const at = counterpartState?.last_read_at ?? null;
    if (at) {
      const throughId = counterpartState?.last_read_message_id ?? null;
      for (const m of own) {
        if (m.sendState !== "sent" || !m.id) continue;
        const readThrough = throughId === null ? m.created_at <= at : !before({ at, id: throughId }, { at: m.created_at, id: m.id });
        if (readThrough) read = m.key;
      }
    }
    return { latestOutgoing, read };
  }, [messages, counterpartState, viewer.id]);

  const statusOf = useCallback(
    (m: ChatMessage): "sending" | "failed" | "read" | "delivered" | null => {
      if (m.sender_user_id !== viewer.id || m.message_type !== "user") return null;
      if (m.sendState === "sending") return "sending";
      if (m.sendState === "failed") return "failed";
      if (receipts.read === m.key) return "read";
      if (receipts.latestOutgoing === m.key) return "delivered";
      return null;
    },
    [receipts, viewer.id],
  );

  /** Every image in the thread, in message order, for the gallery. */
  const gallery = useMemo(
    () =>
      messages.flatMap((m) =>
        m.attachments.map((a) => ({ messageKey: m.key, attachment: a, mine: m.sender_user_id === viewer.id })),
      ),
    [messages, viewer.id],
  );

  return {
    viewerId: viewer.id,
    status: data.status,
    error: data.error,
    snapshot,
    counterpart,
    readOnly,
    blockedHere,
    messages,
    hasMore: data.hasMore,
    loadingOlder: data.loadingOlder,
    loadOlder: data.loadOlder,
    findServerMessage: (id: string) => data.messages.find((m) => m.id === id) ?? null,
    statusOf,
    gallery,
    actionError: error,
    clearActionError: () => setError(null),
    setActionError: setError,
    send,
    retry,
    edit,
    remove,
    toggleReaction,
    markRead,
    block,
    report,
  };
}

export type ChatThreadModel = ReturnType<typeof useChatThread>;
export { byTime };
