import { type ObjectType, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  action,
  internalMutation,
  internalQuery,
  type MutationCtx,
  mutation,
  type QueryCtx,
  query,
} from "./_generated/server";
import { getViewer, requireViewer, userByUuid } from "./lib/auth";
import {
  canAccessThread,
  canPostToThread,
  displayNameOf,
  messagePayload,
  metadataError,
  normalizeBody,
  pairBlocked,
  richContentKind,
  threadAccess,
  threadSummary,
  toWireSnapshot,
} from "./lib/messaging";
import { isObjectionable } from "./lib/shared/objectionable";
import { queueMessageWithdrawal, queueReaction, queueThreadMessage } from "./lib/notify";
import { nextRevision, reserveRevisions } from "./lib/revision";
import { reject, requireExpectedUser } from "./lib/syncWrite";
import { ensureState, requireAccess, threadById } from "./threads";

const MAX_BODY = 5000;
const MAX_ATTACHMENTS = 4;
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const ATTACHMENT_TYPES = new Set(["image/webp", "image/heic", "image/heif", "image/jpeg", "image/png"]);

async function messageById(ctx: QueryCtx, id: string) {
  return await ctx.db
    .query("messages")
    .withIndex("by_uuid", (q) => q.eq("id", id))
    .unique();
}

/** Live messages older than the cursor, newest first. The index orders ties by id. */
export async function liveMessagesBefore(
  ctx: QueryCtx,
  threadId: string,
  before: { created_at: string; id: string } | null,
  count: number,
) {
  const out: Doc<"messages">[] = [];
  const rows = ctx.db
    .query("messages")
    .withIndex("by_thread_created_at", (q) => {
      const t = q.eq("thread_id", threadId);
      return before === null ? t : t.lte("created_at", before.created_at);
    })
    .order("desc");
  for await (const m of rows) {
    if (m.deleted_at !== undefined) continue;
    if (before !== null && m.created_at === before.created_at && m.id >= before.id) continue;
    out.push(m);
    if (out.length === count) break;
  }
  return out;
}

export async function page(
  ctx: QueryCtx,
  threadId: string,
  viewerId: string,
  limit: number | undefined,
  before: { created_at: string; id: string } | null,
) {
  const size = Math.min(Math.max(Math.floor(limit ?? 50), 1), 100);
  const rows = await liveMessagesBefore(ctx, threadId, before, size + 1);
  const pageRows = rows.slice(0, size).reverse();
  const hasMore = rows.length > size;
  return {
    messages: await Promise.all(pageRows.map((m) => messagePayload(ctx, m, viewerId))),
    has_more: hasMore,
    next_cursor:
      hasMore && pageRows[0] !== undefined
        ? { before_created_at: pageRows[0].created_at, before_message_id: pageRows[0].id }
        : null,
  };
}

/**
 * The open thread: the thread, the viewer's state, the counterpart, and the newest
 * messages. Replaces get_thread_sync_snapshot_v2. `latest_revision` is the cursor for
 * messages.changes, which catches up on edits, deletes and reactions to older messages.
 */
