import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { INTENT_RETENTION_MS, isReferenced } from "./lib/uploadIntents";

// Ports of the pg_cron purge jobs, plus the two Convex adds. crons.ts runs them at
// the same UTC times. Each run deletes a batch and schedules itself again while there
// is more, so one run never goes past a mutation's write limit.

const BATCH = 500;
// isReferenced reads four indexes per file, so a file batch stays well under the read limit.
const FILE_BATCH = 200;
const DAY_MS = 86_400_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

async function deleteAll(ctx: MutationCtx, ids: Id<any>[]) {
  for (const id of ids) await ctx.db.delete(id);
  return ids.length;
}

/** internal.purge_soft_deletes: rows soft-deleted more than 30 days ago go for good. */
export const purgeSoftDeletes = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = ago(30 * DAY_MS);
    let used = 0;
    for (const table of ["events", "payroll_adjustments", "user_shifts", "recurring_shifts", "wage_snapshots", "jobs"] as const) {
      // Live rows have no deleted_at and sort before every string, so the lower bound skips them.
      const expired = await ctx.db
        .query(table)
        .withIndex("by_deleted_at", (q) => q.gte("deleted_at", "").lt("deleted_at", cutoff))
        .take(BATCH - used);
      used += await deleteAll(ctx, expired.map((r) => r._id));
      if (used >= BATCH) break;
    }
    if (used < BATCH) {
      const expired = await ctx.db
        .query("messages")
        .withIndex("by_deleted_at", (q) => q.gte("deleted_at", "").lt("deleted_at", cutoff))
        .take(BATCH - used);
      for (const m of expired) {
        for (const a of await ctx.db
          .query("message_attachments")
          .withIndex("by_message", (q) => q.eq("message_id", m.id))
          .collect()) {
          await ctx.storage.delete(a.storage_id);
          await ctx.db.delete(a._id);
        }
        for (const r of await ctx.db
          .query("message_reactions")
          .withIndex("by_message_user_emoji", (q) => q.eq("message_id", m.id))
          .collect()) {
          await ctx.db.delete(r._id);
        }
        await ctx.db.delete(m._id);
      }
      used += expired.length;
    }
    if (used >= BATCH) await ctx.scheduler.runAfter(0, internal.maintenance.purgeSoftDeletes, {});
  },
});

/** cleanup-shift-notification-events: sent pushes after 30 days, the rest 6 weeks past due. */
export const cleanupOutbox = internalMutation({
  args: {},
  handler: async (ctx) => {
    const sentCutoff = ago(30 * DAY_MS);
    const dueCutoff = ago(42 * DAY_MS);
    const sent = await ctx.db
      .query("notifications_outbox")
      .withIndex("by_status_created_at", (q) => q.eq("status", "sent").lt("created_at", sentCutoff))
      .take(BATCH);
    let used = await deleteAll(ctx, sent.map((n) => n._id));
    for (const status of ["pending", "sending", "failed", "skipped"] as const) {
      if (used >= BATCH) break;
      const old = await ctx.db
        .query("notifications_outbox")
        .withIndex("by_status_due_at", (q) => q.eq("status", status).lt("due_at", dueCutoff))
        .take(BATCH - used);
      used += await deleteAll(ctx, old.map((n) => n._id));
    }
    if (used >= BATCH) await ctx.scheduler.runAfter(0, internal.maintenance.cleanupOutbox, {});
  },
});

/** New in Convex: web reminder records a week past their time, after which none can repeat. */
export const purgeWebReminders = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db
      .query("web_reminder_deliveries")
      .withIndex("by_fire_at", (q) => q.lt("fire_at", ago(7 * DAY_MS)))
      .take(BATCH);
    if ((await deleteAll(ctx, old.map((r) => r._id))) >= BATCH) {
      await ctx.scheduler.runAfter(0, internal.maintenance.purgeWebReminders, {});
    }
  },
});

