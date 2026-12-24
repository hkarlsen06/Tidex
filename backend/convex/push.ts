import { v, type Infer } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type ActionCtx, type QueryCtx } from "./_generated/server";
import { userByUuid } from "./lib/auth";
import { blockedCounterpartIds, canAccessThread, counterpartOf, pairBlocked } from "./lib/messaging";
import { notificationPresentation } from "./lib/notificationPresentation";
import { isNorwegian, sender, threadMessageFields } from "./lib/notify";
import { forgetDeadToken } from "./lib/pushDevices";
import { senderIconUrl, sendWebPush, topicFor, vapidFromEnv, type WebPushMessage, type WebPushOptions, type WebPushOutcome } from "./lib/webPush";
import { webRouteForPush } from "./lib/webRoutes";
import { recordWebPushResults, sendableSubscriptions, webPushResult } from "./webPush";

// Port of the send-push-notifications edge function, for APNs, plus Web Push to the
// recipient's browsers (web_push_subscriptions). Every active device has an APNs token.
// The 13 FCM-only rows were last seen in January 2026, from app versions that used
// Firebase. This must run in the default Convex runtime: APNs needs HTTP/2, and fetch in
// the Node runtime can't speak it.

const BATCH_SIZE = 50;
const MAX_ATTEMPTS = 10;
const STALE_CLAIM_MS = 15 * 60_000;
const MAX_CONCURRENCY = 8;
const FETCH_TIMEOUT_MS = 15_000;

type Outbox = Doc<"notifications_outbox">;
type Payload = Record<string, unknown>;
type ApnsEnvironment = "production" | "sandbox";

// ---------- Claiming and recording (mutations) ----------

/** claim_outbox_notifications: resets stuck claims, then claims a batch of due rows. */
export const claim = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = new Date();
    const staleBefore = new Date(now.getTime() - STALE_CLAIM_MS).toISOString();
    for (const n of await ctx.db
      .query("notifications_outbox")
      .withIndex("by_status_due_at", (q) => q.eq("status", "sending"))
      .collect()) {
      if (n.claimed_at === undefined || n.claimed_at >= staleBefore) continue;
      const attempts = n.attempts + 1;
      const gaveUp = attempts >= MAX_ATTEMPTS;
      await ctx.db.patch(n._id, {
        status: gaveUp ? "failed" : "pending",
        claimed_at: undefined,
        attempts,
        error_message: gaveUp ? "Max retry attempts exceeded" : n.error_message,
      });
    }
    // Rows out of attempts are failed on the way past, so they can't fill every batch.
    // Every row a round reads leaves "pending", so the next round reads new rows.
    const claimed: Outbox[] = [];
    while (claimed.length < BATCH_SIZE) {
      const due = await ctx.db
        .query("notifications_outbox")
        .withIndex("by_status_due_at", (q) => q.eq("status", "pending").lte("due_at", now.toISOString()))
        .take(BATCH_SIZE - claimed.length);
      if (due.length === 0) break;
      for (const n of due) {
        if (n.attempts >= MAX_ATTEMPTS) {
          await ctx.db.patch(n._id, { status: "failed", error_message: "Max retry attempts exceeded" });
        } else {
          await ctx.db.patch(n._id, { status: "sending", claimed_at: now.toISOString() });
          claimed.push(n);
        }
      }
    }
    return claimed.map((n) => ({ ...n, status: "sending" as const, claimed_at: now.toISOString() }));
  },
});

/**
 * Whether the recipient may still get this push. Access, blocks, mutes and preferences
 * can change between queueing and sending, for example during a shift batch's 90 seconds.
 */
async function stillEligible(ctx: QueryCtx, n: Outbox) {
  if (n.notification_type === "thread_typing" && Date.now() - Date.parse(n.created_at) >= 60_000) return false;
  const d = (n.data_payload ?? {}) as Payload;
  const prefsAllowShared = async () =>
    (
      await ctx.db
        .query("notification_preferences")
        .withIndex("by_user_revision", (q) => q.eq("user_id", n.recipient_id))
        .unique()
    )?.shared_shifts_enabled !== false;
  const share = (owner: string, viewer: string) =>
    ctx.db
      .query("shift_shares")
      .withIndex("by_owner_viewer", (q) => q.eq("owner_id", owner).eq("viewer_id", viewer))
      .unique();
  switch (n.notification_type) {
    case "thread_message":
    case "thread_typing":
    case "thread_reaction":
    case "thread_screenshot": {
      const threadId = typeof d.thread_id === "string" ? d.thread_id : n.thread_id;
      if (threadId === undefined || !(await canAccessThread(ctx, threadId, n.recipient_id))) return false;
      if (n.notification_type === "thread_screenshot") return true;
      const state = await ctx.db
        .query("thread_user_state")
        .withIndex("by_thread_user", (q) => q.eq("thread_id", threadId).eq("user_id", n.recipient_id))
        .unique();
      return !state?.muted;
    }
    case "shared_shift_added": {
      if (n.owner_id === undefined || !(await prefsAllowShared())) return false;
      const s = await share(n.owner_id, n.recipient_id);
      return s !== null && !s.hidden && !s.muted && !s.owner_muted && !(await pairBlocked(ctx, n.owner_id, n.recipient_id));
    }
    case "share_started": {
      if (n.owner_id === undefined || !(await prefsAllowShared())) return false;
      const s = await share(n.owner_id, n.recipient_id);
      return s !== null && !(await pairBlocked(ctx, n.owner_id, n.recipient_id));
    }
    case "shifts_screenshotted":
      return n.owner_id !== undefined && !(await pairBlocked(ctx, n.owner_id, n.recipient_id));
    case "feedback_submitted":
    case "abuse_report_submitted":
      return (await userByUuid(ctx, n.recipient_id))?.role === "admin";
    default:
      return true;
  }
}

