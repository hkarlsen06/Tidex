import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { userByUuid } from "./auth";

// Shared rules and payloads for messaging. Ports of can_access_thread,
// can_post_to_thread, is_user_pair_abuse_blocked, is_objectionable_text,
// message_supported_rich_content_kind, message_preview_kind, get_message_payload and
// get_thread_summary.

/**
 * The name one user sees for another in a chat or a push: their name, else their username.
 * Never their email, which a chat partner may not have been given.
 */
export async function displayNameOf(ctx: QueryCtx, userId: string, user: Doc<"users"> | null) {
  if (user?.name !== undefined) return user.name;
  const profile = await ctx.db
    .query("profiles")
    .withIndex("by_uuid", (q) => q.eq("id", userId))
    .unique();
  return profile?.username ?? "Someone";
}

export async function membership(ctx: QueryCtx, threadId: string, userId: string) {
  return await ctx.db
    .query("thread_memberships")
    .withIndex("by_thread_user", (q) => q.eq("thread_id", threadId).eq("user_id", userId))
    .unique();
}

/** True when either direction of the pair's share is blocked. */
export async function pairBlocked(ctx: QueryCtx, userId: string, otherId: string) {
  if (userId === otherId) return false;
  const [mine, theirs] = await Promise.all([
    ctx.db
      .query("shift_shares")
      .withIndex("by_owner_viewer", (q) => q.eq("owner_id", userId).eq("viewer_id", otherId))
      .unique(),
    ctx.db
      .query("shift_shares")
      .withIndex("by_owner_viewer", (q) => q.eq("owner_id", otherId).eq("viewer_id", userId))
      .unique(),
  ]);
  return mine?.blocked_by_user_id !== undefined || theirs?.blocked_by_user_id !== undefined;
}

/** Counterpart user ids blocked in either direction for `userId` (2 queries total). */
export async function blockedCounterpartIds(ctx: QueryCtx, userId: string): Promise<Set<string>> {
  const [outgoing, incoming] = await Promise.all([
    ctx.db
      .query("shift_shares")
      .withIndex("by_owner_revision", (q) => q.eq("owner_id", userId))
      .collect(),
    ctx.db
      .query("shift_shares")
      .withIndex("by_viewer_revision", (q) => q.eq("viewer_id", userId))
      .collect(),
  ]);
  const blocked = new Set<string>();
  for (const s of outgoing) {
    if (s.blocked_by_user_id !== undefined) blocked.add(s.viewer_id);
  }
  for (const s of incoming) {
    if (s.blocked_by_user_id !== undefined) blocked.add(s.owner_id);
  }
  return blocked;
}

/** The other user of a direct thread, or null for other kinds. */
export async function counterpartOf(ctx: QueryCtx, threadId: string, userId: string) {
  const direct = await ctx.db
    .query("direct_threads")
    .withIndex("by_thread", (q) => q.eq("thread_id", threadId))
    .unique();
  if (direct === null) return null;
  if (direct.user_low_id === userId) return direct.user_high_id;
  if (direct.user_high_id === userId) return direct.user_low_id;
  return null;
}

export async function threadAccess(ctx: QueryCtx, threadId: string, userId: string) {
  const [member, otherId] = await Promise.all([
    membership(ctx, threadId, userId),
    counterpartOf(ctx, threadId, userId),
  ]);
  if (member === null || member.status !== "active") {
    return { member, otherId, canAccess: false, canPost: false };
  }
  const blocked = otherId !== null && (await pairBlocked(ctx, userId, otherId));
  return {
    member,
    otherId,
    canAccess: !blocked,
    canPost: !blocked && member.role !== "reader",
  };
}

export async function canAccessThread(ctx: QueryCtx, threadId: string, userId: string) {
  return (await threadAccess(ctx, threadId, userId)).canAccess;
}

export async function canPostToThread(ctx: QueryCtx, threadId: string, userId: string) {
  return (await threadAccess(ctx, threadId, userId)).canPost;
}

// ---- Content rules ----