export const thread = query({
  args: { thread_id: v.string(), message_limit: v.optional(v.number()) },
  handler: async (ctx, { thread_id, message_limit }) => {
    const { user } = await requireViewer(ctx);
    const access = await threadAccess(ctx, thread_id, user.id);
    if (!access.canAccess) reject("thread_access_denied", "Thread access denied");
    const otherId = access.otherId;
    const [t, state, other, otherSettings, latest, messagePage] = await Promise.all([
      threadById(ctx, thread_id),
      ctx.db
        .query("thread_user_state")
        .withIndex("by_thread_user", (q) => q.eq("thread_id", thread_id).eq("user_id", user.id))
        .unique(),
      otherId === null ? null : userByUuid(ctx, otherId),
      otherId === null
        ? null
        : ctx.db
            .query("user_settings")
            .withIndex("by_user_revision", (q) => q.eq("user_id", otherId))
            .unique(),
      ctx.db
        .query("messages")
        .withIndex("by_thread_revision", (q) => q.eq("thread_id", thread_id))
        .order("desc")
        .first(),
      page(ctx, thread_id, user.id, message_limit, null),
    ]);
    const threadRow = t!;
    const [avatarUrl, counterpartPictureUrl] = await Promise.all([
      threadRow.avatar_storage_id === undefined ? null : ctx.storage.getUrl(threadRow.avatar_storage_id),
      otherSettings?.profile_picture_storage_id === undefined
        ? null
        : ctx.storage.getUrl(otherSettings.profile_picture_storage_id),
    ]);
    return {
      thread: {
        id: threadRow.id,
        kind: threadRow.kind,
        title: threadRow.title ?? null,
        avatar_url: avatarUrl,
        metadata: threadRow.metadata ?? {},
        created_at: threadRow.created_at,
      },
      viewer_state: {
        thread_id,
        user_id: user.id,
        last_read_message_id: state?.last_read_message_id ?? null,
        last_read_at: state?.last_read_at ?? null,
        unread_count: state?.unread_count ?? 0,
        muted: state?.muted ?? false,
        updated_at: state?.updated_at ?? threadRow.created_at,
      },
      counterpart_state:
        otherId === null
          ? null
          : {
              user_id: otherId,
              display_name: await displayNameOf(ctx, otherId, other),
              profile_picture_url: counterpartPictureUrl,
              oauth_avatar_url: other?.avatar_url ?? null,
            },
      ...messagePage,
      latest_revision: latest?.revision ?? 0,
    };
  },
});

/** Older messages. Replaces list_thread_messages_v2. */
export const list = query({
  args: {
    thread_id: v.string(),
    limit: v.optional(v.number()),
    before_created_at: v.optional(v.string()),
    before_message_id: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireViewer(ctx);
    await requireAccess(ctx, args.thread_id, user.id);
    if ((args.before_created_at === undefined) !== (args.before_message_id === undefined)) {
      reject("invalid", "Pagination cursor requires both before_created_at and before_message_id");
    }
    const before =
      args.before_created_at === undefined
        ? null
        : { created_at: args.before_created_at, id: args.before_message_id! };
    return await page(ctx, args.thread_id, user.id, args.limit, before);
  },
});

/**
 * Messages changed after `after`, oldest change first, deleted ones included. Edits,
 * deletes and reaction toggles all give a message a new revision. Replaces
 * list_thread_events_v2.
 */
export const changes = query({
  args: { thread_id: v.string(), after: v.number(), limit: v.optional(v.number()) },
  handler: async (ctx, { thread_id, after, limit }) => {
    const { user } = await requireViewer(ctx);
    await requireAccess(ctx, thread_id, user.id);
    const size = Math.min(Math.max(Math.floor(limit ?? 100), 1), 200);
    const rows = await ctx.db
      .query("messages")
      .withIndex("by_thread_revision", (q) => q.eq("thread_id", thread_id).gt("revision", after))
      .take(size);
    return {
      messages: await Promise.all(rows.map((m) => messagePayload(ctx, m, user.id))),
      cursor: rows.at(-1)?.revision ?? after,
      done: rows.length < size,
    };
  },
});

/** One message. Replaces get_message_sync_payload_v2 and get_message_payload. */
export const get = query({
  args: { message_id: v.string() },
  handler: async (ctx, { message_id }) => {
    const { user } = await requireViewer(ctx);
    const message = await messageById(ctx, message_id);
    if (message === null || !(await canAccessThread(ctx, message.thread_id, user.id))) return null;
    return await messagePayload(ctx, message, user.id);
  },
});

/** The caller's user id if they may upload an image to the thread, for POST /attachments. */
export const uploaderFor = internalQuery({
  args: { thread_id: v.string() },
  handler: async (ctx, { thread_id }) => {
    const viewer = await getViewer(ctx);
    if (viewer === null || !(await canPostToThread(ctx, thread_id, viewer.user.id))) return null;
    return viewer.user.id;
  },
});

const uploadArgs = { storage_id: v.id("_storage"), user_id: v.string(), thread_id: v.string() };

/** Lets `send` use the file. POST /attachments and attachments.record both record through here. */
export async function recordUploadFor(ctx: MutationCtx, args: ObjectType<typeof uploadArgs>) {
  await ctx.db.insert("attachment_uploads", { ...args, created_at: new Date().toISOString() });
}

