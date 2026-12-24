import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { type MutationCtx, mutation } from "./_generated/server";
import { clerkSessionId, requireViewer } from "./lib/auth";
import { isOpenDelivery } from "./lib/liveActivityDelivery";
import { apnsPlaceholder, deletePushDevice } from "./lib/pushDevices";
import { reject } from "./lib/syncWrite";
import { literals } from "./lib/validators";
import { endedSession } from "./webPush";

// Ports of register_push_device, unregister_my_push_device,
// register_live_activity_device, register_live_activity_update_token,
// end_live_activity_registration and unregister_live_activity_device.

const HEX_TOKEN = /^[0-9A-Fa-f]{32,512}$/;

function validTimeZone(zone: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

async function ownDevices(ctx: MutationCtx, userId: string) {
  return await ctx.db
    .query("push_devices")
    .withIndex("by_user", (q) => q.eq("user_id", userId))
    .collect();
}

async function matchingDevices(ctx: MutationCtx, userId: string, deviceId: string) {
  return await ctx.db
    .query("push_devices")
    .withIndex("by_user_device", (q) => q.eq("user_id", userId).eq("device_id", deviceId))
    .collect();
}

// Push and ActivityKit replay the same registrations on reconnect. Only one
// needs to refresh last_seen_at per minute. Always persist changed fields.
async function updateRegistration(
  ctx: MutationCtx,
  device: Doc<"push_devices">,
  fields: Partial<Doc<"push_devices">>,
) {
  const now = new Date();
  const age = now.getTime() - Date.parse(device.last_seen_at);
  const unchanged = (Object.keys(fields) as (keyof typeof fields)[]).every((key) => fields[key] === device[key]);
  if (unchanged && age >= 0 && age < 60_000) return;
  const iso = now.toISOString();
  await ctx.db.patch(device._id, { ...fields, last_seen_at: iso, updated_at: iso });
}

const newest = (rows: Doc<"push_devices">[]): Doc<"push_devices"> | undefined =>
  [...rows].sort((a, b) => b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id))[0];

export const registerPush = mutation({
  args: {
    platform: literals("ios", "android", "web"),
    apns_token: v.optional(v.string()),
    fcm_token: v.optional(v.string()),
    device_id: v.optional(v.string()),
    device_model: v.optional(v.string()),
    app_version: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { actor: user } = await requireViewer(ctx);
    const apns = args.apns_token || undefined;
    const fcm = args.fcm_token || undefined;
    if (apns === undefined && fcm === undefined) reject("invalid", "Either apnsToken or fcmToken is required");
    // A token of an ended session passes for up to a minute, and an open app registers again.
    const identity = await ctx.auth.getUserIdentity();
    const sessionId = identity === null ? undefined : clerkSessionId(identity);
    if (sessionId !== undefined && (await endedSession(ctx, sessionId)) !== null) reject("session_ended");

    // A device token belongs to whoever registered it last.
    if (apns !== undefined) {
      for (const d of await ctx.db
        .query("push_devices")
        .withIndex("by_apns_token", (q) => q.eq("apns_token", apns))
        .collect()) {
        if (d.user_id !== user.id) await ctx.db.delete(d._id);
      }
    }
    const matches = args.device_id === undefined ? [] : await matchingDevices(ctx, user.id, args.device_id);
    let existing = newest(matches);
    if (existing === undefined) {
      const mine = await ownDevices(ctx, user.id);
      if (fcm !== undefined) {
        existing = mine.find((d) => d.fcm_token === fcm);
      } else {
        // A reinstall can keep the token under a new device id. A row that lost its alert
        // token still names it in fcm_token, and would block the insert below.
        const sameToken = mine.filter((d) => d.apns_token === apns || d.fcm_token === apnsPlaceholder(apns!));
        // Older clients omit the device id. Any other row is another of the user's phones
        // and keeps its registration.
        existing = newest(sameToken) ?? newest(mine.filter((d) => d.platform === args.platform && d.device_id === undefined));
      }
    }

    if (existing !== undefined) {
      // fcm_token is unique in Postgres, so an update could not take another row's token.
      if (fcm !== undefined && fcm !== existing.fcm_token) {
        const holder = await ctx.db
          .query("push_devices")
          .withIndex("by_fcm_token", (q) => q.eq("fcm_token", fcm))
          .first();
        if (holder !== null) reject("conflict", "fcm token is registered to another device");
      }
      await updateRegistration(ctx, existing, {
        device_id: args.device_id,
        device_model: args.device_model,
        app_version: args.app_version,
        apns_environment: apns !== undefined && apns !== existing.apns_token ? undefined : existing.apns_environment,
        apns_token: apns ?? existing.apns_token,
        fcm_token: fcm ?? existing.fcm_token,
        clerk_session_id: sessionId,
      });
      for (const d of matches) {
        if (d._id !== existing._id) await ctx.db.delete(d._id);
      }
      return { success: true, action: "updated" };
    }

    const fcmToken = fcm ?? apnsPlaceholder(apns!);
    const taken = await ctx.db
      .query("push_devices")
      .withIndex("by_fcm_token", (q) => q.eq("fcm_token", fcmToken))
      .first();
    if (taken !== null) return { success: true, action: "already_registered" };
    const now = new Date().toISOString();
    await ctx.db.insert("push_devices", {
      id: crypto.randomUUID(),
      user_id: user.id,
      platform: args.platform,
      apns_token: apns,
      fcm_token: fcmToken,
      device_id: args.device_id,
      device_model: args.device_model,
      app_version: args.app_version,
      time_zone: "Europe/Oslo",
      clerk_session_id: sessionId,
      last_seen_at: now,
      created_at: now,
      updated_at: now,
    });
    return { success: true, action: "inserted" };
  },
});

