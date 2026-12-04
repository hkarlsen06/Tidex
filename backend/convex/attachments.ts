import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { requireViewer } from "./lib/auth";
import { canPostToThread } from "./lib/messaging";
import { reject, requireExpectedUser } from "./lib/syncWrite";
import { claimUpload, discardUpload, MAX_UPLOAD_BYTES, markUsed, openUploadIntent, requirePendingRoom } from "./lib/uploadIntents";
import { ATTACHMENT_TYPES, recordUploadFor } from "./messages";

// Message images from the web app, which can't call POST /attachments across origins.
// lib/uploadIntents.ts has the rules.

async function requirePosting(ctx: Parameters<typeof canPostToThread>[0], threadId: string, userId: string) {
  if (!(await canPostToThread(ctx, threadId, userId))) {
    reject("posting_not_allowed", "Posting is not allowed for this thread");
  }
}

/** An upload URL for an image in the thread, and the intent `record` takes. */
export const generateUploadUrl = mutation({
  args: { expected_user_id: v.string(), thread_id: v.string() },
  handler: async (ctx, { expected_user_id, thread_id }) => {
    const { user } = await requireViewer(ctx);
    requireExpectedUser(user.id, expected_user_id);
    await requirePosting(ctx, thread_id, user.id);
    return await openUploadIntent(ctx, user.id, "attachment", thread_id);
  },
});

/**
 * Records the uploaded file as POST /attachments does and returns its `{ storageId }`
 * for messages.send. A file that is too large or not an image is deleted and comes back
 * as `{ error }`.
 */
export const record = mutation({
  args: { expected_user_id: v.string(), intent_id: v.id("upload_intents"), storage_id: v.id("_storage") },
  handler: async (ctx, { expected_user_id, intent_id, storage_id }) => {
    const { user } = await requireViewer(ctx);
    requireExpectedUser(user.id, expected_user_id);
    const claim = await claimUpload(ctx, user.id, "attachment", intent_id, storage_id);
    if (claim.retry) return { storageId: storage_id };
    const threadId = claim.intent.thread_id!;
    await requirePosting(ctx, threadId, user.id);
    await requirePendingRoom(ctx, user.id);
    const { file } = claim;
    if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) return await discardUpload(ctx, storage_id, "file_too_large");
    if (!ATTACHMENT_TYPES.has(file.contentType ?? "")) {
      return await discardUpload(ctx, storage_id, "unsupported_file_type");
    }
    await recordUploadFor(ctx, { storage_id, user_id: user.id, thread_id: threadId });
    await markUsed(ctx, claim.intent, storage_id);
    return { storageId: storage_id };
  },
});
