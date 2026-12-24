import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import { userByUuid } from "./lib/auth";
import { scheduleTimeZone } from "./lib/scheduleTimeZone";
import { literals } from "./lib/validators";
import {
  sendWebPush,
  vapidFromEnv,
  webPushConfigured,
  type WebPushMessage,
  type WebPushOutcome,
  type WebPushSubscription,
} from "./lib/webPush";
import { type ReminderInput, type ReminderKey, reminderMessage, remindersInWindow, sameReminder, shiftDateRange } from "./lib/webReminders";
import { asRecurringShift } from "./liveActivities";
import { allowedRecipients, mayPush } from "./push";
import { recordWebPushResults, sendableSubscriptions, webPushResult } from "./webPush";

// Shift and event reminders for users with a browser subscription. On iPhone the app
// schedules these as local notifications, so they never go through notifications_outbox
// or APNs. Every 5 minutes, `tick` claims the reminders due from 5 minutes ago to 5 minutes
// ahead and schedules each for its time. The overlap catches items added since the last
// tick, and web_reminder_deliveries makes sure each browser gets it once: `begin` claims the
// reminder for a send, `record` saves each browser that accepted it as soon as it answers,
// `finish` releases the claim, and `recover` sends again any reminder whose send was lost, for
// as long as the reminder lives. A browser that accepted a send but wasn't recorded gets the
// reminder again, and the service worker drops the repeat by the message's `id`.

const TICK_MS = 5 * 60_000;
const CONCURRENCY = 8;
const MAX_ATTEMPTS = 3;
/** A reminder that couldn't be delivered by then is stale. Also its TTL at the push service. */
const STALE_AFTER_MS = 15 * 60_000;
/** An unsent, unclaimed reminder this far past its time lost its send. Retries are done by then. */
const OVERDUE_MS = 2 * 60_000;
/** A send that holds a reminder this long without finishing is taken to have crashed. */
const CLAIM_MS = 90_000;

const reminderKey = {
  user_id: v.string(),
  kind: literals("shift", "event"),
  item_id: v.string(),
  date: v.string(),
  offset_minutes: v.number(),
  fire_at: v.string(),
};

/** Users with at least one browser subscription. */
export const subscribers = internalQuery({
  args: {},
  handler: async (ctx) => [...new Set((await ctx.db.query("web_push_subscriptions").collect()).map((s) => s.user_id))],
});

/** Everything the planner reads for one user, or null without a schedule time zone or a subscription, or for a banned user. */
async function plannerInput(ctx: QueryCtx, userId: string, from: number, to: number): Promise<ReminderInput | null> {
  const timeZone = await scheduleTimeZone(ctx, userId);
  if (timeZone === null) return null;
  // A ban can leave the browser's subscription in place, so their reminders stop here.
  if ((await userByUuid(ctx, userId))?.banned_at !== undefined) return null;
  const subscriptions = await ctx.db
    .query("web_push_subscriptions")
    .withIndex("by_user", (q) => q.eq("user_id", userId))
    .collect();
  if (subscriptions.length === 0) return null;
  const live = <T extends { deleted_at?: string }>(rows: T[]) => rows.filter((r) => r.deleted_at === undefined);
  const { first, last } = shiftDateRange(from, to, timeZone);
  const prefs = await ctx.db
    .query("notification_preferences")
    .withIndex("by_user_revision", (q) => q.eq("user_id", userId))
    .unique();
  const shifts = live(
    await ctx.db
      .query("user_shifts")
      .withIndex("by_user_shift_date", (q) => q.eq("user_id", userId).gte("shift_date", first).lte("shift_date", last))
      .collect(),
  );
  const recurring = live(
    await ctx.db
      .query("recurring_shifts")
      .withIndex("by_user_revision", (q) => q.eq("user_id", userId))
      .collect(),
  );
  // An event's reminders come before its start, so events that started before `first` have none left.
  const events = live(
    await ctx.db
      .query("events")
      .withIndex("by_user_start_date", (q) => q.eq("user_id", userId).gte("start_date", first))
      .collect(),
  );
  return {
    timeZone,
    prefs:
      prefs === null
        ? null
        : {
            shift_reminders_enabled: prefs.shift_reminders_enabled,
            shift_reminder_minutes_array: prefs.shift_reminder_minutes_array,
            updated_at: prefs.updated_at,
          },
    shifts: shifts.map((s) => ({ id: s.id, shift_date: s.shift_date, start_time: s.start_time, end_time: s.end_time, updated_at: s.updated_at })),
    recurring: recurring.map((r) => ({ ...asRecurringShift(r), updated_at: r.updated_at })),
    events: events.map((e) => ({
      id: e.id,
      start_date: e.start_date,
      end_date: e.end_date,
      is_all_day: e.is_all_day,
      start_time: e.start_time,
      end_time: e.end_time,
      note: e.note,
      notification_minutes_array: e.notification_minutes_array,
      notification_anchor_time: e.notification_anchor_time,
      updated_at: e.updated_at,
    })),
    subscribedAt: Math.min(...subscriptions.map((s) => Date.parse(s.created_at))),
  };
}

