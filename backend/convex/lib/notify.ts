import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { userByUuid } from "./auth";
import { blockedCounterpartIds, displayNameOf } from "./messaging";

// Pushes waiting in notifications_outbox. Each function here ports one Postgres
// trigger or RPC that queued a push, with the same titles, bodies, payloads and
// idempotency keys. push.ts sends them. Queueing schedules the sender for when the
// row is due, and a cron every minute catches anything a schedule missed.

export const isNorwegian = (locale: string | undefined) => /^(no|nb|nn)([-_]|$)/i.test(locale ?? "en");

/** The name and avatar a push shows for a user, as the SQL picked them. */
export async function sender(ctx: QueryCtx, userId: string, preloadedUser?: Doc<"users"> | null) {
  const [user, settings] = await Promise.all([
    preloadedUser !== undefined ? preloadedUser : userByUuid(ctx, userId),
    ctx.db
      .query("user_settings")
      .withIndex("by_user_revision", (q) => q.eq("user_id", userId))
      .unique(),
  ]);
  const picture =
    settings?.profile_picture_storage_id === undefined
      ? null
      : await ctx.storage.getUrl(settings.profile_picture_storage_id);
  return {
    user,
    name: await displayNameOf(ctx, userId, user),
    avatarUrl: picture ?? user?.avatar_url ?? null,
  };
}

async function admins(ctx: MutationCtx) {
  return await ctx.db
    .query("users")
    .withIndex("by_role", (q) => q.eq("role", "admin"))
    .collect();
}

type Push = {
  owner_id?: string;
  recipient_id: string;
  notification_type: string;
  thread_id?: string;
  broadcast_id?: string;
  title: string;
  body: string;
  data_payload: Record<string, unknown>;
  idempotency_key: string;
  due_at?: string;
};

/** Queues a push unless one with the same idempotency key exists, and schedules the sender for it. */
export async function enqueue(ctx: MutationCtx, push: Push) {
  const dueAt = await insertPush(ctx, push);
  if (dueAt !== null) await scheduleSender(ctx, dueAt);
}

/**
 * Queues a push without scheduling the sender, for a caller that queues many and schedules
 * once: a mutation may schedule at most 1,000 functions. Returns the push's due time, or null
 * when one with the same idempotency key exists.
 */
export async function insertPush(ctx: MutationCtx, push: Push): Promise<string | null> {
  const existing = await ctx.db
    .query("notifications_outbox")
    .withIndex("by_idempotency_key", (q) => q.eq("idempotency_key", push.idempotency_key))
    .first();
  if (existing !== null) return null;
  const now = new Date().toISOString();
  const dueAt = push.due_at ?? now;
  await ctx.db.insert("notifications_outbox", {
    id: crypto.randomUUID(),
    ...push,
    status: "pending",
    due_at: dueAt,
    attempts: 0,
    created_at: now,
    updated_at: now,
  });
  return dueAt;
}

export async function scheduleSender(ctx: MutationCtx, dueAt: string) {
  await ctx.scheduler.runAt(new Date(Math.max(Date.parse(dueAt), Date.now())), internal.push.run, {});
}

// ---- Messaging ----

/**
 * What a chat push says about `message`: its text, or the unread count from four up. push.ts
 * builds it again just before sending, because the message can be edited or deleted first.
 */
export function threadMessageFields(
  message: Doc<"messages">,
  threadKind: string,
  from: { name: string; avatarUrl: string | null },
  unreadCount: number,
  no: boolean,
) {
  const preview = (message.body ?? "").replace(/\s+/g, " ").slice(0, 120) || undefined;
  const richKind = (message.metadata?.content?.kind ?? "").trim();
  const count = Math.max(unreadCount, 1);
  const single =
    preview ??
    (richKind === "shift_snapshot"
      ? no
        ? `${from.name} delte en vakt`
        : `${from.name} shared a shift`
      : no
        ? "Sendte et bilde"
        : "Sent a photo");
  return {
    owner_id: message.sender_user_id,
    title: from.name,
    body: count >= 4 ? (no ? `${count} nye meldinger` : `${count} new messages`) : single,
    data_payload: {
      type: "thread_message",
      thread_id: message.thread_id,
      message_id: message.id,
      thread_kind: threadKind,
      sender_user_id: message.sender_user_id,
      sender_name: from.name,
      sender_avatar_url: from.avatarUrl,
      message_count: count,
      message_created_at: message.created_at,
    },
  };
}

/**
 * One recipient's pushes of a type in a thread with one status, optionally only those created
 * since a time. Sent rows stay for over a month, so never read a thread's rows without a status.
 */