export const unregisterPush = mutation({
  args: { device_token: v.string() },
  handler: async (ctx, { device_token }) => {
    const { actor: user } = await requireViewer(ctx);
    if (device_token === "") return null;
    for (const d of await ownDevices(ctx, user.id)) {
      if (d.apns_token === device_token || d.fcm_token === device_token) await ctx.db.delete(d._id);
    }
    return null;
  },
});

/**
 * For a phone that signed out offline. It could not remove its registration then, and has no
 * session left to do it with, so this takes no sign-in. The row has to match the device id, the
 * APNs token and the Clerk session the phone registered under, which together only that phone
 * knows. A sign-in on the phone since has put a new session on the row, so a late call leaves
 * it alone. Answers the same whether or not a row matched.
 */
export const forgetSignedOutDevice = mutation({
  args: { device_id: v.string(), apns_token: v.string(), clerk_session_id: v.string() },
  handler: async (ctx, { device_id, apns_token, clerk_session_id }) => {
    if (device_id === "" || clerk_session_id === "" || !HEX_TOKEN.test(apns_token)) return null;
    for (const d of await ctx.db
      .query("push_devices")
      .withIndex("by_apns_token", (q) => q.eq("apns_token", apns_token))
      .collect()) {
      if (d.device_id === device_id && d.clerk_session_id === clerk_session_id) await deletePushDevice(ctx, d);
    }
    return null;
  },
});

async function deviceFor(ctx: MutationCtx, userId: string, deviceId: string) {
  return newest(await matchingDevices(ctx, userId, deviceId));
}

export const registerLiveActivityDevice = mutation({
  args: {
    device_id: v.string(),
    push_to_start_token: v.string(),
    time_zone: v.string(),
    app_version: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { actor: user } = await requireViewer(ctx);
    if (args.device_id.trim() === "") reject("invalid", "device id is required");
    if (!HEX_TOKEN.test(args.push_to_start_token)) reject("invalid", "invalid live activity push-to-start token");
    if (args.time_zone.trim() === "" || !validTimeZone(args.time_zone)) reject("invalid", "invalid IANA time zone");
    const device = await deviceFor(ctx, user.id, args.device_id);
    if (device === undefined) reject("not_found", "push device must be registered before live activities");
    const token = args.push_to_start_token.toLowerCase();
    const holders = (
      await ctx.db
        .query("push_devices")
        .withIndex("by_live_activity_push_to_start_token", (q) => q.eq("live_activity_push_to_start_token", token))
        .collect()
    ).filter((d) => d._id !== device._id);
    if (holders.length > 0) {
      // The same physical device may hold the token under an older row, even for
      // another account. Anything else is a token registered to another device.
      const sameDevice =
        device.live_activity_push_to_start_token === token || holders.some((d) => d.device_id === args.device_id);
      if (!sameDevice) {
        reject("conflict", "live activity token is registered to another device");
      }
      for (const d of holders) {
        await ctx.db.patch(d._id, { live_activity_push_to_start_token: undefined, updated_at: new Date().toISOString() });
      }
    }
    await updateRegistration(ctx, device, {
      live_activity_push_to_start_token: token,
      time_zone: args.time_zone,
      app_version: args.app_version ?? device.app_version,
    });
    return null;
  },
});