const OBJECTIONABLE = new RegExp(
  [
    "kys",
    "kill\\s+yourself",
    "suicide",
    "selvmord",
    "ta\\s+livet\\s+ditt",
    "drep\\s+deg\\s+selv",
    "rape",
    "rapist",
    "voldtekt",
    "voldtektsmann",
    "porn",
    "pornography",
    "porno",
    "pedophile",
    "pedofil",
    "pedo",
    "nude\\s+pics?",
    "send\\s+nudes?",
    "send\\s+nakenbilder",
    "nakenbilder",
    "nigger",
    "nigga",
    "faggot",
    "homo",
    "tranny",
    "retard",
    "tilbakestaende",
    "heil\\s+hitler",
    "nazi",
    "nazist",
    "gas\\s+the\\s+jews",
    "gass\\s+jodene",
    "jodeutryddelse",
    "neger",
    "svarting",
    "pakkis",
    "jaevla\\s+utlending",
    "hore",
    "fitte",
    "kuk",
  ].join("|"),
  "i",
);

/** is_objectionable_text. Like the SQL, it matches anywhere in the text, not on word boundaries. */
export function isObjectionable(text: string | undefined): boolean {
  const normalized = (text ?? "")
    .toLowerCase()
    .replaceAll("æ", "ae")
    .replaceAll("ø", "o")
    .replaceAll("å", "a")
    .replace(/[^\p{L}\p{N}]+/gu, " ");
  return normalized.trim() !== "" && OBJECTIONABLE.test(normalized);
}

/** Trims like the SQL's regexp_replace('^\s+|\s+$'). Empty becomes undefined. */
export const normalizeBody = (body: string | undefined) => {
  const trimmed = (body ?? "").trim();
  return trimmed === "" ? undefined : trimmed;
};

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isNonBlank = (v: unknown) => typeof v === "string" && v.trim() !== "";
const stringOrNull = (v: unknown) => v === undefined || v === null || typeof v === "string";
const numberOrNull = (v: unknown) => v === undefined || v === null || typeof v === "number";
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** iOS sends the 24:00 its shifts are saved with; toWireSnapshot stores it as 00:00. */
const END_TIME = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;

/** message_supported_rich_content_kind: "shift_snapshot" for a valid snapshot, else null. */
export function richContentKind(metadata: unknown): "shift_snapshot" | null {
  if (!isObject(metadata) || !isObject(metadata.content)) return null;
  const content = metadata.content;
  if (typeof content.kind !== "string" || content.kind.trim() !== "shift_snapshot") return null;
  const s = content.shift_snapshot;
  if (!isObject(s)) return null;
  const date = s.shift_date;
  const ok =
    String(s.schema_version) === "1" &&
    typeof s.owner_user_id === "string" &&
    UUID.test(s.owner_user_id) &&
    isNonBlank(s.owner_display_name) &&
    stringOrNull(s.owner_avatar_url) &&
    typeof s.shift_id === "string" &&
    UUID.test(s.shift_id) &&
    stringOrNull(s.job_name) &&
    stringOrNull(s.job_color_hex) &&
    typeof date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    new Date(`${date}T00:00:00Z`).toISOString().startsWith(date) &&
    typeof s.start_time === "string" &&
    TIME.test(s.start_time) &&
    typeof s.end_time === "string" &&
    END_TIME.test(s.end_time) &&
    typeof s.paid_hours === "number" &&
    isNonBlank(s.currency) &&
    typeof s.includes_earnings === "boolean" &&
    numberOrNull(s.gross_pay) &&
    numberOrNull(s.net_pay) &&
    (s.includes_earnings
      ? typeof s.gross_pay === "number" && typeof s.net_pay === "number"
      : (s.gross_pay ?? null) === null && (s.net_pay ?? null) === null) &&
    typeof s.tax_enabled === "boolean" &&
    isNonBlank(s.source);
  return ok ? "shift_snapshot" : null;
}

/**
 * A snapshot ending at 24:00 is stored ending at 00:00, as the web app sends it, so builds
 * that read only 00:00-23:59 still show it. Call after metadataError has passed.
 */