export const recordUpload = internalMutation({
  args: uploadArgs,
  handler: async (ctx, args) => {
    await recordUploadFor(ctx, args);
  },
});

async function touchMessage(ctx: MutationCtx, message: Doc<"messages">) {
  await ctx.db.patch(message._id, { revision: await nextRevision(ctx) });
}

/** Points the thread preview at its newest live message. */
async function refreshThreadPreview(ctx: MutationCtx, threadId: string) {
  const t = (await threadById(ctx, threadId))!;
  const [latest] = await liveMessagesBefore(ctx, threadId, null, 1);
  await ctx.db.patch(t._id, {
    last_message_id: latest?.id,
    last_message_sender_id: latest?.sender_user_id,
    last_message_at: latest?.created_at ?? t.created_at,
    revision: await nextRevision(ctx),
  });
}

const sendArgs = {
  thread_id: v.string(),
  client_id: v.string(),
  body: v.optional(v.string()),
  reply_to_message_id: v.optional(v.string()),
  attachments: v.optional(
    v.array(
      v.object({
        attachment_id: v.string(),
        storage_id: v.id("_storage"),
        mime_type: v.string(),
        byte_size: v.number(),
        width: v.optional(v.number()),
        height: v.optional(v.number()),
      }),
    ),
  ),
  metadata: v.optional(v.any()),
  /** Set by the web on pictures it drew with the sender's pay, such as a month card. */
  attachments_include_earnings: v.optional(v.boolean()),
};

/** Whether the owner shares earnings with `viewerId` now, by the rule sharing.sharedMonth uses. */
async function sharesEarnings(ctx: QueryCtx, ownerId: string, viewerId: string) {
  const share = await ctx.db
    .query("shift_shares")
    .withIndex("by_owner_viewer", (q) => q.eq("owner_id", ownerId).eq("viewer_id", viewerId))
    .unique();
  return share !== null && share.show_earnings && !(await pairBlocked(ctx, ownerId, viewerId));
}

/** Whether the owner shares earnings with the sender and with every other active member now. */
async function membersSeeEarnings(ctx: QueryCtx, threadId: string, ownerId: string, senderId: string) {
  const [senderAllowed, members] = await Promise.all([
    senderId === ownerId ? true : sharesEarnings(ctx, ownerId, senderId),
    ctx.db
      .query("thread_memberships")
      .withIndex("by_thread_user", (q) => q.eq("thread_id", threadId))
      .collect(),
  ]);
  if (!senderAllowed) return false;
  const others = members.filter((m) => m.status === "active" && m.user_id !== senderId);
  const results = await Promise.all(others.map((m) => sharesEarnings(ctx, ownerId, m.user_id)));
  return results.every(Boolean);
}

/**
 * A shift snapshot keeps its pay only when its owner shares earnings with the sender and the
 * other members now. The app sets includes_earnings when the person picks a friend, and the
 * share can change before a queued message goes out. iOS also puts a friend's pay on that
 * friend's shift whenever the sender may see it, whoever receives it.
 */
async function withVisibleEarnings(ctx: QueryCtx, threadId: string, senderId: string, metadata: unknown) {
  if (richContentKind(metadata) === null) return metadata;
  const content = (metadata as { content: Record<string, unknown> }).content;
  const snapshot = content.shift_snapshot as { owner_user_id: string; includes_earnings: boolean };
  if (!snapshot.includes_earnings) return metadata;
  if (await membersSeeEarnings(ctx, threadId, snapshot.owner_user_id.toLowerCase(), senderId)) return metadata;
  const hidden = { includes_earnings: false, gross_pay: null, net_pay: null, tax_enabled: false };
  return { ...(metadata as object), content: { ...content, shift_snapshot: { ...snapshot, ...hidden } } };
}

/**
 * Port of send_message, for the user the caller acts for. Resending the same client_id
 * returns the first message, so the app's outbox and an agent can retry safely.
 */