/**
 * What a chat push announces now. Its row was queued for one message and rewritten for each
 * newer one while it waited, and any of them may have been deleted or edited since. The newest
 * one left is announced with its current text, and null means none is left. Undefined leaves
 * the push as queued, when its rows name no message that still exists.
 */
async function currentThreadMessage(ctx: QueryCtx, rows: Outbox[], recipient: Doc<"users"> | null) {
  const newestRow = rows.reduce((a, b) => (newer(b, a) ? b : a));
  const threadId = newestRow.thread_id ?? str(data(newestRow).thread_id);
  if (threadId === null) return undefined;
  // The key names the message a row was queued for, and the payload the newest one it took on.
  const ids = new Set(rows.flatMap((n) => [n.idempotency_key.split(":")[1], str(data(n).message_id)]));
  const named = (
    await Promise.all(
      [...ids].map((id) =>
        id == null
          ? null
          : ctx.db
              .query("messages")
              .withIndex("by_uuid", (q) => q.eq("id", id))
              .unique(),
      ),
    )
  ).filter((m): m is Doc<"messages"> => m !== null && m.thread_id === threadId);
  if (named.length === 0) return undefined;
  // A thread's order is by time and then id, which decides between messages of one millisecond.
  const before = (a: Doc<"messages">, b: Doc<"messages">) =>
    a.created_at < b.created_at || (a.created_at === b.created_at && a.id < b.id);
  const oldest = named.reduce((a, b) => (before(b, a) ? b : a));
  const newest = named.reduce((a, b) => (before(a, b) ? b : a));
  let message: Doc<"messages"> | null = null;
  for await (const m of ctx.db
    .query("messages")
    .withIndex("by_thread_created_at", (q) =>
      q.eq("thread_id", threadId).gte("created_at", oldest.created_at).lte("created_at", newest.created_at),
    )
    .order("desc")
    .filter((q) =>
      q.and(
        q.eq(q.field("deleted_at"), undefined),
        q.eq(q.field("message_type"), "user"),
        q.neq(q.field("sender_user_id"), newestRow.recipient_id),
      ),
    )) {
    if (before(m, oldest) || before(newest, m)) continue;
    message = m;
    break;
  }
  if (message === null) return null;
  const [from, state] = await Promise.all([
    sender(ctx, message.sender_user_id),
    ctx.db
      .query("thread_user_state")
      .withIndex("by_thread_user", (q) => q.eq("thread_id", threadId).eq("user_id", newestRow.recipient_id))
      .unique(),
  ]);
  const kind = str(data(newestRow).thread_kind) ?? "direct";
  return threadMessageFields(message, kind, from, state?.unread_count ?? 0, isNorwegian(recipient?.locale));
}

/**
 * Just before sending: the claimed rows still in "sending" (a newer message can
 * supersede a typing push), whether the recipient may still get them, and the
 * recipient's current devices and badge. Devices are read here, not once per batch,
 * because a token can move to another account while earlier pushes are in flight.
 */
export const deliverable = internalQuery({
  args: { ids: v.array(v.string()), recipient_id: v.string(), web: v.optional(v.boolean()) },
  handler: async (ctx, { ids, recipient_id, web }) => {
    const [rawRows, rawDevices, webSubscriptions, recipient] = await Promise.all([
      Promise.all(
        ids.map((id) =>
          ctx.db
            .query("notifications_outbox")
            .withIndex("by_uuid", (q) => q.eq("id", id))
            .unique(),
        ),
      ),
      ctx.db
        .query("push_devices")
        .withIndex("by_user", (q) => q.eq("user_id", recipient_id))
        .collect(),
      web === true ? sendableSubscriptions(ctx, recipient_id) : Promise.resolve([]),
      userByUuid(ctx, recipient_id),
    ]);
    const rows = rawRows.filter((n): n is Outbox => n !== null && n.status === "sending");
    // A ban doesn't remove the user's devices, so their pushes stop here.
    const allowed = rows.length > 0 && recipient?.banned_at === undefined && (await stillEligible(ctx, rows[0]!));
    const threadMessage =
      allowed && rows[0]!.notification_type === "thread_message" ? await currentThreadMessage(ctx, rows, recipient) : undefined;
    const eligible = allowed && threadMessage !== null;
    const devices = rawDevices.map((d) => ({
      id: d.id,
      apns_token: d.apns_token ?? null,
      apns_environment: d.apns_environment ?? null,
    }));
    return {
      rows,
      eligible,
      devices,
      web_subscriptions: webSubscriptions,
      badge: eligible ? await unreadDirectCount(ctx, recipient_id) : 0,
      thread_message: threadMessage,
    };
  },
});