export function toWireSnapshot(metadata: unknown): unknown {
  if (richContentKind(metadata) === null) return metadata;
  const content = (metadata as { content: Record<string, unknown> }).content;
  const snapshot = content.shift_snapshot as Record<string, unknown>;
  if (snapshot.end_time !== "24:00") return metadata;
  return { ...(metadata as object), content: { ...content, shift_snapshot: { ...snapshot, end_time: "00:00" } } };
}

/** assert_message_metadata_validity. Returns an error message, or null when valid. */
export function metadataError(metadata: unknown): string | null {
  if (!isObject(metadata)) return "Metadata must be a JSON object";
  if (JSON.stringify(metadata).length > 8192) return "Metadata exceeds the 8 KB limit";
  if (!("content" in metadata)) return null;
  if (!isObject(metadata.content)) return "Metadata content must be a JSON object";
  const kind = typeof metadata.content.kind === "string" ? metadata.content.kind.trim() : "";
  if (kind === "") return "Metadata content kind is required";
  if (richContentKind(metadata) !== null) return null;
  if (kind === "shift_snapshot") return "Invalid shift snapshot metadata";
  return `Unsupported rich content kind: ${kind}`;
}

export function previewKind(body: string | undefined, metadata: unknown, hasImage: boolean) {
  if (normalizeBody(body) !== undefined) return "text";
  if (hasImage) return "image";
  return richContentKind(metadata) ?? "unknown";
}

// ---- Payloads ----

type Reaction = Doc<"message_reactions">;

function reactionSummary(reactions: Reaction[], viewerId: string) {
  const groups = new Map<string, { count: number; mine: boolean; first: string }>();
  for (const r of reactions) {
    const g = groups.get(r.emoji) ?? { count: 0, mine: false, first: r.created_at };
    g.count += 1;
    g.mine ||= r.user_id === viewerId;
    if (r.created_at < g.first) g.first = r.created_at;
    groups.set(r.emoji, g);
  }
  return [...groups.entries()]
    .sort(
      ([ea, a], [eb, b]) =>
        Number(b.mine) - Number(a.mine) ||
        b.count - a.count ||
        a.first.localeCompare(b.first) ||
        ea.localeCompare(eb),
    )
    .map(([emoji, g]) => ({ emoji, count: g.count, viewer_has_reacted: g.mine }));
}

/**
 * get_message_payload, as `viewerId` sees it. Attachments carry a `url` in place of
 * storage_bucket and storage_path. It points at the HTTP action in http.ts, which
 * checks the caller's Clerk token and thread access on every download, as the
 * authenticated storage GET did.
 */
export async function messagePayload(
  ctx: QueryCtx,
  message: Doc<"messages">,
  viewerId: string,
  preloaded?: {
    reactions?: Doc<"message_reactions">[];
    attachments?: Doc<"message_attachments">[];
  },
) {
  const [reactions, attachments] = await Promise.all([
    preloaded?.reactions !== undefined
      ? preloaded.reactions
      : ctx.db
          .query("message_reactions")
          .withIndex("by_message_user_emoji", (q) => q.eq("message_id", message.id))
          .collect(),
    preloaded?.attachments !== undefined
      ? preloaded.attachments
      : ctx.db
          .query("message_attachments")
          .withIndex("by_message", (q) => q.eq("message_id", message.id))
          .collect(),
  ]);
  return {
    id: message.id,
    thread_id: message.thread_id,
    sender_user_id: message.sender_user_id,
    message_type: message.message_type,
    body: message.body ?? null,
    client_id: message.client_id,
    reply_to_message_id: message.reply_to_message_id ?? null,
    created_at: message.created_at,
    edited_at: message.edited_at ?? null,
    deleted_at: message.deleted_at ?? null,
    metadata: message.metadata ?? {},
    revision: message.revision,
    attachments: attachments.map((a) => ({
      id: a.id,
      attachment_index: a.attachment_index,
      kind: a.kind,
      url: `${process.env.CONVEX_SITE_URL}/attachments/${a.id}`,
      mime_type: a.mime_type,
      byte_size: a.byte_size,
      width: a.width ?? null,
      height: a.height ?? null,
      created_at: a.created_at,
      reactions: reactionSummary(
        reactions.filter((r) => r.attachment_id === a.id),
        viewerId,
      ),
    })),
    reactions: reactionSummary(
      reactions.filter((r) => r.attachment_id === undefined),
      viewerId,
    ),
  };
}