/** New in Convex: ended Clerk sessions a day after the end, long past their last token's minute. */
export const purgeEndedSessions = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db
      .query("ended_clerk_sessions")
      .withIndex("by_ended_at", (q) => q.lt("ended_at", ago(DAY_MS)))
      .take(BATCH);
    if ((await deleteAll(ctx, old.map((r) => r._id))) >= BATCH) {
      await ctx.scheduler.runAfter(0, internal.maintenance.purgeEndedSessions, {});
    }
  },
});

/** New in Convex: closed Live Activity deliveries 30 days after their last update. Open ones stay. */
export const purgeLiveActivityDeliveries = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = ago(30 * DAY_MS);
    let used = 0;
    for (const status of ["ended", "failed"] as const) {
      const old = await ctx.db
        .query("live_activity_deliveries")
        .withIndex("by_status_updated_at", (q) => q.eq("status", status).lt("updated_at", cutoff))
        .take(BATCH - used);
      used += await deleteAll(ctx, old.map((r) => r._id));
      if (used >= BATCH) break;
    }
    if (used >= BATCH) await ctx.scheduler.runAfter(0, internal.maintenance.purgeLiveActivityDeliveries, {});
  },
});

/** purge-auth-diagnostic-events: older than 90 days. */
export const purgeDiagnostics = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db
      .query("auth_diagnostic_events")
      .withIndex("by_occurred_at", (q) => q.lt("occurred_at", ago(90 * DAY_MS)))
      .take(BATCH);
    if ((await deleteAll(ctx, old.map((r) => r._id))) >= BATCH) {
      await ctx.scheduler.runAfter(0, internal.maintenance.purgeDiagnostics, {});
    }
  },
});

const isEmail = (value: unknown): value is string => typeof value === "string" && value.includes("@");

/**
 * New in Convex: the email of a deleted account leaves both admin logs once the entry is 90 days old, the
 * limit the privacy policy names. The deletion writes the last entry about an account, so none keeps the
 * email longer than that. The rest of the entry stays, with its time, action and random account id.
 *
 * ponytail: reads every entry past 90 days each night. The logs had 203 rows in December 2026. Keep a
 * cursor when they grow past a few thousand.
 */
export const clearDeletedEmails = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = ago(90 * DAY_MS);
    const known = new Map<string, boolean>();
    // Entries from before Convex lost the id of a deleted account, so the email itself is looked up.
    const isGone = async (id: unknown, email: string) => {
      const key = typeof id === "string" ? id : email.toLowerCase();
      const cached = known.get(key);
      if (cached !== undefined) return cached;
      const user =
        typeof id === "string"
          ? await ctx.db.query("users").withIndex("by_uuid", (q) => q.eq("id", id)).first()
          : await ctx.db.query("users").withIndex("by_email", (q) => q.eq("email", key)).first();
      known.set(key, user === null);
      return user === null;
    };
    /** `metadata` without the emails of deleted accounts, or undefined when it holds none. */
    const cleaned = async (metadata: unknown, targetId: string | undefined) => {
      // Entries copied from Postgres hold some metadata as JSON text.
      const isText = typeof metadata === "string";
      const fields = { ...((isText ? JSON.parse(metadata) : (metadata ?? {})) as Record<string, unknown>) };
      let found = false;
      for (const [key, value] of Object.entries(fields)) {
        if (!key.endsWith("_email") || !isEmail(value)) continue;
        const id = fields[key.replace(/_email$/, "_id")] ?? (key === "target_email" ? targetId : undefined);
        if (!(await isGone(id, value))) continue;
        delete fields[key];
        found = true;
      }
      return found ? (isText ? JSON.stringify(fields) : fields) : undefined;
    };

    let cleared = 0;
    for await (const entry of ctx.db.query("admin_audit_log").withIndex("by_created_at", (q) => q.lt("created_at", cutoff))) {
      // Someone who deleted their account and signed up again has a live account with the same email.
      const deletedSelf = entry.action === "user_deleted_self";
      const target = isEmail(entry.target_email) && (deletedSelf || (await isGone(entry.target_user_id, entry.target_email)));
      const admin = isEmail(entry.admin_email) && (deletedSelf || (await isGone(entry.admin_id, entry.admin_email)));
      const metadata = await cleaned(entry.metadata, entry.target_user_id);
      if (!target && !admin && metadata === undefined) continue;
      await ctx.db.patch(entry._id, {
        ...(target ? { target_email: undefined } : {}),
        ...(admin ? { admin_email: "unknown" } : {}),
        ...(metadata === undefined ? {} : { metadata }),
      });
      cleared++;
    }
    for await (const entry of ctx.db.query("impersonation_audit_log").withIndex("by_created_at", (q) => q.lt("created_at", cutoff))) {
      const metadata = await cleaned(entry.metadata, entry.target_user_id);
      if (metadata === undefined) continue;
      await ctx.db.patch(entry._id, { metadata });
      cleared++;
    }
    return cleared;
  },
});