export const registerLiveActivityUpdateToken = mutation({
  args: { device_id: v.string(), shift_id: v.string(), activity_id: v.string(), push_token: v.string() },
  handler: async (ctx, args) => {
    const { actor: user } = await requireViewer(ctx);
    if ([args.device_id, args.shift_id, args.activity_id].some((s) => s.trim() === "")) {
      reject("invalid", "device id, shift id, and activity id are required");
    }
    if (!HEX_TOKEN.test(args.push_token)) reject("invalid", "invalid live activity update token");
    const device = await deviceFor(ctx, user.id, args.device_id);
    if (device === undefined) reject("not_found", "push device not found");
    const token = args.push_token.toLowerCase();
    for (const d of await ctx.db
      .query("live_activity_deliveries")
      .withIndex("by_update_token", (q) => q.eq("update_token", token))
      .collect()) {
      const owner = await ctx.db
        .query("push_devices")
        .withIndex("by_uuid", (q) => q.eq("id", d.push_device_id))
        .unique();
      if (owner !== null && owner.user_id !== user.id) {
        reject("conflict", "live activity update token belongs to another user");
      }
    }
    const now = new Date().toISOString();
    const deliveries = await ctx.db
      .query("live_activity_deliveries")
      .withIndex("by_push_device_shift", (q) => q.eq("push_device_id", device.id))
      .collect();
    // ActivityKit is the source of truth for the current activity on this device.
    for (const d of deliveries) {
      if (d.shift_id !== args.shift_id && isOpenDelivery(d.status)) {
        await ctx.db.patch(d._id, {
          status: "failed",
          claimed_at: undefined,
          activity_id: undefined,
          update_token: undefined,
          last_error: "Superseded by ActivityKit registration",
          updated_at: now,
        });
      }
    }
    const current = deliveries.find((d) => d.shift_id === args.shift_id);
    const active = {
      status: "active" as const,
      activity_id: args.activity_id,
      update_token: token,
      attempts: 0,
      last_error: undefined,
      claimed_at: undefined,
      updated_at: now,
    };
    if (current === undefined) {
      await ctx.db.insert("live_activity_deliveries", {
        id: crypto.randomUUID(),
        push_device_id: device.id,
        shift_id: args.shift_id,
        active_at: now,
        created_at: now,
        ...active,
      });
    } else {
      await ctx.db.patch(current._id, {
        ...active,
        active_at: current.active_at ?? now,
        ended_at: undefined,
        end_sent_at: undefined,
      });
    }
    return null;
  },
});

export const endLiveActivity = mutation({
  args: { device_id: v.string(), activity_id: v.string() },
  handler: async (ctx, { device_id, activity_id }) => {
    const { actor: user } = await requireViewer(ctx);
    const now = new Date().toISOString();
    for (const device of (await ownDevices(ctx, user.id)).filter((d) => d.device_id === device_id)) {
      for (const d of await ctx.db
        .query("live_activity_deliveries")
        .withIndex("by_push_device_shift", (q) => q.eq("push_device_id", device.id))
        .collect()) {
        if (d.activity_id !== activity_id) continue;
        await ctx.db.patch(d._id, {
          status: "ended",
          claimed_at: undefined,
          ended_at: d.ended_at ?? now,
          last_error: undefined,
          updated_at: now,
        });
      }
    }
    return null;
  },
});

/** Sign-out: stops Live Activity pushes to this device without deleting its push row. */
export const unregisterLiveActivityDevice = mutation({
  args: { device_id: v.string() },
  handler: async (ctx, { device_id }) => {
    const { actor: user } = await requireViewer(ctx);
    const now = new Date().toISOString();
    for (const device of (await ownDevices(ctx, user.id)).filter((d) => d.device_id === device_id)) {
      for (const d of await ctx.db
        .query("live_activity_deliveries")
        .withIndex("by_push_device_shift", (q) => q.eq("push_device_id", device.id))
        .collect()) {
        if (!isOpenDelivery(d.status)) continue;
        await ctx.db.patch(d._id, {
          status: "failed",
          claimed_at: undefined,
          update_token: undefined,
          last_error: "Live Activity device unregistered",
          updated_at: now,
        });
      }
      await ctx.db.patch(device._id, { live_activity_push_to_start_token: undefined, updated_at: now });
    }
    return null;
  },
});