export type ThreadSummaryPreloaded = {
  member?: Doc<"thread_memberships"> | null;
  blockedIds?: Set<string>;
  state?: Doc<"thread_user_state"> | null;
};

/** get_thread_summary for `viewerId`, or null when the viewer can't see the thread. */
export async function threadSummary(
  ctx: QueryCtx,
  thread: Doc<"threads">,
  viewerId: string,
  preloaded?: ThreadSummaryPreloaded,
) {
  const [member, otherId] = await Promise.all([
    preloaded?.member !== undefined ? preloaded.member : membership(ctx, thread.id, viewerId),
    thread.kind === "direct" ? counterpartOf(ctx, thread.id, viewerId) : null,
  ]);
  if (member === null || member.status !== "active") return null;
  if (otherId !== null) {
    const blocked =
      preloaded?.blockedIds !== undefined
        ? preloaded.blockedIds.has(otherId)
        : await pairBlocked(ctx, viewerId, otherId);
    if (blocked) return null;
  }

  const needsCounterpartReadState = otherId !== null && thread.last_message_sender_id === viewerId;
  const [state, counterpartState, other, otherSettings, last] = await Promise.all([
    preloaded?.state !== undefined
      ? preloaded.state
      : ctx.db
          .query("thread_user_state")
          .withIndex("by_thread_user", (q) => q.eq("thread_id", thread.id).eq("user_id", viewerId))
          .unique(),
    needsCounterpartReadState
      ? ctx.db
          .query("thread_user_state")
          .withIndex("by_thread_user", (q) => q.eq("thread_id", thread.id).eq("user_id", otherId))
          .unique()
      : null,
    otherId === null ? null : userByUuid(ctx, otherId),
    otherId === null
      ? null
      : ctx.db
          .query("user_settings")
          .withIndex("by_user_revision", (q) => q.eq("user_id", otherId))
          .unique(),
    thread.last_message_id === undefined
      ? null
      : ctx.db
          .query("messages")
          .withIndex("by_uuid", (q) => q.eq("id", thread.last_message_id!))
          .unique(),
  ]);

  const [lastAttachment, avatarUrl, counterpartPictureUrl] = await Promise.all([
    last === null
      ? null
      : ctx.db
          .query("message_attachments")
          .withIndex("by_message", (q) => q.eq("message_id", last.id))
          .first(),
    thread.avatar_storage_id === undefined ? null : ctx.storage.getUrl(thread.avatar_storage_id),
    otherSettings?.profile_picture_storage_id === undefined
      ? null
      : ctx.storage.getUrl(otherSettings.profile_picture_storage_id),
  ]);
  const lastHasImage = lastAttachment !== null;

  return {
    thread_id: thread.id,
    kind: thread.kind,
    title: thread.title ?? null,
    avatar_url: avatarUrl,
    metadata: thread.metadata ?? {},
    counterpart_user_id: otherId,
    counterpart_display_name: otherId === null ? null : await displayNameOf(ctx, otherId, other),
    counterpart_profile_picture_url: counterpartPictureUrl,
    counterpart_oauth_avatar_url: otherId === null ? null : (other?.avatar_url ?? null),
    counterpart_last_read_message_id: counterpartState?.last_read_message_id ?? null,
    counterpart_last_read_at: counterpartState?.last_read_at ?? null,
    last_message_id: thread.last_message_id ?? null,
    last_message_sender_id: thread.last_message_sender_id ?? null,
    last_message_at: thread.last_message_at,
    last_message_body: last?.body ?? null,
    last_message_preview_kind: previewKind(last?.body, last?.metadata, lastHasImage),
    last_message_has_image: lastHasImage,
    unread_count: state?.unread_count ?? 0,
    muted: state?.muted ?? false,
    created_at: thread.created_at,
    // The app orders unread counts and mute by this, so a stale summary can't overwrite a newer one.
    viewer_state_updated_at: state?.updated_at ?? null,
  };
}