const threadPushes = (
  ctx: MutationCtx,
  recipientId: string,
  type: "thread_message" | "thread_typing",
  threadId: string,
  status: Doc<"notifications_outbox">["status"],
  createdSince = "",
) =>
  ctx.db
    .query("notifications_outbox")
    .withIndex("by_recipient_type_thread", (q) =>
      q
        .eq("recipient_id", recipientId)
        .eq("notification_type", type)
        .eq("thread_id", threadId)
        .eq("status", status)
        .gte("created_at", createdSince),
    );

/** queue_thread_message_notification, run after `send` has bumped the unread counts. */
export async function queueThreadMessage(
  ctx: MutationCtx,
  message: Doc<"messages">,
  threadKind: string,
  preloaded?: {
    senderUser?: Doc<"users">;
    members?: Doc<"thread_memberships">[];
    statesByUser?: Map<string, Doc<"thread_user_state">>;
  },
) {
  const [from, members] = await Promise.all([
    sender(ctx, message.sender_user_id, preloaded?.senderUser),
    preloaded?.members !== undefined
      ? preloaded.members
      : ctx.db
          .query("thread_memberships")
          .withIndex("by_thread_user", (q) => q.eq("thread_id", message.thread_id))
          .collect(),
  ]);
  const now = new Date().toISOString();
  const recipients = members.filter((m) => m.status === "active" && m.user_id !== message.sender_user_id);
  await Promise.all(
    recipients.map(async (m) => {
      const state = preloaded?.statesByUser?.has(m.user_id)
        ? preloaded.statesByUser.get(m.user_id)!
        : await ctx.db
            .query("thread_user_state")
            .withIndex("by_thread_user", (q) => q.eq("thread_id", message.thread_id).eq("user_id", m.user_id))
            .unique();
      if (state?.muted) return;
      const [recipientUser, pendingTyping, sendingTyping, pendingRows] = await Promise.all([
        userByUuid(ctx, m.user_id),
        threadPushes(ctx, m.user_id, "thread_typing", message.thread_id, "pending").collect(),
        threadPushes(ctx, m.user_id, "thread_typing", message.thread_id, "sending").collect(),
        threadPushes(ctx, m.user_id, "thread_message", message.thread_id, "pending").collect(),
      ]);
      const no = isNorwegian(recipientUser?.locale);

      // A real message replaces a pending typing push.
      await Promise.all(
        [...pendingTyping, ...sendingTyping].map((typing) =>
          ctx.db.patch(typing._id, {
            status: "skipped",
            error_message: "Superseded by a real thread message",
            processed_at: now,
            updated_at: now,
          }),
        ),
      );

      const fields = threadMessageFields(message, threadKind, from, state?.unread_count ?? 0, no);
      // Only fresh pushes can be combined. Retries may target a subset of devices.
      const pending = pendingRows.filter((n) => n.attempts === 0 && !n.retry_destinations);
      if (pending.length > 0) {
        await Promise.all(pending.map((n) => ctx.db.patch(n._id, { ...fields, due_at: now, updated_at: now })));
        await scheduleSender(ctx, now);
      } else {
        await enqueue(ctx, {
          ...fields,
          recipient_id: m.user_id,
          notification_type: "thread_message",
          thread_id: message.thread_id,
          idempotency_key: `thread_message:${message.id}:${m.user_id}`,
        });
      }
    }),
  );
}

/**
 * After a message is deleted: a silent push to each phone that was sent its notification, so the
 * app takes the text off the lock screen. Best effort, since iOS limits silent pushes and drops
 * them for a force-quit app. Builds before this one ignore the push. A push still waiting is
 * handled in push.ts, which checks the message before it sends.
 */
export async function queueMessageWithdrawal(ctx: MutationCtx, message: Doc<"messages">, recipientIds: string[]) {
  const now = Date.now();
  await Promise.all(
    recipientIds.map(async (recipientId) => {
      const announced = (
        await ctx.db
          .query("notifications_outbox")
          .withIndex("by_recipient_message", (q) => q.eq("recipient_id", recipientId).eq("data_payload.message_id", message.id))
          .collect()
      ).filter(
        (n) =>
          n.notification_type === "thread_message" &&
          n.thread_id === message.thread_id &&
          (n.status === "sent" || n.status === "sending" || (n.status === "pending" && n.attempts > 0)),
      );
      if (announced.length === 0) return;
      // An alert still on its way to Apple has to land first, or nothing is there to remove.
      const inFlight = announced.some((n) => n.status === "sending");
      await enqueue(ctx, {
        owner_id: message.sender_user_id,
        recipient_id: recipientId,
        notification_type: "thread_message_withdrawn",
        thread_id: message.thread_id,
        title: "",
        body: "",
        data_payload: { type: "thread_message_withdrawn", thread_id: message.thread_id, message_id: message.id },
        idempotency_key: `thread_message_withdrawn:${message.id}:${recipientId}`,
        due_at: new Date(now + (inFlight ? 30_000 : 0)).toISOString(),
      });
    }),
  );
}