export async function sendFor(
  ctx: MutationCtx,
  userId: string,
  args: ObjectType<typeof sendArgs>,
  senderUser?: Doc<"users">,
) {
  const [canPost, replyTarget, existing] = await Promise.all([
    canPostToThread(ctx, args.thread_id, userId),
    args.reply_to_message_id === undefined ? null : messageById(ctx, args.reply_to_message_id),
    ctx.db
      .query("messages")
      .withIndex("by_thread_sender_client", (q) =>
        q.eq("thread_id", args.thread_id).eq("sender_user_id", userId).eq("client_id", args.client_id),
      )
      .unique(),
  ]);
  if (!canPost) {
    reject("posting_not_allowed", "Posting is not allowed for this thread");
  }
  if (args.reply_to_message_id !== undefined) {
    if (replyTarget === null || replyTarget.thread_id !== args.thread_id || replyTarget.deleted_at !== undefined) {
      reject("invalid", "Reply target must exist in the same thread");
    }
  }
  const metadataProblem = metadataError(args.metadata ?? {});
  if (metadataProblem !== null) reject("invalid", metadataProblem);
  const metadata = await withVisibleEarnings(ctx, args.thread_id, userId, toWireSnapshot(args.metadata ?? {}));

  if (existing !== null) return await messagePayload(ctx, existing, userId);
  // A picture's pixels can't be stripped like a snapshot's fields, so the app redraws it without pay and sends again.
  if (args.attachments_include_earnings === true && !(await membersSeeEarnings(ctx, args.thread_id, userId, userId))) {
    reject("earnings_not_shared", "The sender no longer shares earnings with every member");
  }

  const body = normalizeBody(args.body);
  if (body !== undefined && [...body].length > MAX_BODY) {
    reject("invalid", "Message body exceeds the 5000 character limit");
  }
  if (isObjectionable(body)) reject("safety_filter", "Message blocked by safety filter");
  const attachments = args.attachments ?? [];
  if (body === undefined && attachments.length === 0 && richContentKind(metadata) === null) {
    reject("invalid", "A message must include text, at least one attachment, or supported rich content");
  }
  if (attachments.length > MAX_ATTACHMENTS) reject("invalid", "Too many attachments");
  const ids = attachments.map((a) => a.attachment_id);
  if (new Set(ids).size !== ids.length) reject("invalid", "Attachment ids must be unique");
  const dimension = (n: number | undefined) =>
    n === undefined || (Number.isInteger(n) && n > 0 && n <= 2147483647);
  const uploads = await Promise.all(
    attachments.map(async (a) => {
      if (!ATTACHMENT_TYPES.has(a.mime_type)) reject("invalid", `Unsupported attachment mime type: ${a.mime_type}`);
      const [taken, upload, file] = await Promise.all([
        ctx.db
          .query("message_attachments")
          .withIndex("by_uuid", (q) => q.eq("id", a.attachment_id))
          .first(),
        // Only the caller's own upload to this thread, as the storage.objects owner check did.
        ctx.db
          .query("attachment_uploads")
          .withIndex("by_storage_id", (q) => q.eq("storage_id", a.storage_id))
          .unique(),
        ctx.db.system.get(a.storage_id),
      ]);
      if (taken !== null) reject("invalid", "Attachment id is already used");
      if (upload === null || upload.user_id !== userId || upload.thread_id !== args.thread_id) {
        reject("invalid", "Attachment upload not found for this thread and user");
      }
      if (file === null) reject("invalid", "Attachment object not found");
      if (file.contentType !== a.mime_type) {
        reject("invalid", "Attachment mime type does not match stored object metadata");
      }
      if (file.size !== a.byte_size) reject("invalid", "Attachment size does not match stored object metadata");
      if (a.byte_size <= 0 || a.byte_size > MAX_ATTACHMENT_BYTES) {
        reject("invalid", "Attachment size exceeds the 5 MB limit");
      }
      if (!dimension(a.width) || !dimension(a.height)) {
        reject("invalid", "Attachment width and height must be positive integers");
      }
      return upload;
    }),
  );

  const [t, members, typing] = await Promise.all([
    threadById(ctx, args.thread_id),
    ctx.db
      .query("thread_memberships")
      .withIndex("by_thread_user", (q) => q.eq("thread_id", args.thread_id))
      .collect(),
    ctx.db
      .query("typing_indicators")
      .withIndex("by_thread_user", (q) => q.eq("thread_id", args.thread_id).eq("user_id", userId))
      .unique(),
  ]);
  const threadRow = t!;
  const recipients = members.filter((m) => m.status === "active" && m.user_id !== userId);
  const existingStates = await Promise.all(
    recipients.map((m) =>
      ctx.db
        .query("thread_user_state")
        .withIndex("by_thread_user", (q) => q.eq("thread_id", args.thread_id).eq("user_id", m.user_id))
        .unique(),
    ),
  );

  // Reserve one revision for the message, one for the thread, and one per recipient state write.
  const firstRev = await reserveRevisions(ctx, 2 + recipients.length);
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const [insertedMessageId, insertedAttachmentIds] = await Promise.all([
    ctx.db.insert("messages", {
      id,
      thread_id: args.thread_id,
      sender_user_id: userId,
      message_type: "user",
      body,
      client_id: args.client_id,
      reply_to_message_id: args.reply_to_message_id,
      metadata,
      created_at: now,
      revision: firstRev,
    }),
    Promise.all(
      attachments.map((a, index) =>
        ctx.db.insert("message_attachments", {
          id: a.attachment_id,
          message_id: id,
          attachment_index: index,
          kind: "image",
          storage_id: a.storage_id,
          mime_type: a.mime_type,
          byte_size: a.byte_size,
          width: a.width,
          height: a.height,
          created_at: now,
        }),
      ),
    ),
    ctx.db.patch(threadRow._id, {
      last_message_id: id,
      last_message_sender_id: userId,
      last_message_at: now,
      revision: firstRev + 1,
    }),
    ...uploads.map((upload) => ctx.db.delete(upload._id)),
    ...(typing !== null ? [ctx.db.delete(typing._id)] : []),
  ]);

  // update_thread_unread_counts_on_message_insert
  const statesByUser = new Map<string, Doc<"thread_user_state">>();
  await Promise.all(
    recipients.map(async (m, i) => {
      const existingState = existingStates[i]!;
      const rev = firstRev + 2 + i;
      if (existingState !== null) {
        const unread_count = existingState.unread_count + 1;
        await ctx.db.patch(existingState._id, { unread_count, updated_at: now, revision: rev });
        statesByUser.set(m.user_id, { ...existingState, unread_count, updated_at: now, revision: rev });
      } else {
        const stateDoc = {
          thread_id: args.thread_id,
          user_id: m.user_id,
          muted: false,
          unread_count: 1,
          updated_at: now,
          revision: rev,
        };
        const stateId = await ctx.db.insert("thread_user_state", stateDoc);
        statesByUser.set(m.user_id, (await ctx.db.get(stateId))!);
      }
    }),
  );

  const [sent, insertedAttachments] = await Promise.all([
    ctx.db.get(insertedMessageId),
    Promise.all(insertedAttachmentIds.map((attId) => ctx.db.get(attId))),
  ]);
  await queueThreadMessage(ctx, sent!, threadRow.kind, { senderUser, members, statesByUser });
  return await messagePayload(ctx, sent!, userId, {
    reactions: [],
    attachments: insertedAttachments.filter((a): a is Doc<"message_attachments"> => a !== null),
  });
}