/** purge-app-activity-hours: older than 32 days. */
export const purgeActivityHours = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db
      .query("app_activity_hours")
      .withIndex("by_hour_user", (q) => q.lt("hour", ago(32 * DAY_MS)))
      .take(BATCH);
    if ((await deleteAll(ctx, old.map((r) => r._id))) >= BATCH) {
      await ctx.scheduler.runAfter(0, internal.maintenance.purgeActivityHours, {});
    }
  },
});

/**
 * New in Convex: typing rows the app stopped refreshing, images uploaded but never sent,
 * and web upload intents, which are used or expired after an hour.
 */
export const purgeStaleMessagingRows = internalMutation({
  args: {},
  handler: async (ctx) => {
    const typing = await ctx.db
      .query("typing_indicators")
      .withIndex("by_updated_at", (q) => q.lt("updated_at", ago(60 * 60_000)))
      .take(BATCH);
    await deleteAll(ctx, typing.map((t) => t._id));
    const uploads = await ctx.db
      .query("attachment_uploads")
      .withIndex("by_created_at", (q) => q.lt("created_at", ago(DAY_MS)))
      .take(BATCH);
    for (const u of uploads) {
      await ctx.storage.delete(u.storage_id);
      await ctx.db.delete(u._id);
    }
    const intents = await ctx.db
      .query("upload_intents")
      .withIndex("by_created_at", (q) => q.lt("created_at", ago(INTENT_RETENTION_MS)))
      .take(BATCH);
    await deleteAll(ctx, intents.map((i) => i._id));
    if (typing.length >= BATCH || uploads.length >= BATCH || intents.length >= BATCH) {
      await ctx.scheduler.runAfter(0, internal.maintenance.purgeStaleMessagingRows, {});
    }
  },
});

/**
 * Files uploaded through a web upload URL that never reached a record step. The sweep
 * covers files from the first web upload URL up to a day ago and remembers how far it
 * got, so a missed run is made up on the next one. Files from before web uploads, and
 * uploads still in flight, are never touched.
 */
export const purgeOrphanFiles = internalMutation({
  // The next run of a sweep starts after the last file it checked and keeps the first run's end.
  args: { after: v.optional(v.number()), before: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const progress = await ctx.db.query("upload_sweep").first();
    if (progress === null) return;
    const before = args.before ?? Date.now() - DAY_MS;
    const files = await ctx.db.system
      .query("_storage")
      .withIndex("by_creation_time", (q) =>
        (args.after === undefined ? q.gte("_creationTime", progress.swept_through) : q.gt("_creationTime", args.after)).lt("_creationTime", before),
      )
      .take(FILE_BATCH);
    for (const file of files) {
      if (!(await isReferenced(ctx, file._id))) await ctx.storage.delete(file._id);
    }
    if (files.length >= FILE_BATCH) {
      await ctx.scheduler.runAfter(0, internal.maintenance.purgeOrphanFiles, { after: files[files.length - 1]._creationTime, before });
    } else {
      await ctx.db.patch(progress._id, { swept_through: Math.max(progress.swept_through, before) });
    }
  },
});
