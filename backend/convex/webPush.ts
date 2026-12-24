import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { clerkSessionId, getViewer, requireViewer } from "./lib/auth";
import { reject, requireExpectedUser } from "./lib/syncWrite";
import { literals } from "./lib/validators";
import { isAllowedPushEndpoint, validSubscriptionKeys, vapidFromEnv, type WebPushOutcome } from "./lib/webPush";

// Browser subscriptions for Web Push. push.ts sends the outbox to them and
// webReminders.ts sends shift and event reminders. iOS never calls these.

const MAX_SUBSCRIPTIONS_PER_USER = 10;
/** Failed sends in a row before a subscription is dropped. 404 and 410 drop it at once. */
const MAX_FAILURES = 50;

/** The VAPID public key browsers subscribe with, or null when this deployment can't send. */
export const publicKey = query({
  args: {},
  handler: async () => vapidFromEnv()?.publicKey ?? null,
});

/**
 * Saves this browser's subscription for the viewer. An endpoint moves to another user only
 * with the stored keys, which only the browser that made the subscription knows.
 */
export const subscribe = mutation({
  args: {
    expected_user_id: v.string(),
    endpoint: v.string(),
    p256dh: v.string(),
    auth: v.string(),
    user_agent: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user, impersonationSessionId } = await requireViewer(ctx);
    requireExpectedUser(user.id, args.expected_user_id);
    if (impersonationSessionId !== null) reject("not_authorized");
    if (!isAllowedPushEndpoint(args.endpoint)) reject("invalid_endpoint");
    const p256dh = args.p256dh.replace(/=+$/, "");
    const auth = args.auth.replace(/=+$/, "");
    if (!validSubscriptionKeys(p256dh, auth)) reject("invalid_keys");
    const userAgent = args.user_agent?.trim().slice(0, 512) || undefined;
    const identity = await ctx.auth.getUserIdentity();
    const sessionId = identity === null ? undefined : clerkSessionId(identity);
    if (sessionId !== undefined && (await endedSession(ctx, sessionId)) !== null) reject("session_ended");
    const now = new Date().toISOString();

    const [existing, ...duplicates] = await ctx.db
      .query("web_push_subscriptions")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", args.endpoint))
      .collect();
    for (const d of duplicates) await ctx.db.delete(d._id);
    if (existing === undefined) {
      await ctx.db.insert("web_push_subscriptions", {
        user_id: user.id,
        endpoint: args.endpoint,
        p256dh,
        auth,
        user_agent: userAgent,
        created_at: now,
        failure_count: 0,
        clerk_session_id: sessionId,
      });
    } else {
      const sameOwner = existing.user_id === user.id;
      const sameKeys = existing.p256dh === p256dh && existing.auth === auth;
      if (!sameOwner && !sameKeys) reject("endpoint_in_use");
      await ctx.db.replace(existing._id, {
        user_id: user.id,
        endpoint: args.endpoint,
        p256dh,
        auth,
        user_agent: userAgent ?? (sameOwner ? existing.user_agent : undefined),
        created_at: sameOwner ? existing.created_at : now,
        last_success_at: sameOwner && sameKeys ? existing.last_success_at : undefined,
        failure_count: sameOwner && sameKeys ? existing.failure_count : 0,
        clerk_session_id: sessionId,
      });
    }

    const mine = await ctx.db
      .query("web_push_subscriptions")
      .withIndex("by_user", (q) => q.eq("user_id", user.id))
      .collect();
    const oldestFirst = mine.sort((a, b) => a.created_at.localeCompare(b.created_at));
    for (const old of oldestFirst.slice(0, Math.max(0, mine.length - MAX_SUBSCRIPTIONS_PER_USER))) {
      if (old.endpoint !== args.endpoint) await ctx.db.delete(old._id);
    }
    return null;
  },
});

