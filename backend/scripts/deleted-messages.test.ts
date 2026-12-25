import { expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

// A deleted message stays in the database for 30 days, for abuse reports. Its place in the
// sync stream stays too, so each app can drop its copy. Its content must not: only the
// admin report view may still read it.

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

const uuid = () => crypto.randomUUID();
const now = () => new Date().toISOString();

/** Runs `fn` with scheduled functions recorded instead of started. */
async function holdingScheduled<R>(fn: () => Promise<R>) {
  const real = globalThis.setTimeout;
  globalThis.setTimeout = ((() => 0) as unknown) as typeof setTimeout;
  try {
    return await fn();
  } finally {
    globalThis.setTimeout = real;
  }
}

async function setup() {
  const t = convexTest(schema, modules);
  const addUser = async (role?: "admin") => {
    const id = uuid();
    await t.run((ctx) => ctx.db.insert("users", { id, clerk_user_id: `user_${id}`, created_at: now(), revision: 1, role }));
    return { id, as: t.withIdentity({ subject: `user_${id}`, sid: `sess_${id}` }) };
  };
  const [sender, reader, admin] = [await addUser(), await addUser(), await addUser("admin")];
  const thread_id = await holdingScheduled(async () => {
    await t.mutation(internal.sharing.startShare, { owner_id: sender.id, target_id: reader.id, show_earnings: true });
    return (await sender.as.mutation(api.threads.getOrCreateDirect, { other_user_id: reader.id }))!.thread_id;
  });
  const send = (from: typeof sender, fields: Record<string, unknown>) =>
    holdingScheduled(() => from.as.mutation(api.messages.send, { thread_id, client_id: uuid(), ...fields } as never));
  const picture = async () => {
    const bytes = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" });
    const storage_id = await t.run(async (ctx) => {
      const id = await ctx.storage.store(bytes);
      await ctx.db.insert("attachment_uploads", { storage_id: id, user_id: sender.id, thread_id, created_at: now() });
      return id;
    });
    return { attachment_id: uuid(), storage_id, mime_type: "image/jpeg", byte_size: bytes.size, width: 1, height: 1 };
  };
  const remove = (message_id: string) => holdingScheduled(() => sender.as.mutation(api.messages.remove, { message_id }));
  const download = async (who: typeof sender, attachmentId: string) => (await who.as.fetch(`/attachments/${attachmentId}`)).status;
  return { t, sender, reader, admin, thread_id, send, picture, remove, download };
}

const snapshot = (ownerId: string) => ({
  schema_version: 1,
  owner_user_id: ownerId,
  owner_display_name: "Ada",
  owner_avatar_url: null,
  shift_id: uuid(),
  job_name: "Secret Café",
  job_color_hex: null,
  shift_date: "2026-12-01",
  start_time: "09:00",
  end_time: "17:00",
  paid_hours: 8,
  currency: "NOK",
  includes_earnings: true,
  gross_pay: 1600,
  net_pay: 1200,
  tax_enabled: true,
  source: "shift_details_sheet",
});

test("a deleted message's text, shift card and picture stop reaching the other person", async () => {
  const { sender, reader, thread_id, send, picture, remove, download } = await setup();
  const text = await send(sender, { body: "Regret this" });
  const card = await send(sender, { metadata: { content: { kind: "shift_snapshot", shift_snapshot: snapshot(sender.id) } } });
  const photo = await send(sender, { attachments: [await picture()] });
  const attachmentId = photo.attachments[0]!.id;
  const reply = await send(reader, { body: "What do you mean?", reply_to_message_id: text.id });
  expect(await download(reader, attachmentId)).toBe(200);

  for (const message of [text, card, photo]) await remove(message.id);

  // The stream still says which messages went, so the apps drop their copies.
  const { messages } = await reader.as.query(api.messages.changes, { thread_id, after: 0 });
  const gone = messages.filter((m) => m.deleted_at !== null);
  expect(gone.map((m) => m.id).sort()).toEqual([text.id, card.id, photo.id].sort());
  for (const m of gone) expect({ body: m.body, metadata: m.metadata, attachments: m.attachments }).toEqual({ body: null, metadata: {}, attachments: [] });
  expect(await reader.as.query(api.messages.get, { message_id: text.id })).toMatchObject({ id: text.id, body: null, metadata: {}, attachments: [] });
  expect(await download(reader, attachmentId)).toBe(404);
  expect(await download(sender, attachmentId)).toBe(404);

  // The reply still points at the message it quoted, but nothing the reader can fetch carries the text.
  expect(messages.find((m) => m.id === reply.id)).toMatchObject({ body: "What do you mean?", reply_to_message_id: text.id });
  const everything = JSON.stringify([
    messages,
    await reader.as.query(api.messages.thread, { thread_id }),
    await reader.as.query(api.messages.list, { thread_id }),
    await reader.as.query(api.threads.inbox, {}),
    await reader.as.query(api.messages.get, { message_id: card.id }),
    await reader.as.query(api.messages.get, { message_id: photo.id }),
  ]);
  expect(everything).not.toContain("Regret this");
  expect(everything).not.toContain("Secret Café");
  expect(everything).not.toContain(attachmentId);
});

test("the admin report view still shows a reported message after its sender deleted it", async () => {
  const { t, sender, reader, admin, thread_id, send, picture, remove, download } = await setup();
  const text = await send(sender, { body: "Something abusive" });
  const photo = await send(sender, { attachments: [await picture()] });
  const attachmentId = photo.attachments[0]!.id;
  await holdingScheduled(() =>
    reader.as.mutation(api.threads.reportAbuse, { thread_id, reported_user_id: sender.id, message_id: text.id, reason: "harassment_or_bullying" }),
  );
  await remove(text.id);
  await remove(photo.id);

  const [report] = await t.run((ctx) => ctx.db.query("abuse_reports").collect());
  const { messages } = await admin.as.query(api.admin.reportMessages, { report_id: report!.id });
  expect(messages.find((m) => m.id === text.id)).toMatchObject({ body: "Something abusive" });
  expect(messages.find((m) => m.id === photo.id)!.attachments.map((a) => a.id)).toEqual([attachmentId]);
  expect(await download(admin, attachmentId)).toBe(200);
  expect(await download(reader, attachmentId)).toBe(404);
});

test("deleting a read message keeps the unread count after the read marker's message was purged", async () => {
  const { t, reader, sender, thread_id, send, remove } = await setup();
  const old = await send(sender, { body: "Read long ago" });
  // Messages of the same millisecond sort by their random ids.
  await Bun.sleep(2);
  const marker = await send(sender, { body: "Last one read" });
  await reader.as.mutation(api.threads.markRead, { thread_id, through_message_id: marker.id });
  await Bun.sleep(2);
  await send(sender, { body: "New" });
  // maintenance.purgeSoftDeletes removes a message 30 days after its deletion.
  await t.run(async (ctx) => {
    const row = await ctx.db.query("messages").withIndex("by_uuid", (q) => q.eq("id", marker.id)).unique();
    await ctx.db.delete(row!._id);
  });
  const unread = () =>
    t.run(async (ctx) =>
      (await ctx.db
        .query("thread_user_state")
        .withIndex("by_thread_user", (q) => q.eq("thread_id", thread_id).eq("user_id", reader.id))
        .unique())!.unread_count,
    );
  expect(await unread()).toBe(1);
  await remove(old.id);
  expect(await unread()).toBe(1);
});

test("a shift card with an impossible date is refused, not a crash", async () => {
  const { sender, send } = await setup();
  const shift_snapshot = { ...snapshot(sender.id), shift_date: "2026-13-01" };
  await expect(send(sender, { metadata: { content: { kind: "shift_snapshot", shift_snapshot } } })).rejects.toThrow("Invalid shift snapshot metadata");
});