/** queue_message_reaction_notification. Direct threads only, to the message's sender. */
export async function queueReaction(
  ctx: MutationCtx,
  reaction: Doc<"message_reactions">,
  preloaded?: { message?: Doc<"messages">; senderUser?: Doc<"users"> },
) {
  const message =
    preloaded?.message !== undefined
      ? preloaded.message
      : await ctx.db
          .query("messages")
          .withIndex("by_uuid", (q) => q.eq("id", reaction.message_id))
          .unique();
  if (message === null || message.deleted_at !== undefined || message.sender_user_id === reaction.user_id) return;
  const [thread, member, state] = await Promise.all([
    ctx.db
      .query("threads")
      .withIndex("by_uuid", (q) => q.eq("id", reaction.thread_id))
      .unique(),
    ctx.db
      .query("thread_memberships")
      .withIndex("by_thread_user", (q) => q.eq("thread_id", reaction.thread_id).eq("user_id", message.sender_user_id))
      .unique(),
    ctx.db
      .query("thread_user_state")
      .withIndex("by_thread_user", (q) => q.eq("thread_id", reaction.thread_id).eq("user_id", message.sender_user_id))
      .unique(),
  ]);
  if (thread?.kind !== "direct" || member?.status !== "active" || state?.muted) return;
  const [from, recipientUser] = await Promise.all([
    sender(ctx, reaction.user_id, preloaded?.senderUser),
    userByUuid(ctx, message.sender_user_id),
  ]);
  const no = isNorwegian(recipientUser?.locale);
  const emojiHex = [...new TextEncoder().encode(reaction.emoji)].map((b) => b.toString(16).padStart(2, "0")).join("");
  await enqueue(ctx, {
    owner_id: reaction.user_id,
    recipient_id: message.sender_user_id,
    notification_type: "thread_reaction",
    thread_id: reaction.thread_id,
    title: from.name,
    body: no ? `Reagerte ${reaction.emoji} på meldingen din` : `Reacted ${reaction.emoji} to your message`,
    data_payload: {
      type: "thread_reaction",
      thread_id: reaction.thread_id,
      thread_kind: "direct",
      message_id: reaction.message_id,
      sender_user_id: reaction.user_id,
      sender_name: from.name,
      sender_avatar_url: from.avatarUrl,
      reaction_emoji: reaction.emoji,
      message_created_at: message.created_at,
    },
    idempotency_key: `thread_reaction:${reaction.message_id}:${reaction.user_id}:${reaction.created_at}:${emojiHex}`,
  });
}

/**
 * queue_thread_typing_notification. Pushes "is typing" only when the recipient is
 * caught up, hasn't read in the last 30 seconds, and got no typing push in 2 minutes.
 */
export async function queueTyping(ctx: MutationCtx, threadId: string, senderId: string) {
  const thread = await ctx.db
    .query("threads")
    .withIndex("by_uuid", (q) => q.eq("id", threadId))
    .unique();
  if (thread?.kind !== "direct") return false;
  const recipient = (
    await ctx.db
      .query("thread_memberships")
      .withIndex("by_thread_user", (q) => q.eq("thread_id", threadId))
      .collect()
  ).find((m) => m.status === "active" && m.user_id !== senderId);
  if (recipient === undefined) return false;
  const state = await ctx.db
    .query("thread_user_state")
    .withIndex("by_thread_user", (q) => q.eq("thread_id", threadId).eq("user_id", recipient.user_id))
    .unique();
  const now = Date.now();
  if (state?.muted) return false;
  if (state?.last_read_at !== undefined && Date.parse(state.last_read_at) >= now - 30_000) return false;
  if ((state?.unread_count ?? 0) > 0) return false;
  const since = new Date(now - 120_000).toISOString();
  const recent = await Promise.all([
    threadPushes(ctx, recipient.user_id, "thread_typing", threadId, "pending").first(),
    threadPushes(ctx, recipient.user_id, "thread_typing", threadId, "sending").first(),
    threadPushes(ctx, recipient.user_id, "thread_typing", threadId, "sent", since).first(),
    threadPushes(ctx, recipient.user_id, "thread_typing", threadId, "skipped", since).first(),
  ]);
  if (recent.some((n) => n !== null)) return false;
  const from = await sender(ctx, senderId);
  const no = isNorwegian((await userByUuid(ctx, recipient.user_id))?.locale);
  await enqueue(ctx, {
    owner_id: senderId,
    recipient_id: recipient.user_id,
    notification_type: "thread_typing",
    thread_id: threadId,
    title: from.name,
    body: no ? "skriver..." : "is typing...",
    data_payload: {
      type: "thread_typing",
      thread_id: threadId,
      thread_kind: "direct",
      sender_user_id: senderId,
      sender_name: from.name,
      sender_avatar_url: from.avatarUrl,
    },
    idempotency_key: `thread_typing:${threadId}:${recipient.user_id}:${crypto.randomUUID()}`,
  });
  return true;
}

