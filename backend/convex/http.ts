import { MAX_UPLOAD_BYTES } from "./lib/uploadIntents";
import { httpRouter } from "convex/server";
import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { createFeedWindow } from "./lib/calendarFeed/date";
import { buildICalendarFeed } from "./lib/calendarFeed/ics";
import { normalizeCalendarFeedLocale } from "./lib/calendarFeed/locale";
import { projectRecurringShifts } from "./lib/calendarFeed/project";
import { isSignedByClerk } from "./lib/clerkWebhook";
import { ATTACHMENT_TYPES } from "./messages";
import {
  endpoint as mcpEndpoint,
  methodNotAllowed as mcpMethodNotAllowed,
  openaiAppsChallenge,
  protectedResource as mcpProtectedResource,
} from "./mcp";

/** False without a usable token. An expired or malformed one throws, which would be a 500. */
async function signedIn(ctx: { auth: { getUserIdentity: () => Promise<unknown> } }) {
  try {
    return (await ctx.auth.getUserIdentity()) !== null;
  } catch {
    return false;
  }
}

/** The `code` of a ConvexError, such as "not_authorized" from requireViewer. */
const errorCode = (error: unknown) =>
  error instanceof ConvexError ? (error.data as { code?: string } | undefined)?.code : undefined;

const http = httpRouter();

http.route({
  path: "/health",
  method: "GET",
  handler: httpAction(async (ctx) =>
    Response.json(await ctx.runQuery(internal.monitoring.health, {}), { headers: { "Cache-Control": "no-store" } }),
  ),
});

/**
 * GET /attachments/<attachment id> with `Authorization: Bearer <Clerk token>`. Serves a
 * message image to members who can read its thread, and 404s for everyone else.
 */
http.route({
  pathPrefix: "/attachments/",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    if (!(await signedIn(ctx))) return new Response("Not signed in", { status: 401 });
    const attachmentId = new URL(request.url).pathname.slice("/attachments/".length);
    const storageId = await ctx.runQuery(internal.messages.readableAttachment, {
      attachment_id: attachmentId,
    });
    const blob = storageId === null ? null : await ctx.storage.get(storageId);
    if (blob === null) return new Response("Not found", { status: 404 });
    return new Response(blob, {
      headers: { "Content-Type": blob.type, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" },
    });
  }),
});

/**
 * POST /attachments?thread_id=<uuid> with `Authorization: Bearer <Clerk token>` and the
 * image as the body. Stores it and returns `{ storageId }` for messages.send, which only
 * accepts the uploader's own files for that thread.
 */
http.route({
  path: "/attachments",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    // 401 tells the app to renew its token and retry. 403 means no access to the thread.
    if (!(await signedIn(ctx))) return new Response("Not signed in", { status: 401 });
    const threadId = new URL(request.url).searchParams.get("thread_id") ?? "";
    const userId = await ctx.runQuery(internal.messages.uploaderFor, { thread_id: threadId });
    if (userId === null) return new Response("Posting is not allowed for this thread", { status: 403 });
    const blob = await request.blob();
    if (blob.size === 0 || blob.size > MAX_UPLOAD_BYTES) {
      return new Response("Attachment size exceeds the 5 MB limit", { status: 413 });
    }
    const storageId = await ctx.storage.store(blob);
    // Only recorded uploads are purged when no message uses them, so a failed record
    // deletes the file here.
    try {
      await ctx.runMutation(internal.messages.recordUpload, {
        storage_id: storageId,
        user_id: userId,
        thread_id: threadId,
      });
    } catch (error) {
      await ctx.storage.delete(storageId);
      throw error;
    }
    return Response.json({ storageId });
  }),
});

/**
 * POST /profile-picture with `Authorization: Bearer <Clerk token>` and the image as the
 * body. Replaces the caller's profile picture and returns `{ url }`. Older iOS
 * builds send HEIC, which is stored as JPEG.
 */