async function unreadDirectCount(ctx: QueryCtx, userId: string) {
  const [memberships, states, blockedIds] = await Promise.all([
    ctx.db
      .query("thread_memberships")
      .withIndex("by_user_revision", (q) => q.eq("user_id", userId))
      .collect(),
    ctx.db
      .query("thread_user_state")
      .withIndex("by_user_revision", (q) => q.eq("user_id", userId))
      .collect(),
    blockedCounterpartIds(ctx, userId),
  ]);
  const unreadByThread = new Map<string, number>();
  for (const s of states) {
    if (s.unread_count > 0) unreadByThread.set(s.thread_id, s.unread_count);
  }
  const activeUnread = memberships.filter((m) => m.status === "active" && (unreadByThread.get(m.thread_id) ?? 0) > 0);
  if (activeUnread.length === 0) return 0;
  const counts = await Promise.all(
    activeUnread.map(async (m) => {
      const [thread, other] = await Promise.all([
        ctx.db
          .query("threads")
          .withIndex("by_uuid", (q) => q.eq("id", m.thread_id))
          .unique(),
        counterpartOf(ctx, m.thread_id, userId),
      ]);
      if (thread?.kind !== "direct") return 0;
      if (other !== null && blockedIds.has(other)) return 0;
      return unreadByThread.get(m.thread_id) ?? 0;
    }),
  );
  return counts.reduce((sum, n) => sum + n, 0);
}

const statusUpdate = v.object({
  ids: v.array(v.string()),
  status: v.union(v.literal("sent"), v.literal("failed"), v.literal("skipped"), v.literal("pending")),
  attempts: v.optional(v.number()),
  retry_destinations: v.optional(v.array(v.string())),
  error_message: v.optional(v.string()),
  // What a chat push announced, when the sender built it again from the messages left. Saved on
  // the row, so deleting that message later finds the notification to take back.
  announced: v.optional(v.object({ owner_id: v.string(), title: v.string(), body: v.string(), data_payload: v.any() })),
});

/** Records a batch's results, clears dead tokens and finishes admin broadcasts. */
export const record = internalMutation({
  args: {
    updates: v.array(statusUpdate),
    // The APNs tokens that failed as dead, with the row each was read from.
    dead_tokens: v.optional(v.array(v.object({ device_id: v.string(), apns_token: v.string() }))),
    // A run that started before dead_tokens existed sends ids alone. With no token to compare,
    // they are left for the next send to report.
    dead_token_device_ids: v.optional(v.array(v.string())),
    environments: v.array(v.object({ device_id: v.string(), environment: v.union(v.literal("production"), v.literal("sandbox")) })),
    web_results: v.optional(v.array(webPushResult)),
  },
  handler: async (ctx, args) => {
    const now = new Date().toISOString();
    const broadcasts = new Set<string>();
    const updatePairs = args.updates.flatMap((u) => u.ids.map((id) => ({ id, u })));
    // One at a time and before the reads below: a batch can report a device twice, and a
    // deleted row must not be patched with its environment.
    for (const { device_id, apns_token } of args.dead_tokens ?? []) {
      await forgetDeadToken(ctx, device_id, "apns_token", apns_token);
    }
    const [outboxRows, envDevices] = await Promise.all([
      Promise.all(
        updatePairs.map(({ id }) =>
          ctx.db
            .query("notifications_outbox")
            .withIndex("by_uuid", (q) => q.eq("id", id))
            .unique(),
        ),
      ),
      Promise.all(
        args.environments.map(({ device_id }) =>
          ctx.db
            .query("push_devices")
            .withIndex("by_uuid", (q) => q.eq("id", device_id))
            .unique(),
        ),
      ),
    ]);
    await Promise.all([
      ...updatePairs.map(({ u }, i) => {
        const n = outboxRows[i]!;
        // A message can mark a typing push skipped while it is in flight. Keep that.
        if (n === null || n.status !== "sending") return;
        if (n.broadcast_id !== undefined) broadcasts.add(n.broadcast_id);
        return ctx.db.patch(n._id, {
          ...u.announced,
          status: u.status,
          attempts: u.attempts ?? n.attempts,
          error_message: u.error_message,
          retry_destinations: u.status === "pending" ? u.retry_destinations ?? n.retry_destinations : undefined,
          ...(u.status === "pending"
            ? {
                claimed_at: undefined,
                due_at: new Date(Date.parse(now) + Math.min(300_000, 15_000 * 2 ** ((u.attempts ?? 1) - 1)) + Math.floor(Math.random() * 5_000)).toISOString(),
              }
            : { processed_at: now }),
          updated_at: now,
        });
      }),
      ...args.environments.map(({ environment }, i) => {
        const d = envDevices[i]!;
        return d !== null && d.apns_environment !== environment
          ? ctx.db.patch(d._id, { apns_environment: environment })
          : undefined;
      }),
      recordWebPushResults(ctx, args.web_results ?? []),
    ]);
    await Promise.all(
      [...broadcasts].map(async (broadcastId) => {
        const [rows, b] = await Promise.all([
          ctx.db
            .query("notifications_outbox")
            .withIndex("by_broadcast", (q) => q.eq("broadcast_id", broadcastId))
            .collect(),
          ctx.db
            .query("admin_broadcasts")
            .withIndex("by_uuid", (q) => q.eq("id", broadcastId))
            .unique(),
        ]);
        if (rows.some((n) => n.status === "pending" || n.status === "sending")) return;
        const status = rows.some((n) => n.status === "failed") ? "partial_failure" : "complete";
        if (b?.status === "queued") await ctx.db.patch(b._id, { status });
      }),
    );
  },
});