// ---- Sharing ----

/** queue_share_started_notification. */
export async function queueShareStarted(ctx: MutationCtx, ownerId: string, viewerId: string) {
  const prefs = await ctx.db
    .query("notification_preferences")
    .withIndex("by_user_revision", (q) => q.eq("user_id", viewerId))
    .unique();
  if (prefs?.shared_shifts_enabled === false) return;
  const from = await sender(ctx, ownerId);
  const no = isNorwegian((await userByUuid(ctx, viewerId))?.locale);
  await enqueue(ctx, {
    owner_id: ownerId,
    recipient_id: viewerId,
    notification_type: "share_started",
    title: no ? `${from.name} deler vakter med deg` : `${from.name} is sharing shifts with you`,
    body: no ? `Trykk for å se ${from.name} sine vakter` : `Tap to see ${from.name}'s shifts`,
    data_payload: { type: "share_started", owner_id: ownerId, owner_name: from.name },
    idempotency_key: `share_started:${ownerId}:${viewerId}`,
  });
}

const shiftTemplates: Record<string, [string, string]> = {
  ar: ["أضاف وردية", "أضاف %s ورديات"],
  bg: ["Добави смяна", "Добави %s смени"],
  bn: ["একটি শিফট যোগ করেছেন", "%sটি শিফট যোগ করেছেন"],
  ca: ["Ha afegit un torn", "Ha afegit %s torns"],
  cs: ["Přidal(a) směnu", "Přidal(a) %s směn"],
  da: ["Tilføjede en vagt", "Tilføjede %s vagter"],
  de: ["Hat eine Schicht hinzugefügt", "Hat %s Schichten hinzugefügt"],
  el: ["Πρόσθεσε μια βάρδια", "Πρόσθεσε %s βάρδιες"],
  en: ["Added a shift", "Added %s shifts"],
  es: ["Añadió un turno", "Añadió %s turnos"],
  et: ["Lisas vahetuse", "Lisas %s vahetust"],
  fa: ["یک شیفت اضافه کرد", "%s شیفت اضافه کرد"],
  fi: ["Lisäsi vuoron", "Lisäsi %s vuoroa"],
  fil: ["Nagdagdag ng shift", "Nagdagdag ng %s shift"],
  fr: ["A ajouté un service", "A ajouté %s services"],
  he: ["הוסיף משמרת", "הוסיף %s משמרות"],
  hi: ["एक शिफ्ट जोड़ी", "%s शिफ्ट जोड़ीं"],
  hr: ["Dodao/la je smjenu", "Dodao/la je %s smjena"],
  hu: ["Hozzáadott egy műszakot", "Hozzáadott %s műszakot"],
  id: ["Menambahkan satu shift", "Menambahkan %s shift"],
  is: ["Bætti við vakt", "Bætti við %s vöktum"],
  it: ["Ha aggiunto un turno", "Ha aggiunto %s turni"],
  ja: ["シフトを追加しました", "%s件のシフトを追加しました"],
  ko: ["근무를 추가했습니다", "근무 %s개를 추가했습니다"],
  lt: ["Pridėjo pamainą", "Pridėjo %s pamainas"],
  lv: ["Pievienoja maiņu", "Pievienoja %s maiņas"],
  nb: ["La til en vakt", "La til %s vakter"],
  nl: ["Heeft een dienst toegevoegd", "Heeft %s diensten toegevoegd"],
  nn: ["La til ei vakt", "La til %s vakter"],
  pl: ["Dodał(a) zmianę", "Dodał(a) %s zmian"],
  pt: ["Adicionou um turno", "Adicionou %s turnos"],
  "pt-br": ["Adicionou um turno", "Adicionou %s turnos"],
  ro: ["A adăugat o tură", "A adăugat %s ture"],
  ru: ["Добавил(а) смену", "Добавил(а) %s смен"],
  sk: ["Pridal(a) zmenu", "Pridal(a) %s zmien"],
  sl: ["Dodal(a) je izmeno", "Dodal(a) je %s izmen"],
  sr: ["Dodao/la je smenu", "Dodao/la je %s smena"],
  sv: ["Lade till ett pass", "Lade till %s pass"],
  sw: ["Ameongeza zamu", "Ameongeza zamu %s"],
  ta: ["ஒரு ஷிப்டைச் சேர்த்தார்", "%s ஷிப்ட்களைச் சேர்த்தார்"],
  th: ["เพิ่มกะทำงาน", "เพิ่มกะทำงาน %s กะ"],
  tr: ["Bir vardiya ekledi", "%s vardiya ekledi"],
  uk: ["Додав(ла) зміну", "Додав(ла) %s змін"],
  ur: ["ایک شفٹ شامل کی", "%s شفٹیں شامل کیں"],
  vi: ["Đã thêm một ca làm", "Đã thêm %s ca làm"],
  zh: ["添加了一个班次", "添加了 %s 个班次"],
  "zh-hans": ["添加了一个班次", "添加了 %s 个班次"],
  "zh-hant": ["新增了一個班次", "新增了 %s 個班次"],
};