http.route({
  path: "/profile-picture",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    if (!(await signedIn(ctx))) return new Response("Not signed in", { status: 401 });
    const blob = await request.blob();
    if (blob.size === 0 || blob.size > MAX_UPLOAD_BYTES) {
      return new Response("Image size exceeds the 5 MB limit", { status: 413 });
    }
    // Stored files are served from the web app's site, so only the formats the apps send. An SVG can run script.
    if (!ATTACHMENT_TYPES.has(blob.type)) return new Response("Not a supported image", { status: 415 });
    let storageId = await ctx.storage.store(blob);
    try {
      if (blob.type === "image/heic" || blob.type === "image/heif") {
        // A HEIC that can't be converted is kept, since iPhones and Safari can still show it.
        const copy = await ctx.runAction(internal.images.jpegCopy, { storage_id: storageId }).catch((error: unknown) => {
          console.warn("HEIC conversion did not run", error);
          return null;
        });
        if (copy !== null) {
          const original = storageId;
          storageId = copy;
          await ctx.storage.delete(original);
        }
      }
      const url = await ctx.runMutation(internal.userSettings.storeProfilePicture, { storage_id: storageId });
      return Response.json({ url });
    } catch (error) {
      // The mutation's writes rolled back, so nothing points to the file.
      await ctx.storage.delete(storageId);
      // A Clerk user without a Tidex row, or a banned one.
      if (errorCode(error) === "not_authorized") return new Response("Not allowed", { status: 403 });
      if (errorCode(error) === "not_found") return new Response("No settings row yet", { status: 404 });
      throw error;
    }
  }),
});

/**
 * The calendar feed. The token is the last
 * path segment, with or without ".ics". Unknown and revoked tokens get an empty 404.
 */
const calendarFeed = httpAction(async (ctx, request) => {
  const requestId = crypto.randomUUID();
  const empty = (status: number) =>
    new Response(null, { status, headers: { "Cache-Control": "private, no-store", "x-calendar-feed-request-id": requestId } });
  const segment = new URL(request.url).pathname.split("/").filter(Boolean).at(-1) ?? "";
  const token = segment.endsWith(".ics") ? segment.slice(0, -4) : segment;
  if (!/^tidex_cal_[0-9a-f]{64}$/.test(token)) return empty(404);
  try {
    const subscription = await ctx.runMutation(internal.calendarFeed.resolve, { raw_token: token });
    if (subscription === null) return empty(404);
    const window = createFeedWindow(new Date());
    const data = await ctx.runQuery(internal.calendarFeed.data, {
      user_id: subscription.user_id,
      content_mode: subscription.content_mode,
      start_date: window.startDate,
      end_date: window.endDate,
    });
    const body =
      request.method === "HEAD"
        ? null
        : await buildICalendarFeed(
            data,
            projectRecurringShifts(data.recurringShifts, window),
            normalizeCalendarFeedLocale(subscription.locale),
          );
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Cache-Control": "private, no-store",
        "x-calendar-feed-request-id": requestId,
      },
    });
  } catch (error) {
    console.error(JSON.stringify({ scope: "calendar-feed", requestId, message: error instanceof Error ? error.message : String(error) }));
    return empty(500);
  }
});
http.route({ pathPrefix: "/calendar-feed/", method: "GET", handler: calendarFeed });

/** Clerk's session events that mean the session can no longer be used. */
const SESSION_ENDED = new Set(["session.ended", "session.removed", "session.revoked"]);

/**
 * POST /clerk-webhook, Clerk's webhook, signed with CLERK_WEBHOOK_SECRET. A session that ended
 * anywhere, such as by Log out everywhere on another device, takes the browser push
 * subscriptions and phone registrations saved under it.
 */
http.route({
  path: "/clerk-webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const secret = process.env.CLERK_WEBHOOK_SECRET;
    if (!secret) return new Response("Not configured", { status: 503 });
    const body = await request.text();
    if (!(await isSignedByClerk(secret, request.headers, body))) return new Response("Bad signature", { status: 401 });
    const event = JSON.parse(body) as { type?: string; data?: { id?: unknown } };
    if (SESSION_ENDED.has(event.type ?? "") && typeof event.data?.id === "string") {
      await ctx.runMutation(internal.webPush.forgetSession, { clerk_session_id: event.data.id });
    }
    return new Response(null, { status: 204 });
  }),
});

// The MCP server for AI agents. See docs/mcp-server.md.
http.route({ path: "/mcp", method: "POST", handler: mcpEndpoint });
http.route({ path: "/mcp", method: "GET", handler: mcpMethodNotAllowed });
http.route({ path: "/mcp", method: "DELETE", handler: mcpMethodNotAllowed });
http.route({ path: "/.well-known/oauth-protected-resource/mcp", method: "GET", handler: mcpProtectedResource });
http.route({ path: "/.well-known/oauth-protected-resource", method: "GET", handler: mcpProtectedResource });
http.route({ path: "/.well-known/openai-apps-challenge", method: "GET", handler: openaiAppsChallenge });

export default http;