/** Whether due rows are still waiting, so a full batch can schedule the next run. */
export const hasDue = internalQuery({
  args: {},
  handler: async (ctx) =>
    (await ctx.db
      .query("notifications_outbox")
      .withIndex("by_status_due_at", (q) => q.eq("status", "pending").lte("due_at", new Date().toISOString()))
      .first()) !== null,
});

// ---------- Payloads (pure, from the edge function) ----------

const messagePrefetchTypes = new Set(["thread_message", "thread_reaction", "thread_screenshot"]);

const str = (value: unknown) => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);
const data = (n: Outbox) => (n.data_payload ?? {}) as Payload;

function messageCount(n: Outbox) {
  const raw = data(n).message_count;
  const count = typeof raw === "number" ? raw : typeof raw === "string" ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isFinite(count) && count > 0 ? Math.floor(count) : 1;
}

function threadIdOf(n: Outbox) {
  return ["thread_message", "thread_typing", "thread_reaction"].includes(n.notification_type)
    ? str(data(n).thread_id)
    : null;
}

const ownerIdOf = (n: Outbox) => str(n.owner_id) ?? str(data(n).owner_id);

function collapseId(n: Outbox) {
  if (n.notification_type === "shared_shift_added") {
    const owner = ownerIdOf(n);
    return owner === null ? null : `shared-shift:${owner}`;
  }
  const thread = threadIdOf(n);
  if (thread === null) return null;
  if (n.notification_type === "thread_typing") return `thread-typing:${thread}`;
  if (n.notification_type === "thread_reaction") return `thread-reaction:${thread}`;
  if (n.notification_type !== "thread_message" || messageCount(n) < 4) return null;
  return `thread-message:${thread}`;
}

const newer = (a: Outbox, b: Outbox) => a.created_at > b.created_at || (a.created_at === b.created_at && a.id > b.id);

type Job = { rows: Outbox[]; notification: Outbox };

/** Rows for the same recipient, type and thread go out as one push, the newest. */
export function coalesce(rows: Outbox[]): Job[] {
  const jobs = new Map<string, Job>();
  for (const n of rows) {
    const thread = threadIdOf(n);
    // A new message still goes to everyone, even when an earlier one is due for a partial retry.
    const key = thread === null ? n.id : JSON.stringify([n.notification_type, n.recipient_id, thread, n.retry_destinations]);
    const job = jobs.get(key);
    if (job === undefined) jobs.set(key, { rows: [n], notification: n });
    else {
      job.rows.push(n);
      if (newer(n, job.notification)) job.notification = n;
    }
  }
  return [...jobs.values()].map((job) => {
    if (job.rows.length === 1 || job.notification.notification_type !== "thread_message") return job;
    const count = Math.max(...job.rows.map(messageCount));
    return { rows: job.rows, notification: { ...job.notification, data_payload: { ...data(job.notification), message_count: count } } };
  });
}