/** internal.shared_shift_added_notification_body */
export function shiftAddedBody(locale: string | undefined, count: number) {
  const normalized = (locale ?? "en").replaceAll("_", "-").toLowerCase();
  const base = normalized.split("-")[0]!;
  let language = normalized.startsWith("pt-br")
    ? "pt-br"
    : normalized.startsWith("zh-hans")
      ? "zh-hans"
      : normalized.startsWith("zh-hant")
        ? "zh-hant"
        : base === "no"
          ? "nb"
          : base;
  if (!(language in shiftTemplates)) language = "en";
  const [singular, plural] = shiftTemplates[language]!;
  const n = Math.max(count, 1);
  return n === 1 ? singular : plural.replace("%s", String(n));
}

type ShiftChange = { shift_id: string; date: string; op: "added" };
const byDateThenId = (a: ShiftChange, b: ShiftChange) =>
  a.date.localeCompare(b.date) || a.shift_id.localeCompare(b.shift_id);

/** The payload fields that describe the batched shifts, as both shift triggers built them. */
function shiftBatchFields(ownerId: string, changes: ShiftChange[], count: number, extraDates: string[] = []) {
  const display = [...changes].sort(byDateThenId).slice(0, 8);
  const dates = [...new Set([...extraDates, ...changes.map((c) => c.date)])].sort().slice(0, 31);
  return {
    shift_count: count,
    total_change_count: count,
    has_more_changes: count > display.length,
    shift_dates: dates,
    changes: display,
    _internal_changes: changes,
    deeplink: `tidex://sharing?user=${ownerId}&dates=${dates.join(",")}`,
  };
}

/**
 * queue_shift_added_notification. Shifts a user adds within 90 seconds go out as one
 * push per viewer, and each new shift pushes the batch back by 90 seconds. Takes every shift
 * the mutation added, all of one user's: each viewer's batch grows with every shift, so
 * reading and saving it per shift ran imports into Convex's limits.
 */