/**
 * sendFor for the viewer. expected_user_id is the sender the app queued the message for. It throws "wrong_user"
 * when the viewer is someone else, so a queued message drained after an account switch
 * or the end of an impersonation can't go out as the other account, even in a thread
 * both are in. The share extension and the Siri intent send at once and don't know the
 * user id, so they leave it out.
 */
export const send = mutation({
  args: { expected_user_id: v.optional(v.string()), ...sendArgs },
  handler: async (ctx, { expected_user_id, ...args }) => {
    const { user } = await requireViewer(ctx);
    if (expected_user_id !== undefined) requireExpectedUser(user.id, expected_user_id);
    return await sendFor(ctx, user.id, args, user);
  },
});

async function ownUserMessage(ctx: QueryCtx, messageId: string, userId: string, verb: string) {
  const message = await messageById(ctx, messageId);
  if (message === null) reject("not_found", "Message not found");
  await requireAccess(ctx, message.thread_id, userId);
  if (message.sender_user_id !== userId) reject("forbidden", `Only the sender can ${verb} this message`);
  if (message.message_type !== "user") reject("forbidden", `Only user messages can be ${verb}d`);
  return message;
}

/** Port of edit_message. Only text messages can be edited. */
export const edit = mutation({
  args: { message_id: v.string(), body: v.string() },
  handler: async (ctx, args) => {
    const { user } = await requireViewer(ctx);
    const message = await ownUserMessage(ctx, args.message_id, user.id, "edit");
    if (message.deleted_at !== undefined) reject("invalid", "Deleted messages cannot be edited");
    if (normalizeBody(message.body) === undefined) reject("invalid", "Only text messages can be edited");
    const body = normalizeBody(args.body);
    if (body === undefined) reject("invalid", "Message body cannot be empty");
    if ([...body].length > MAX_BODY) reject("invalid", "Message body exceeds the 5000 character limit");
    if (isObjectionable(body)) reject("safety_filter", "Message blocked by safety filter");
    if (body !== normalizeBody(message.body)) {
      await ctx.db.patch(message._id, {
        body,
        edited_at: new Date().toISOString(),
        revision: await nextRevision(ctx),
      });
    }
    return await messagePayload(ctx, (await ctx.db.get(message._id))!, user.id);
  },
});