function apsPayload(n: Outbox, badge: number): Payload {
  const aps: Payload = { alert: { title: n.title, body: n.body }, badge: Math.max(0, badge) };
  if (n.notification_type !== "shared_shift_added") aps.sound = "tidex_notification.caf";
  // The extension restores this presentation only for the account named by recipient_user_id.
  aps["mutable-content"] = 1;
  const thread = threadIdOf(n);
  if (thread !== null) {
    if (n.notification_type === "thread_message") aps.category = "THREAD_MESSAGE";
    aps["thread-id"] = thread;
    aps["target-content-id"] = `friend-chat:${thread}`;
    aps["interruption-level"] = "active";
    aps["relevance-score"] =
      n.notification_type === "thread_typing"
        ? 0.8
        : n.notification_type === "thread_reaction"
          ? 0.85
          : messageCount(n) > 1
            ? 0.95
            : 0.9;
    return aps;
  }
  const group = (id: string, score: number) => {
    aps["thread-id"] = id;
    aps["target-content-id"] = id;
    aps["interruption-level"] = "active";
    aps["relevance-score"] = score;
  };
  switch (n.notification_type) {
    case "shared_shift_added": {
      const owner = ownerIdOf(n);
      aps["thread-id"] = owner === null ? "shared-shifts" : `shared-shifts:${owner}`;
      aps["target-content-id"] = owner === null ? "shared-calendar" : `shared-calendar:${owner}`;
      aps["interruption-level"] = "active";
      aps["relevance-score"] = 0.7;
      break;
    }
    case "share_started":
      group("sharing", 0.65);
      break;
    case "feedback_responded":
      group("feedback", 0.55);
      break;
    case "feedback_submitted":
      group("admin-feedback", 0.55);
      break;
    case "abuse_report_submitted":
      group("admin-reports", 0.7);
      break;
    default:
      group(n.notification_type, 0.5);
  }
  return aps;
}

function apnsHeaders(n: Outbox): Record<string, string> {
  const headers: Record<string, string> = { "apns-push-type": "alert", "apns-priority": "10" };
  const id = collapseId(n);
  if (id !== null) headers["apns-collapse-id"] = id;
  const seconds = Math.floor(Date.now() / 1000);
  if (n.notification_type === "thread_typing") headers["apns-expiration"] = String(seconds + 60);
  if (n.notification_type === "shared_shift_added") headers["apns-expiration"] = String(seconds + 86_400);
  return headers;
}

function alertPayload(n: Outbox, badge: number): Payload {
  const visible = Object.fromEntries(Object.entries(data(n)).filter(([k]) => !k.startsWith("_internal_")));
  return { ...visible, ...notificationPresentation(apsPayload(n, badge)), type: n.notification_type, recipient_user_id: n.recipient_id };
}

/** The silent push that lets the app fetch a chat message before the user opens it. */
function prefetch(n: Outbox): { payload: Payload; headers: Record<string, string> } | null {
  if (!messagePrefetchTypes.has(n.notification_type)) return null;
  const thread = str(data(n).thread_id);
  const message = str(data(n).message_id);
  if (thread === null || message === null) return null;
  const payload: Payload = { aps: { "content-available": 1 }, delivery_mode: "prefetch", type: n.notification_type, thread_id: thread, message_id: message };
  const senderId = str(data(n).sender_user_id);
  if (senderId !== null) payload.sender_user_id = senderId;
  const createdAt = str(data(n).message_created_at);
  if (createdAt !== null) payload.message_created_at = createdAt;
  return { payload, headers: { "apns-push-type": "background", "apns-priority": "5", "apns-collapse-id": `friend-prefetch:${thread}` } };
}

/**
 * The silent push that takes a deleted message's notification off the phone. Builds that don't
 * know "withdraw" ignore it, as they do every delivery_mode but "prefetch".
 */
function withdrawal(n: Outbox): { payload: Payload; headers: Record<string, string> } | null {
  if (n.notification_type !== "thread_message_withdrawn") return null;
  const payload: Payload = {
    aps: { "content-available": 1 },
    delivery_mode: "withdraw",
    type: n.notification_type,
    thread_id: str(data(n).thread_id),
    message_id: str(data(n).message_id),
    recipient_user_id: n.recipient_id,
  };
  return { payload, headers: { "apns-push-type": "background", "apns-priority": "5" } };
}

/** Every shift a shared-shift batch holds, or null when its payload doesn't list them all. */
function batchShiftIds(n: Outbox): string[] | null {
  const payload = data(n);
  const changes = payload._internal_changes ?? payload.changes;
  if (!Array.isArray(changes)) return null;
  const ids = [...new Set(changes.flatMap((c) => {
    const id = c !== null && typeof c === "object" ? str((c as Payload).shift_id) : null;
    return id === null ? [] : [id];
  }))];
  return ids.length === 0 || ids.length < (Number(payload.shift_count) || 0) ? null : ids;
}

/** The browser notification: a click opens the route iOS would open, and the badge is the unread count. */
function webMessage(n: Outbox, badge: number): WebPushMessage {
  const visible = Object.fromEntries(Object.entries(data(n)).filter(([k]) => !k.startsWith("_internal_")));
  const messageId = str(visible.message_id);
  const icon = n.notification_type === "thread_message" ? senderIconUrl(visible.sender_avatar_url) : null;
  const shiftIds = n.notification_type === "shared_shift_added" ? batchShiftIds(n) : null;
  return {
    title: n.title,
    body: n.body,
    tag: collapseId(n) ?? `${n.notification_type}:${n.id}`,
    url: webRouteForPush(n.notification_type, visible),
    type: n.notification_type,
    badge: Math.max(0, badge),
    ...(messageId === null ? {} : { message_id: messageId }),
    ...(icon === null ? {} : { icon }),
    ...(shiftIds === null ? {} : { shift_ids: shiftIds }),
  };
}

