import { expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

// The web draws a month card with the sender's pay only for a friend who may see it, and
// sends it later. The server can't read pixels, so the app says when a picture shows pay.

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

const uuid = () => crypto.randomUUID();

async function setup() {
  const t = convexTest(schema, modules);
  const addUser = async () => {
    const id = uuid();
    await t.run((ctx) => ctx.db.insert("users", { id, clerk_user_id: `user_${id}`, created_at: new Date().toISOString(), revision: 1 }));
    return { id, as: t.withIdentity({ subject: `user_${id}`, sid: `sess_${id}` }) };
  };
  const [a, b] = [await addUser(), await addUser()];
  await t.mutation(internal.sharing.startShare, { owner_id: a.id, target_id: b.id, show_earnings: true });
  const { thread_id } = (await a.as.mutation(api.threads.getOrCreateDirect, { other_user_id: b.id }))!;
  /** Sends one uploaded picture from A. */
  const send = async (flags: { attachments_include_earnings?: boolean }) => {
    const bytes = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" });
    const storage_id = await t.run(async (ctx) => {
      const id = await ctx.storage.store(bytes);
      await ctx.db.insert("attachment_uploads", { storage_id: id, user_id: a.id, thread_id, created_at: new Date().toISOString() });
      return id;
    });
    const attachment = { attachment_id: uuid(), storage_id, mime_type: "image/jpeg", byte_size: bytes.size, width: 1, height: 1 };
    return a.as.mutation(api.messages.send, { expected_user_id: a.id, thread_id, client_id: uuid(), attachments: [attachment], ...flags });
  };
  return { a, b, send };
}

test("a picture with the sender's pay goes out while the friend may see it", async () => {
  const { send } = await setup();
  expect((await send({ attachments_include_earnings: true })).attachments).toHaveLength(1);
});

test("a picture with the sender's pay is refused once earnings sharing is off", async () => {
  const { a, b, send } = await setup();
  await a.as.mutation(api.sharing.updateMyShare, { viewer_id: b.id, show_earnings: false });
  await expect(send({ attachments_include_earnings: true })).rejects.toThrow(/earnings_not_shared/);
  // The same picture drawn without pay, and any picture iOS sends, still go out.
  expect((await send({})).attachments).toHaveLength(1);
});
