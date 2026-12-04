import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { reject } from "./syncWrite";

// Uploads from the web app. ctx.storage.generateUploadUrl binds no user, thread, size or
// type, and the client learns the storage id only after the upload. So each URL comes with
// an intent row, and the record step accepts a file only for the caller's own unused
// intent from the last 15 minutes, made before the file, and only when nothing else uses
// the file yet. Failed checks throw, which deletes nothing. Size and type checks run last,
// on a file that passed all of that, and delete it.
//
// A file uploaded and never recorded is deleted by maintenance.purgeOrphanFiles. The
// intents-per-hour limit counts used intents too, and bounds how many such files a user
// can leave until then. A recorded image waits a day for its message, so the pending cap
// bounds those. A storage id is shown to nobody but its uploader until the file has a
// reference, which makes a file claimable only by the uploader.

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const INTENT_TTL_MS = 15 * 60_000;
export const INTENT_RETENTION_MS = 60 * 60_000;
const INTENTS_PER_HOUR = 60;
const MAX_PENDING_ATTACHMENTS = 20;
const PENDING_ATTACHMENT_MS = 86_400_000;

type Purpose = Doc<"upload_intents">["purpose"];
export type UploadError = "file_too_large" | "unsupported_file_type";

export async function openUploadIntent(
  ctx: MutationCtx,
  userId: string,
  purpose: Purpose,
  threadId?: string,
) {
  const since = new Date(Date.now() - INTENT_RETENTION_MS).toISOString();
  const recent = await ctx.db
    .query("upload_intents")
    .withIndex("by_user_created_at", (q) => q.eq("user_id", userId).gt("created_at", since))
    .collect();
  if (recent.length >= INTENTS_PER_HOUR) reject("rate_limited", "Too many uploads");
  if (purpose === "attachment") await requirePendingRoom(ctx, userId);
  if ((await ctx.db.query("upload_sweep").first()) === null) {
    await ctx.db.insert("upload_sweep", { swept_through: Date.now() });
  }
  const intentId = await ctx.db.insert("upload_intents", {
    user_id: userId,
    purpose,
    thread_id: threadId,
    created_at: new Date().toISOString(),
  });
  return { upload_url: await ctx.storage.generateUploadUrl(), intent_id: intentId };
}

/** Images the user recorded and has not sent yet. */
export async function requirePendingRoom(ctx: QueryCtx, userId: string) {
  const since = new Date(Date.now() - PENDING_ATTACHMENT_MS).toISOString();
  const pending = await ctx.db
    .query("attachment_uploads")
    .withIndex("by_user_created_at", (q) => q.eq("user_id", userId).gt("created_at", since))
    .take(MAX_PENDING_ATTACHMENTS);
  if (pending.length >= MAX_PENDING_ATTACHMENTS) reject("rate_limited", "Too many unsent images");
}

/**
 * The intent and file for a record call, or `retry` when this intent already recorded
 * this file. Throws on every check that is about who may use the file.
 */
export async function claimUpload(
  ctx: MutationCtx,
  userId: string,
  purpose: Purpose,
  intentId: Id<"upload_intents">,
  storageId: Id<"_storage">,
) {
  const intent = await ctx.db.get(intentId);
  if (intent === null || intent.user_id !== userId || intent.purpose !== purpose) {
    reject("invalid_intent", "Upload intent not found");
  }
  if (intent.used_at !== undefined) {
    if (intent.storage_id === storageId) return { retry: true as const, intent };
    reject("intent_used", "Upload intent was already used");
  }
  const openedAt = Date.parse(intent.created_at);
  if (Date.now() - openedAt > INTENT_TTL_MS) reject("intent_expired", "Upload intent expired");
  const file = await ctx.db.system.get(storageId);
  if (file === null) reject("not_found", "Uploaded file not found");
  if (file._creationTime < openedAt) reject("invalid_intent", "The file is older than the upload intent");
  if (await isReferenced(ctx, storageId)) reject("storage_in_use", "The file is already in use");
  return { retry: false as const, intent, file };
}

/** Deletes a file that failed a content check. Returns the error, since a throw would undo the delete. */
export async function discardUpload(ctx: MutationCtx, storageId: Id<"_storage">, error: UploadError) {
  await ctx.storage.delete(storageId);
  return { error };
}

export async function markUsed(ctx: MutationCtx, intent: Doc<"upload_intents">, storageId: Id<"_storage">) {
  await ctx.db.patch(intent._id, { used_at: new Date().toISOString(), storage_id: storageId });
}

/** Whether a profile picture, thread avatar, message or pending upload uses the file. */
export async function isReferenced(ctx: QueryCtx, storageId: Id<"_storage">) {
  const refs = await Promise.all([
    ctx.db.query("attachment_uploads").withIndex("by_storage_id", (q) => q.eq("storage_id", storageId)).first(),
    ctx.db.query("message_attachments").withIndex("by_storage_id", (q) => q.eq("storage_id", storageId)).first(),
    ctx.db
      .query("user_settings")
      .withIndex("by_profile_picture_storage_id", (q) => q.eq("profile_picture_storage_id", storageId))
      .first(),
    ctx.db.query("threads").withIndex("by_avatar_storage_id", (q) => q.eq("avatar_storage_id", storageId)).first(),
  ]);
  return refs.some((ref) => ref !== null);
}