/** Removes the viewer's subscription for this endpoint. Other users' rows are left alone. */
export const unsubscribe = mutation({
  args: { endpoint: v.string() },
  handler: async (ctx, { endpoint }) => {
    const { user, impersonationSessionId } = await requireViewer(ctx);
    if (impersonationSessionId !== null) reject("not_authorized");
    for (const s of await ctx.db
      .query("web_push_subscriptions")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", endpoint))
      .collect()) {
      if (s.user_id === user.id) await ctx.db.delete(s._id);
    }
    return null;
  },
});

/**
 * Drops the browser subscriptions and phone registrations saved under a Clerk session that
 * ended, wherever it ended, so a browser or phone nobody opens again stops showing that
 * account's notifications. It also records the end, so a tab or app still holding one of the
 * session's tokens can't register again.
 */
export const forgetSession = internalMutation({
  args: { clerk_session_id: v.string() },
  handler: async (ctx, { clerk_session_id }) => {
    if ((await endedSession(ctx, clerk_session_id)) === null) {
      await ctx.db.insert("ended_clerk_sessions", { clerk_session_id, ended_at: new Date().toISOString() });
    }
    for (const s of await ctx.db
      .query("web_push_subscriptions")
      .withIndex("by_clerk_session_id", (q) => q.eq("clerk_session_id", clerk_session_id))
      .collect()) {
      await ctx.db.delete(s._id);
    }
    for (const device of await ctx.db
      .query("push_devices")
      .withIndex("by_clerk_session_id", (q) => q.eq("clerk_session_id", clerk_session_id))
      .collect()) {
      for (const delivery of await ctx.db
        .query("live_activity_deliveries")
        .withIndex("by_push_device_shift", (q) => q.eq("push_device_id", device.id))
        .collect()) {
        await ctx.db.delete(delivery._id);
      }
      await ctx.db.delete(device._id);
    }
    return null;
  },
});

/** The viewer's browser subscriptions, newest first. */
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getViewer(ctx);
    if (viewer === null) return [];
    return (await subscriptionsOf(ctx, viewer.user.id))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((s) => ({
        endpoint: s.endpoint,
        user_agent: s.user_agent ?? null,
        created_at: s.created_at,
        last_success_at: s.last_success_at ?? null,
      }));
  },
});

/** The record of a Clerk session's end, if its webhook has arrived. */
export async function endedSession(ctx: QueryCtx, clerkSessionId: string) {
  return await ctx.db
    .query("ended_clerk_sessions")
    .withIndex("by_clerk_session_id", (q) => q.eq("clerk_session_id", clerkSessionId))
    .first();
}

export async function subscriptionsOf(ctx: QueryCtx, userId: string) {
  return await ctx.db
    .query("web_push_subscriptions")
    .withIndex("by_user", (q) => q.eq("user_id", userId))
    .collect();
}

/** What a sender needs to reach each of a user's browsers. */
export async function sendableSubscriptions(ctx: QueryCtx, userId: string) {
  return (await subscriptionsOf(ctx, userId)).map((s) => ({ id: s._id, endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }));
}

export const webPushResult = v.object({
  id: v.id("web_push_subscriptions"),
  outcome: literals("sent", "gone", "retryable", "failed"),
  /** The auth secret the send used. A result for a subscription saved with other keys since is dropped. */
  auth: v.optional(v.string()),
});

/**
 * Records sends: drops gone subscriptions and ones that keep failing. Returns the endpoints
 * that accepted a send.
 */
export async function recordWebPushResults(
  ctx: MutationCtx,
  results: { id: Id<"web_push_subscriptions">; outcome: WebPushOutcome; auth?: string }[],
) {
  const now = new Date().toISOString();
  const accepted: string[] = [];
  for (const { id, outcome, auth } of results) {
    const s = await ctx.db.get(id);
    if (s === null || (auth !== undefined && s.auth !== auth)) continue;
    if (outcome === "sent") {
      accepted.push(s.endpoint);
      await ctx.db.patch(id, { last_success_at: now, failure_count: 0 });
    } else if (outcome === "gone" || (outcome !== "retryable" && s.failure_count + 1 >= MAX_FAILURES)) {
      await ctx.db.delete(id);
    } else {
      await ctx.db.patch(id, { failure_count: s.failure_count + 1 });
    }
  }
  return accepted;
}