/**
 * Soft-deletes a message the way delete_message and admin_delete_message_api did,
 * including the unread-count trigger: members who hadn't read up to it lose one unread.
 */
export async function softDeleteMessage(ctx: MutationCtx, message: Doc<"messages">) {
  const now = new Date().toISOString();
  const [members] = await Promise.all([
    ctx.db
      .query("thread_memberships")
      .withIndex("by_thread_user", (q) => q.eq("thread_id", message.thread_id))
      .collect(),
    ctx.db.patch(message._id, { deleted_at: now, revision: await nextRevision(ctx) }),
  ]);
  const recipients = members.filter((m) => m.status === "active" && m.user_id !== message.sender_user_id);
  const unreadToDecrement = (
    await Promise.all(
      recipients.map(async (m) => {
        const state = await ctx.db
          .query("thread_user_state")
          .withIndex("by_thread_user", (q) => q.eq("thread_id", message.thread_id).eq("user_id", m.user_id))
          .unique();
        if (state === null) return null;
        const readMarker =
          state.last_read_message_id === undefined ? null : await messageById(ctx, state.last_read_message_id);
        // maintenance.purgeSoftDeletes may have removed the marker's message; last_read_at keeps its time.
        const alreadyRead =
          readMarker === null
            ? state.last_read_at !== undefined && message.created_at <= state.last_read_at
            : message.created_at < readMarker.created_at ||
              (message.created_at === readMarker.created_at && message.id <= readMarker.id);
        return alreadyRead ? null : state;
      }),
    )
  ).filter((s): s is Doc<"thread_user_state"> => s !== null);
  if (unreadToDecrement.length > 0) {
    const firstRev = await reserveRevisions(ctx, unreadToDecrement.length);
    await Promise.all(
      unreadToDecrement.map((state, i) =>
        ctx.db.patch(state._id, {
          unread_count: Math.max(state.unread_count - 1, 0),
          updated_at: now,
          revision: firstRev + i,
        }),
      ),
    );
  }
  await refreshThreadPreview(ctx, message.thread_id);
  await queueMessageWithdrawal(
    ctx,
    message,
    recipients.map((m) => m.user_id),
  );
}

/** Port of delete_message. Returns the thread summary, with the preview moved back. */
export const remove = mutation({
  args: { message_id: v.string() },
  handler: async (ctx, { message_id }) => {
    const { user } = await requireViewer(ctx);
    const message = await ownUserMessage(ctx, message_id, user.id, "delete");
    if (message.deleted_at !== undefined) reject("invalid", "Message is already deleted");
    await softDeleteMessage(ctx, message);
    return await threadSummary(ctx, (await threadById(ctx, message.thread_id))!, user.id);
  },
});