/** TTL and Topic follow apns-expiration and apns-collapse-id. */
async function webOptions(n: Outbox): Promise<WebPushOptions> {
  const id = collapseId(n);
  return {
    ttl: n.notification_type === "thread_typing" ? 60 : n.notification_type === "shared_shift_added" ? 86_400 : 28 * 86_400,
    urgency: ["thread_message", "thread_reaction", "thread_screenshot"].includes(n.notification_type) ? "high" : "normal",
    topic: id === null ? undefined : await topicFor(id),
  };
}

/**
 * Only 410 and the token-specific 400 reasons prove a token is dead. A token from the
 * other APNs environment also reads as BadDeviceToken, so that only counts on the last
 * environment tried.
 */
export function classifyApnsFailure(status: number, body: string, lastEnvironment: boolean) {
  let reason: unknown = null;
  try {
    reason = JSON.parse(body)?.reason ?? null;
  } catch {
    // APNs sends JSON, but a proxy error page may not be.
  }
  if (reason === "BadDeviceToken" && !lastEnvironment) return "try_next_environment" as const;
  if (status === 410 || (status === 400 && (reason === "BadDeviceToken" || reason === "DeviceTokenNotForTopic"))) {
    return "invalid_token" as const;
  }
  if (status === 429 || status >= 500) return "retryable" as const;
  return "failed" as const;
}

// ---------- APNs ----------

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function pkcs8(pem: string) {
  const base64 = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\s/g, "");
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

export const providerToken = internalQuery({
  args: { key_id: v.string(), team_id: v.string() },
  handler: async (ctx, { key_id, team_id }) => {
    const cached = await ctx.db.query("apns_provider_tokens")
      .withIndex("by_key_team", (q) => q.eq("key_id", key_id).eq("team_id", team_id))
      .unique();
    return cached === null ? null : { token: cached.token, expires_at: cached.expires_at };
  },
});

// Concurrent actions may sign different candidates. Only the first is stored and used.
export const rememberProviderToken = internalMutation({
  args: { key_id: v.string(), team_id: v.string(), token: v.string(), expires_at: v.number() },
  handler: async (ctx, args): Promise<string> => {
    const cached = await ctx.db.query("apns_provider_tokens")
      .withIndex("by_key_team", (q) => q.eq("key_id", args.key_id).eq("team_id", args.team_id))
      .unique();
    if (cached !== null && cached.expires_at > Date.now() + 300_000) return cached.token;
    if (cached === null) await ctx.db.insert("apns_provider_tokens", args);
    else await ctx.db.replace(cached._id, args);
    return args.token;
  },
});

function apnsCredentials(environment: ApnsEnvironment) {
  const pem = (name: string) => (process.env[name] ?? "").replace(/\\n/g, "\n");
  const sandboxKeyId = process.env.APNS_SANDBOX_KEY_ID ?? "";
  const sandboxKey = pem("APNS_SANDBOX_PRIVATE_KEY");
  return environment === "sandbox" && sandboxKeyId && sandboxKey
    ? { keyId: sandboxKeyId, privateKey: sandboxKey }
    : { keyId: process.env.APNS_KEY_ID ?? "", privateKey: pem("APNS_PRIVATE_KEY") };
}

/**
 * Who this deployment may push to, from APNS_RECIPIENTS: "all", or user ids separated by
 * commas for testing on your own phone. Unset sends nothing. The dev deployment and the
 * production rehearsal hold copies of real device tokens while Supabase still sends the real
 * pushes, so keep it unset or a test list there. Cutover night sets "all" on production.
 */
export function allowedRecipients(): "all" | Set<string> {
  const value = process.env.APNS_RECIPIENTS?.trim() ?? "";
  if (value === "all") return "all";
  return new Set(value.split(",").map((id) => id.trim().toLowerCase()).filter((id) => id !== ""));
}

export const mayPush = (allowed: "all" | Set<string>, userId: string) =>
  allowed === "all" || allowed.has(userId.toLowerCase());

export const apnsConfigured = () => Boolean(process.env.APNS_KEY_ID && process.env.APNS_TEAM_ID && process.env.APNS_PRIVATE_KEY);
const sandboxConfigured = () => Boolean(process.env.APNS_SANDBOX_KEY_ID && process.env.APNS_SANDBOX_PRIVATE_KEY);

type TokenCache = Map<ApnsEnvironment, { token: string; expiresAt: number }>;