async function delivery(ctx: QueryCtx, userId: string, key: ReminderKey) {
  return await ctx.db
    .query("web_reminder_deliveries")
    .withIndex("by_user_item", (q) =>
      q.eq("user_id", userId).eq("kind", key.kind).eq("item_id", key.item_id).eq("date", key.date).eq("offset_minutes", key.offset_minutes),
    )
    .unique();
}

/** One pass: every subscribed user's reminders around now. crons.ts runs it every 5 minutes. */
export const tick = internalAction({
  args: {},
  handler: async (ctx): Promise<{ skipped: string } | { users: number; scheduled: number; recovered: number }> => {
    if (!webPushConfigured()) return { skipped: "Web Push is not configured" };
    const allowed = allowedRecipients();
    if (allowed !== "all" && allowed.size === 0) return { skipped: "APNS_RECIPIENTS is not set" };
    const now = Date.now();
    let recovered = 0;
    try {
      recovered = await ctx.runMutation(internal.webReminders.recover, {});
    } catch (error) {
      console.error("[WebReminders] Recovering lost sends failed:", error);
    }
    const subscribed: string[] = await ctx.runQuery(internal.webReminders.subscribers, {});
    const users = subscribed.filter((id) => mayPush(allowed, id));
    let scheduled = 0;
    let next = 0;
    const worker = async () => {
      while (next < users.length) {
        const userId = users[next++]!;
        try {
          scheduled += await ctx.runMutation(internal.webReminders.claim, { user_id: userId, from: now - TICK_MS, to: now + TICK_MS });
        } catch (error) {
          console.error(`[WebReminders] Claiming reminders for ${userId} failed:`, error);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, users.length) }, worker));
    return { users: users.length, scheduled, recovered };
  },
});

/**
 * Sends again every reminder still inside its lifetime whose send was lost: it crashed after
 * claiming the reminder, or never ran. `begin` lets only one send through if the first is just late.
 */
export const recover = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const allowed = allowedRecipients();
    const rows = await ctx.db
      .query("web_reminder_deliveries")
      .withIndex("by_fire_at", (q) =>
        q.gte("fire_at", new Date(now - STALE_AFTER_MS).toISOString()).lt("fire_at", new Date(now - OVERDUE_MS).toISOString()),
      )
      .collect();
    let scheduled = 0;
    for (const row of rows) {
      if (row.sent_at !== undefined || !mayPush(allowed, row.user_id)) continue;
      if (row.claimed_at !== undefined && Date.parse(row.claimed_at) + CLAIM_MS > now) continue;
      await ctx.scheduler.runAfter(0, internal.webReminders.send, {
        user_id: row.user_id,
        kind: row.kind,
        item_id: row.item_id,
        date: row.date,
        offset_minutes: row.offset_minutes,
        fire_at: row.fire_at,
        attempt: 1,
      });
      scheduled += 1;
    }
    return scheduled;
  },
});

/** Records the user's reminders in (from, to] and schedules a send at each one's time. */
export const claim = internalMutation({
  args: { user_id: v.string(), from: v.number(), to: v.number() },
  handler: async (ctx, { user_id, from, to }) => {
    const input = await plannerInput(ctx, user_id, from, to);
    if (input === null) return 0;
    const now = Date.now();
    let scheduled = 0;
    for (const r of remindersInWindow(input, { from, to, now })) {
      const fireAt = new Date(r.fire_at).toISOString();
      const existing = await delivery(ctx, user_id, r);
      // Sent once is enough, even if the shift has moved since. A pending one moves with it, and
      // `recover` resends one whose send was lost.
      if (existing !== null && (existing.sent_at !== undefined || existing.fire_at === fireAt)) continue;
      if (existing === null) {
        await ctx.db.insert("web_reminder_deliveries", {
          user_id,
          kind: r.kind,
          item_id: r.item_id,
          date: r.date,
          offset_minutes: r.offset_minutes,
          fire_at: fireAt,
          created_at: new Date(now).toISOString(),
        });
      } else {
        await ctx.db.patch(existing._id, { fire_at: fireAt });
      }
      await ctx.scheduler.runAt(new Date(Math.max(r.fire_at, now)), internal.webReminders.send, {
        user_id,
        kind: r.kind,
        item_id: r.item_id,
        date: r.date,
        offset_minutes: r.offset_minutes,
        fire_at: fireAt,
        attempt: 1,
      });
      scheduled += 1;
    }
    return scheduled;
  },
});