/** Port of toggle_message_reaction, on the message or on one of its images. */
export const toggleReaction = mutation({
  args: { message_id: v.string(), emoji: v.string(), attachment_id: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { user } = await requireViewer(ctx);
    const emoji = args.emoji.trim();
    if (emoji === "" || [...emoji].length > 16) reject("invalid", "Reaction emoji is invalid");
    const message = await messageById(ctx, args.message_id);
    if (message === null || message.deleted_at !== undefined) reject("not_found", "Message not found");
    const [access, attachment, existingReactions] = await Promise.all([
      threadAccess(ctx, message.thread_id, user.id),
      args.attachment_id === undefined
        ? null
        : ctx.db
            .query("message_attachments")
            .withIndex("by_uuid", (q) => q.eq("id", args.attachment_id!))
            .unique(),
      ctx.db
        .query("message_reactions")
        .withIndex("by_message_user_emoji", (q) =>
          q.eq("message_id", message.id).eq("user_id", user.id).eq("emoji", emoji),
        )
        .collect(),
    ]);
    if (!access.canAccess) reject("thread_access_denied", "Thread access denied");
    if (!access.canPost) reject("forbidden", "Thread is read only");
    if (args.attachment_id !== undefined && (attachment === null || attachment.message_id !== message.id)) {
      reject("not_found", "Attachment not found");
    }
    const existing = existingReactions.find((r) => r.attachment_id === args.attachment_id);
    if (existing !== undefined) {
      await ctx.db.delete(existing._id);
    } else {
      const reactionId = await ctx.db.insert("message_reactions", {
        id: crypto.randomUUID(),
        thread_id: message.thread_id,
        message_id: message.id,
        attachment_id: args.attachment_id,
        user_id: user.id,
        emoji,
        created_at: new Date().toISOString(),
      });
      await queueReaction(ctx, (await ctx.db.get(reactionId))!, { message, senderUser: user });
    }
    const revision = await nextRevision(ctx);
    await ctx.db.patch(message._id, { revision });
    return await messagePayload(ctx, { ...message, revision }, user.id);
  },
});


/** The storage id of an attachment the caller may read, or null. */
async function readableStorageId(ctx: QueryCtx, attachmentId: string) {
  const viewer = await getViewer(ctx);
  if (viewer === null) return null;
  const attachment = await ctx.db
    .query("message_attachments")
    .withIndex("by_uuid", (q) => q.eq("id", attachmentId))
    .unique();
  const message = attachment === null ? null : await messageById(ctx, attachment.message_id);
  if (message === null) return null;
  // A deleted message's pictures are gone for its members, the sender too.
  if (message.deleted_at === undefined && (await canAccessThread(ctx, message.thread_id, viewer.user.id))) {
    return attachment!.storage_id;
  }
  // can_read_message_attachment_object let admins see images in reported threads.
  const reported =
    viewer.actor.role === "admin" &&
    (await ctx.db
      .query("abuse_reports")
      .withIndex("by_thread", (q) => q.eq("thread_id", message.thread_id))
      .first()) !== null;
  return reported ? attachment!.storage_id : null;
}

/** For the download route in http.ts. */
export const readableAttachment = internalQuery({
  args: { attachment_id: v.string() },
  handler: async (ctx, { attachment_id }) => await readableStorageId(ctx, attachment_id),
});

/**
 * An attachment's bytes, for the web app, which can't send the Bearer header the download
 * route needs from an <img> and mustn't hold a permanent storage URL. Each call checks the
 * same access rule as that route. Images stay under the 5 MB upload cap, inside an action's
 * return limit.
 */
export const attachmentBytes = action({
  args: { attachment_id: v.string() },
  handler: async (ctx, { attachment_id }): Promise<{ bytes: ArrayBuffer; type: string } | null> => {
    const storageId = await ctx.runQuery(internal.messages.readableAttachment, { attachment_id });
    const blob = storageId === null ? null : await ctx.storage.get(storageId);
    return blob === null ? null : { bytes: await blob.arrayBuffer(), type: blob.type };
  },
});