export async function queueShiftsAdded(ctx: MutationCtx, shifts: Doc<"user_shifts">[]) {
  const added = shifts.filter((s) => s.deleted_at === undefined);
  if (added.length === 0) return;
  const ownerId = added[0]!.user_id;
  const from = await sender(ctx, ownerId);
  const shares = await ctx.db
    .query("shift_shares")
    .withIndex("by_owner_revision", (q) => q.eq("owner_id", ownerId))
    .collect();
  const now = new Date();
  const dueAt = new Date(now.getTime() + 90_000).toISOString();
  const pendingForOwner = (
    await ctx.db
      .query("notifications_outbox")
      .withIndex("by_owner_type_status", (q) =>
        q.eq("owner_id", ownerId).eq("notification_type", "shared_shift_added").eq("status", "pending"),
      )
      .collect()
  ).filter((n) => n.attempts === 0 && !n.retry_destinations && n.due_at > now.toISOString());
  const blockedIds = await blockedCounterpartIds(ctx, ownerId);
  const additions = added.map((s): ShiftChange => ({ shift_id: s.id, date: s.shift_date, op: "added" }));
  let queued = false;
  for (const share of shares) {
    if (
      share.viewer_id === ownerId ||
      blockedIds.has(share.viewer_id) ||
      share.hidden ||
      share.muted ||
      share.owner_muted
    ) {
      continue;
    }
    const prefs = await ctx.db
      .query("notification_preferences")
      .withIndex("by_user_revision", (q) => q.eq("user_id", share.viewer_id))
      .unique();
    if (prefs?.shared_shifts_enabled === false) continue;
    const locale = (await userByUuid(ctx, share.viewer_id))?.locale;
    const existing = pendingForOwner
      .filter((n) => n.recipient_id === share.viewer_id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    const base = {
      type: "shared_shift_added",
      owner_id: ownerId,
      owner_name: from.name,
      sender_user_id: ownerId,
      sender_name: from.name,
      sender_avatar_url: from.avatarUrl,
    };
    if (existing !== undefined) {
      const payload = existing.data_payload as Record<string, unknown>;
      const changes = (payload._internal_changes ?? payload.changes ?? []) as ShiftChange[];
      const before = Math.max(
        Number(payload.total_change_count) || 0,
        Number(payload.shift_count) || 0,
        changes.length,
      );
      const known = new Set(changes.map((c) => c.shift_id));
      const fresh = additions.filter((c) => !known.has(c.shift_id));
      const count = before + fresh.length;
      await ctx.db.patch(existing._id, {
        due_at: dueAt,
        title: from.name,
        body: shiftAddedBody(locale, count),
        data_payload: {
          ...base,
          ...shiftBatchFields(ownerId, [...changes, ...fresh], count, (payload.shift_dates ?? []) as string[]),
        },
        updated_at: now.toISOString(),
      });
      queued = true;
      continue;
    }
    // The first shift names the batch. One whose key is taken was announced before, so the next starts it.
    for (let i = 0; i < additions.length; i++) {
      const changes = additions.slice(i);
      const inserted = await insertPush(ctx, {
        owner_id: ownerId,
        recipient_id: share.viewer_id,
        notification_type: "shared_shift_added",
        due_at: dueAt,
        title: from.name,
        body: shiftAddedBody(locale, changes.length),
        data_payload: { ...base, ...shiftBatchFields(ownerId, changes, changes.length) },
        idempotency_key: `shared_shift_added:${ownerId}:${share.viewer_id}:${changes[0]!.shift_id}`,
      });
      if (inserted === null) continue;
      queued = true;
      break;
    }
  }
  if (queued) await scheduleSender(ctx, dueAt);
}

/** cancel_shift_added_notification_for_deleted_shift: takes one user's deleted shifts out of queued batches. */
export async function cancelShiftsAdded(ctx: MutationCtx, shifts: Doc<"user_shifts">[]) {
  if (shifts.length === 0) return;
  const ownerId = shifts[0]!.user_id;
  const removed = new Set(shifts.map((s) => s.id));
  const now = new Date().toISOString();
  for (const status of ["pending", "sending"] as const) {
    for (const n of await ctx.db
      .query("notifications_outbox")
      .withIndex("by_owner_type_status", (q) =>
        q.eq("owner_id", ownerId).eq("notification_type", "shared_shift_added").eq("status", status),
      )
      .collect()) {
      const payload = n.data_payload as Record<string, unknown>;
      const changes = (payload._internal_changes ?? payload.changes ?? []) as ShiftChange[];
      const remaining = changes.filter((c) => !removed.has(c.shift_id)).sort(byDateThenId);
      if (remaining.length === changes.length) continue;
      if (remaining.length === 0) {
        await ctx.db.patch(n._id, {
          status: "skipped",
          processed_at: now,
          error_message: "All queued shared shift additions were removed before delivery",
          data_payload: {
            ...payload,
            shift_count: 0,
            total_change_count: 0,
            has_more_changes: false,
            shift_dates: [],
            changes: [],
            _internal_changes: [],
          },
          updated_at: now,
        });
        continue;
      }
      const locale = (await userByUuid(ctx, n.recipient_id))?.locale;
      await ctx.db.patch(n._id, {
        body: shiftAddedBody(locale, remaining.length),
        data_payload: { ...payload, ...shiftBatchFields(ownerId, remaining, remaining.length) },
        updated_at: now,
      });
    }
  }
}

/** report_sharing_screenshot and report_thread_screenshot. */
export async function queueScreenshot(
  ctx: MutationCtx,
  screenshotterId: string,
  recipientId: string,
  threadId: string | undefined,
) {
  const from = await sender(ctx, screenshotterId);
  const name = from.user?.name ?? "Someone";
  const no = isNorwegian((await userByUuid(ctx, recipientId))?.locale);
  const type = threadId === undefined ? "shifts_screenshotted" : "thread_screenshot";
  const what = threadId === undefined ? (no ? "vaktene dine" : "your shifts") : no ? "chatten deres" : "your conversation";
  const epoch = Math.floor(Date.now() / 1000);
  await enqueue(ctx, {
    owner_id: screenshotterId,
    recipient_id: recipientId,
    notification_type: type,
    title: name,
    body: no ? `${name} tok et skjermbilde av ${what}` : `${name} took a screenshot of ${what}`,
    data_payload: {
      type,
      ...(threadId === undefined ? {} : { thread_id: threadId }),
      screenshotter_id: screenshotterId,
      screenshotter_name: name,
      sender_user_id: screenshotterId,
      sender_name: name,
      sender_avatar_url: from.avatarUrl,
    },
    idempotency_key:
      threadId === undefined
        ? `screenshot:${screenshotterId}:${recipientId}:${epoch}`
        : `thread_screenshot:${screenshotterId}:${threadId}:${epoch}`,
  });
}

// ---- Admin alerts ----

/** queue_feedback_submitted_notification: tells every admin. */
export async function queueFeedbackSubmitted(ctx: MutationCtx, feedback: Doc<"feedback">) {
  const author = await userByUuid(ctx, feedback.user_id);
  const name = author?.name ?? feedback.user_email;
  const preview = [...feedback.message].slice(0, 100).join("") + ([...feedback.message].length > 100 ? "..." : "");
  for (const admin of await admins(ctx)) {
    await enqueue(ctx, {
      owner_id: feedback.user_id,
      recipient_id: admin.id,
      notification_type: "feedback_submitted",
      title: "Ny tilbakemelding",
      body: `${name}: ${preview}`,
      data_payload: { type: "feedback_submitted", feedback_id: feedback.id, user_name: name, user_email: feedback.user_email },
      idempotency_key: `feedback:${feedback.id}:${admin.id}`,
    });
  }
}

/** queue_feedback_responded_notification, for when an admin first answers. */
export async function queueFeedbackResponded(ctx: MutationCtx, feedback: Doc<"feedback">) {
  if (feedback.response === undefined) return;
  const no = isNorwegian((await userByUuid(ctx, feedback.user_id))?.locale);
  const preview = [...feedback.response].slice(0, 150).join("");
  await enqueue(ctx, {
    owner_id: feedback.responded_by,
    recipient_id: feedback.user_id,
    notification_type: "feedback_responded",
    title: no ? "Svar på tilbakemeldingen din" : "Response to your feedback",
    body: preview,
    data_payload: { type: "feedback_responded", feedback_id: feedback.id, response_preview: preview },
    idempotency_key: `feedback_responded:${feedback.id}`,
  });
}

/**
 * The before-user-created hook's alert, sent when users.linkOrCreate creates a user.
 * Every N+1 sign-up reaches that on the app's first launch, so no Clerk webhook is needed.
 */
export async function queueNewSignup(ctx: MutationCtx, user: Doc<"users">) {
  const provider = user.providers?.[0] ?? "email";
  const lines = [user.name, user.email, provider !== "email" && provider !== "phone" ? `via ${provider}` : undefined].filter(
    (line): line is string => line !== undefined && line !== "",
  );
  for (const admin of await admins(ctx)) {
    await enqueue(ctx, {
      recipient_id: admin.id,
      notification_type: "admin_new_signup",
      title: "New user signed up",
      body: lines.join("\n") || "No contact info provided",
      data_payload: {
        new_user_id: user.id,
        new_user_name: user.name ?? null,
        new_user_email: user.email ?? null,
        new_user_phone: null,
        provider,
      },
      idempotency_key: `new-signup-${user.id}-${admin.id}`,
    });
  }
}

/** queue_abuse_report_notification: tells every admin. */
export async function queueAbuseReport(ctx: MutationCtx, report: Doc<"abuse_reports">) {
  const reporter = await userByUuid(ctx, report.reporter_user_id);
  const name = reporter?.name ?? reporter?.email ?? "Tidex user";
  for (const admin of await admins(ctx)) {
    await enqueue(ctx, {
      owner_id: report.reporter_user_id,
      recipient_id: admin.id,
      notification_type: "abuse_report_submitted",
      title: "Ny misbruksrapport",
      body: `${name} ${report.message_id === undefined ? "reporterte en samtale" : "rapporterte en melding"}`,
      data_payload: {
        type: "abuse_report_submitted",
        report_id: report.id,
        thread_id: report.thread_id,
        message_id: report.message_id ?? null,
        reported_user_id: report.reported_user_id,
        deeplink: `tidex://admin?tab=reports&reportId=${report.id}`,
      },
      idempotency_key: `abuse_report:${report.id}:${admin.id}`,
    });
  }
}

// Hjalmar's account.
const DIAGNOSTIC_ALERT_USER_ID = "032d8c2a-9af6-4777-99f0-24e2c4058bf3";
const DIAGNOSTIC_ALERT_COOLDOWN_MS = 15 * 60_000;
const SESSION_ATTEMPT_MS = 20_000;
const quietDiagnostics = new Set(["initial_session_missing", "user_initiated_sign_out"]);
// The app reports one failed foreground session fetch twice, from getSession and from the
// foreground handler. Either report can arrive first.
const sessionFailureReports = new Set(["session_fetch_failed", "foreground_session_failed"]);

function isTransientBackgroundFailure(event: Doc<"auth_diagnostic_events">) {
  const { metadata } = event;
  if (event.event_type !== "session_fetch_failed" || event.severity !== "warning") return false;
  if (metadata?.app_lifecycle_state !== "background" && metadata?.app_lifecycle_state !== "inactive") return false;
  if (typeof metadata.install_id !== "string" || !metadata.install_id) return false;
  // AuthSessionManagerError covers a missing session and two timeouts. The message is localized.
  return (
    metadata.is_transient_network_error === true ||
    (event.error_kind === "AuthSessionManagerError" && metadata.is_missing_session_error === false)
  );
}

async function hasEarlierBackgroundFailure(ctx: MutationCtx, userId: string, installId: string, now: number) {
  // Concurrent callers can report the same failure throughout one iOS session deadline.
  const recent = ctx.db
    .query("auth_diagnostic_events")
    .withIndex("by_user_occurred_at", (q) =>
      q.eq("user_id", userId)
        .gte("occurred_at", new Date(now - DIAGNOSTIC_ALERT_COOLDOWN_MS).toISOString())
        .lte("occurred_at", new Date(now - SESSION_ATTEMPT_MS).toISOString()),
    )
    .order("desc");
  for await (const prior of recent) {
    if (isTransientBackgroundFailure(prior) && prior.metadata.install_id === installId) return true;
  }
  return false;
}

async function hasOtherReportOfSameFailure(
  ctx: MutationCtx, event: Doc<"auth_diagnostic_events">, userId: string, now: number,
) {
  if (!sessionFailureReports.has(event.event_type)) return false;
  const recent = ctx.db
    .query("auth_diagnostic_events")
    .withIndex("by_user_occurred_at", (q) =>
      q.eq("user_id", userId).gte("occurred_at", new Date(now - SESSION_ATTEMPT_MS).toISOString()),
    )
    .order("desc");
  for await (const prior of recent) {
    if (
      prior.event_type !== event.event_type &&
      sessionFailureReports.has(prior.event_type) &&
      prior.severity === event.severity &&
      // A background retry stays quiet on its first failure, so it can't stand in for this one.
      !isTransientBackgroundFailure(prior) &&
      prior.metadata?.install_id === event.metadata?.install_id &&
      prior.error_kind === event.error_kind &&
      prior.error_message === event.error_message
    ) return true;
  }
  return false;
}

/** queue_auth_diagnostic_notification: pages the developer on warnings and errors. */
export async function queueAuthDiagnostic(ctx: MutationCtx, event: Doc<"auth_diagnostic_events">) {
  const recipient = DIAGNOSTIC_ALERT_USER_ID;
  if (quietDiagnostics.has(event.event_type)) return;
  if (event.event_type === "signed_out_received" && event.metadata?.is_expected_sign_out !== false) return;
  if (event.event_type === "auth_state_changed" && event.auth_event === "signedOut") return;
  if ((event.severity !== "warning" && event.severity !== "error") || event.user_id === undefined) return;
  const now = Date.now();
  if (await hasOtherReportOfSameFailure(ctx, event, event.user_id, now)) return;
  const background = isTransientBackgroundFailure(event);
  if (background && !(await hasEarlierBackgroundFailure(ctx, event.user_id, event.metadata.install_id, now))) return;
  // A background retry must never silence a foreground warning or an error.
  const bucket = Math.floor(now / DIAGNOSTIC_ALERT_COOLDOWN_MS);
  const alertKey = JSON.stringify([
    "auth_diagnostic_event", recipient, event.user_id, event.event_type,
    event.severity, background ? "background_retry" : event.error_kind ?? null, event.auth_event ?? null,
  ]);
  // Check the preceding bucket too, so a burst across a clock boundary stays quiet.
  const previous = await ctx.db
    .query("notifications_outbox")
    .withIndex("by_idempotency_key", (q) => q.eq("idempotency_key", `${alertKey}:${bucket - 1}`))
    .first();
  if (previous !== null && Date.parse(previous.created_at) > now - DIAGNOSTIC_ALERT_COOLDOWN_MS) return;
  let body = `${event.severity} · ${event.user_id}`;
  if (event.app_version !== undefined) body += ` · v${event.app_version}`;
  if (event.error_message !== undefined) body += ` · ${event.error_message.slice(0, 120)}`;
  await enqueue(ctx, {
    owner_id: event.user_id,
    recipient_id: recipient,
    notification_type: "auth_diagnostic_event",
    title: `Tidex auth diagnostic: ${event.event_type}`,
    body,
    data_payload: {
      type: "auth_diagnostic_event",
      diagnostic_event_id: event.id,
      diagnostic_user_id: event.user_id,
      event_type: event.event_type,
      severity: event.severity,
      app_state: event.app_state ?? null,
      auth_event: event.auth_event ?? null,
      app_version: event.app_version ?? null,
      build_number: event.build_number ?? null,
      os_version: event.os_version ?? null,
      device_model: event.device_model ?? null,
      occurred_at: event.occurred_at,
      deeplink: `tidex://admin?tab=diagnostics&eventId=${event.id}`,
    },
    idempotency_key: `${alertKey}:${bucket}`,
  });
}