/** An ES256 provider token. Web Crypto returns the raw r||s signature APNs expects. */
async function apnsToken(ctx: ActionCtx, environment: ApnsEnvironment, tokenCache?: TokenCache): Promise<string> {
  const local = tokenCache?.get(environment);
  if (local !== undefined && local.expiresAt > Date.now() + 300_000) return local.token;
  const { keyId, privateKey } = apnsCredentials(environment);
  const teamId = process.env.APNS_TEAM_ID ?? "";
  const cacheKey = { key_id: keyId, team_id: teamId };
  const cached = await ctx.runQuery(internal.push.providerToken, cacheKey);
  if (cached !== null && cached.expires_at > Date.now() + 300_000) {
    tokenCache?.set(environment, { token: cached.token, expiresAt: cached.expires_at });
    return cached.token;
  }
  const encode = (o: object) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const issuedAt = Math.floor(Date.now() / 1000);
  const input = `${encode({ alg: "ES256", typ: "JWT", kid: keyId })}.${encode({ iss: teamId, iat: issuedAt })}`;
  const key = await crypto.subtle.importKey("pkcs8", pkcs8(privateKey), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(input)));
  if (signature.length !== 64) throw new Error(`Unexpected ECDSA signature length ${signature.length}`);
  const token = `${input}.${b64url(signature)}`;
  const expiresAt = (issuedAt + 3600) * 1000;
  const remembered = await ctx.runMutation(internal.push.rememberProviderToken, {
    ...cacheKey, token, expires_at: expiresAt,
  });
  tokenCache?.set(environment, { token: remembered, expiresAt });
  return remembered;
}

export type SendResult = { success: boolean; invalidToken?: boolean; retryable?: boolean; environment?: ApnsEnvironment };