/**
 * At send time: the reminder still fires at this time (nothing moved, was deleted or turned
 * off), no live send holds it, and some browser hasn't accepted it yet. Claims it and returns
 * the message and those browsers.
 */
export const begin = internalMutation({
  args: reminderKey,
  handler: async (ctx, args) => {
    const row = await delivery(ctx, args.user_id, args);
    const now = Date.now();
    if (row === null || row.fire_at !== args.fire_at || row.sent_at !== undefined) return null;
    if (row.claimed_at !== undefined && Date.parse(row.claimed_at) + CLAIM_MS > now) return null;
    const fireAt = Date.parse(args.fire_at);
    const input = await plannerInput(ctx, args.user_id, fireAt - 1, fireAt);
    const reminder =
      input === null ? undefined : remindersInWindow(input, { from: fireAt - 1, to: fireAt, now }).find((r) => sameReminder(r, args));
    if (input === null || reminder === undefined) {
      // A later tick may find it at its new time.
      await ctx.db.delete(row._id);
      return null;
    }
    const delivered = new Set(row.delivered_endpoints);
    const subscriptions = (await sendableSubscriptions(ctx, args.user_id)).filter((s) => !delivered.has(s.endpoint));
    if (subscriptions.length === 0 || now > fireAt + STALE_AFTER_MS) {
      await ctx.db.patch(row._id, { sent_at: new Date(now).toISOString(), claimed_at: undefined });
      return null;
    }
    await ctx.db.patch(row._id, { claimed_at: new Date(now).toISOString() });
    const user = await userByUuid(ctx, args.user_id);
    return { message: reminderMessage(reminder, user?.locale, input.timeZone), subscriptions };
  },
});

export const send = internalAction({
  args: { ...reminderKey, attempt: v.number() },
  handler: async (ctx, { attempt, ...key }): Promise<{ skipped: true } | { sent: number }> => {
    const vapid = vapidFromEnv();
    if (vapid === null || !mayPush(allowedRecipients(), key.user_id)) return { skipped: true };
    const job: { message: WebPushMessage; subscriptions: (WebPushSubscription & { id: Id<"web_push_subscriptions"> })[] } | null =
      await ctx.runMutation(internal.webReminders.begin, key);
    if (job === null) return { skipped: true };
    const ttl = Math.min(STALE_AFTER_MS, Date.parse(key.fire_at) + STALE_AFTER_MS - Date.now()) / 1000;
    const results = await Promise.all(
      job.subscriptions.map(async (s) => {
        let outcome: WebPushOutcome;
        try {
          outcome = await sendWebPush(s, job.message, { ttl, urgency: "high" }, vapid);
        } catch (error) {
          console.error(`[WebReminders] Sending to subscription ${s.id} failed:`, error);
          outcome = "retryable";
        }
        const result = { id: s.id, outcome, auth: s.auth };
        await ctx.runMutation(internal.webReminders.record, { ...key, result });
        return result;
      }),
    );
    await ctx.runMutation(internal.webReminders.finish, { ...key, attempt, results });
    return { sent: results.filter((r) => r.outcome === "sent").length };
  },
});

/** Records one browser's answer, and the browser if it accepted the reminder, so no later send repeats it. */
export const record = internalMutation({
  args: { ...reminderKey, result: webPushResult },
  handler: async (ctx, { result, ...key }) => {
    const [accepted] = await recordWebPushResults(ctx, [result]);
    if (accepted === undefined) return;
    const row = await delivery(ctx, key.user_id, key);
    if (row === null || row.fire_at !== key.fire_at) return;
    await ctx.db.patch(row._id, { delivered_endpoints: [...new Set([...(row.delivered_endpoints ?? []), accepted])] });
  },
});

/** Releases the send's claim and, for browsers that failed for a reason that may pass, tries again soon. */
export const finish = internalMutation({
  args: { ...reminderKey, attempt: v.number(), results: v.array(webPushResult) },
  handler: async (ctx, { attempt, results, ...key }) => {
    const row = await delivery(ctx, key.user_id, key);
    if (row === null || row.fire_at !== key.fire_at) return;
    const delayMs = 30_000 * attempt;
    const retry =
      results.some((r) => r.outcome === "retryable") &&
      attempt < MAX_ATTEMPTS &&
      Date.now() + delayMs <= Date.parse(key.fire_at) + STALE_AFTER_MS;
    await ctx.db.patch(row._id, {
      claimed_at: undefined,
      sent_at: retry ? undefined : new Date().toISOString(),
    });
    if (retry) await ctx.scheduler.runAfter(delayMs, internal.webReminders.send, { ...key, attempt: attempt + 1 });
  },
});