/** Tries the device's known environment first, then the other one. */
export async function sendToApns(
  ctx: ActionCtx,
  deviceToken: string,
  payload: Payload,
  headers: Record<string, string>,
  preferred: ApnsEnvironment | null,
  tokenCache?: TokenCache,
): Promise<SendResult> {
  const order: ApnsEnvironment[] = preferred === "sandbox" ? ["sandbox", "production"] : ["production", "sandbox"];
  const environments = order.filter((e) => e === "production" || sandboxConfigured());
  for (const [index, environment] of environments.entries()) {
    const host = environment === "sandbox" ? "api.sandbox.push.apple.com" : "api.push.apple.com";
    const response = await fetch(`https://${host}/3/device/${deviceToken}`, {
      method: "POST",
      headers: {
        Authorization: `bearer ${await apnsToken(ctx, environment, tokenCache)}`,
        "apns-topic": process.env.APNS_BUNDLE_ID ?? "no.tidex.app",
        ...headers,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (response.ok) return { success: true, environment };
    const body = await response.text();
    console.error(`APNs ${response.status} via ${host} for token ${deviceToken.slice(0, 20)}...: ${body}`);
    const outcome = classifyApnsFailure(response.status, body, index === environments.length - 1);
    if (outcome === "try_next_environment") continue;
    return { success: false, invalidToken: outcome === "invalid_token", retryable: outcome === "retryable" };
  }
  return { success: false };
}

// ---------- The run ----------

/** One sender pass. Queueing schedules it, and crons.ts runs it every minute as well. */
export const run = internalAction({
  args: {},
  handler: async (ctx) => {
    const apns = apnsConfigured();
    const vapid = vapidFromEnv();
    if (!apns && vapid === null) return { skipped: "APNs is not configured" };
    const allowed = allowedRecipients();
    if (allowed !== "all" && allowed.size === 0) return { skipped: "APNS_RECIPIENTS is not set" };
    const claimed: Outbox[] = await ctx.runMutation(internal.push.claim, {});
    if (claimed.length === 0) return { processed: 0 };
    const jobs = coalesce(claimed);

    const updates: Infer<typeof statusUpdate>[] = [];
    const deadTokens: { device_id: string; apns_token: string }[] = [];
    const environments: { device_id: string; environment: ApnsEnvironment }[] = [];
    const webResults: { id: Id<"web_push_subscriptions">; outcome: WebPushOutcome; auth: string }[] = [];
    const retryOrFail = (rows: Outbox[], error: string) => {
      const attempts = Math.max(0, ...rows.map((r) => r.attempts)) + 1;
      return attempts >= MAX_ATTEMPTS
        ? { ids: rows.map((r) => r.id), status: "failed" as const, attempts, error_message: error }
        : { ids: rows.map((r) => r.id), status: "pending" as const, attempts, error_message: error };
    };

    const tokenCache: TokenCache = new Map();
    let next = 0;
    const worker = async () => {
      while (next < jobs.length) {
        const job = jobs[next++]!;
        try {
          const now = await ctx.runQuery(internal.push.deliverable, {
            ids: job.rows.map((r) => r.id),
            recipient_id: job.notification.recipient_id,
            ...(vapid === null ? {} : { web: true }),
          });
          const current = coalesce(now.rows)[0];
          if (current === undefined) continue;
          const ids = current.rows.map((r) => r.id);
          const n: Outbox = now.thread_message == null ? current.notification : { ...current.notification, ...now.thread_message };
          if (!mayPush(allowed, n.recipient_id)) {
            updates.push({ ids, status: "skipped", error_message: "Recipient is not in APNS_RECIPIENTS" });
            continue;
          }
          if (now.thread_message === null) {
            updates.push({ ids, status: "skipped", error_message: "The message was deleted before delivery" });
            continue;
          }
          if (!now.eligible) {
            updates.push({ ids, status: "skipped", error_message: "Recipient can no longer receive this push" });
            continue;
          }
          const internalChanges = data(n)._internal_changes;
          if (n.notification_type === "shared_shift_added" && Array.isArray(internalChanges) && internalChanges.length === 0) {
            updates.push({ ids, status: "skipped", error_message: "No shared shift additions remained before delivery" });
            continue;
          }
          // Only retain opaque row identifiers. Recheck current ownership, eligibility and tokens on every attempt.
          const retry = n.retry_destinations;
          const devices = apns ? now.devices.filter((d) => !retry || retry.includes(`apns:${d.id}`)) : [];
          // A browser can't take a notification back without showing another, so it gets none.
          const withdrawn = withdrawal(n);
          const browsers =
            vapid === null || withdrawn !== null ? [] : now.web_subscriptions.filter((b) => !retry || retry.includes(`web:${b.id}`));
          if (devices.length === 0 && browsers.length === 0) {
            updates.push({ ids, status: "skipped" });
            continue;
          }
          const announced = now.thread_message == null ? {} : { announced: now.thread_message };
          const web = browsers.length === 0 ? null : { message: webMessage(n, now.badge), options: await webOptions(n) };
          const results = await Promise.all([
            ...devices.map(async (device): Promise<SendResult> => {
              if (device.apns_token === null) return { success: false };
              // A transport error on one device must not undo another device's delivery.
              let result: SendResult;
              try {
                result = await sendToApns(
                  ctx,
                  device.apns_token,
                  withdrawn?.payload ?? alertPayload(n, now.badge),
                  withdrawn?.headers ?? apnsHeaders(n),
                  device.apns_environment,
                  tokenCache,
                );
              } catch (error) {
                console.error(`[Push] APNs request failed for ${n.id} on device ${device.id}:`, error);
                return { success: false, retryable: true };
              }
              if (result.invalidToken) deadTokens.push({ device_id: device.id, apns_token: device.apns_token });
              if (result.environment !== undefined) environments.push({ device_id: device.id, environment: result.environment });
              const silent = result.success ? prefetch(n) : null;
              if (silent !== null) {
                // The alert is delivered. A failed prefetch only costs the app a fetch.
                try {
                  const prefetched = await sendToApns(ctx, device.apns_token, silent.payload, silent.headers, result.environment ?? device.apns_environment, tokenCache);
                  if (!prefetched.success) console.warn(`[Push] Prefetch failed for ${n.id} on device ${device.id}`);
                } catch (error) {
                  console.warn(`[Push] Prefetch failed for ${n.id} on device ${device.id}:`, error);
                }
              }
              return result;
            }),
            ...browsers.map(async (browser): Promise<SendResult> => {
              let outcome: WebPushOutcome;
              try {
                outcome = await sendWebPush(browser, web!.message, web!.options, vapid!);
              } catch (error) {
                console.error(`[Push] Web push failed for ${n.id} on subscription ${browser.id}:`, error);
                outcome = "retryable";
              }
              webResults.push({ id: browser.id, outcome, auth: browser.auth });
              return { success: outcome === "sent", retryable: outcome === "retryable" };
            }),
          ]);
          const destinations = [...devices.map((d) => `apns:${d.id}`), ...browsers.map((b) => `web:${b.id}`)];
          const missed = destinations.filter((_, i) => results[i]!.retryable && !results[i]!.success);
          if (missed.length > 0) {
            const update = retryOrFail(current.rows, `${missed.length} push destinations unavailable`);
            updates.push({ ...update, retry_destinations: missed.sort(), ...announced });
          } else if (results.some((r) => r.success)) {
            updates.push({ ids, status: "sent", ...announced });
          } else {
            updates.push({ ids, status: "failed", error_message: "All devices failed" });
          }
        } catch (error) {
          console.error(`Error processing notification ${job.notification.id}:`, error);
          updates.push(retryOrFail(job.rows, error instanceof Error ? error.message : "Unknown error"));
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENCY, jobs.length) }, worker));

    await ctx.runMutation(internal.push.record, {
      updates,
      dead_tokens: deadTokens,
      environments,
      ...(webResults.length === 0 ? {} : { web_results: webResults }),
    });
    if (claimed.length === BATCH_SIZE && (await ctx.runQuery(internal.push.hasDue, {}))) {
      await ctx.scheduler.runAfter(0, internal.push.run, {});
    }
    return { claimed: claimed.length, jobs: jobs.length };
  },
});
