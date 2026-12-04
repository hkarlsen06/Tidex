import { expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

const uuid = () => crypto.randomUUID();

test("record returns the stored type and size that send checks, also on a retry", async () => {
  const t = convexTest(schema, modules);
  const user = async () => {
    const id = uuid();
    const clerk = `user_${id}`;
    await t.run((ctx) => ctx.db.insert("users", { id, clerk_user_id: clerk, created_at: new Date().toISOString(), revision: 1 }));
    return { id, as: t.withIdentity({ subject: clerk, sid: `sess_${id}` }) };
  };
  const a = await user();
  const b = await user();
  await t.mutation(internal.sharing.startShare, { owner_id: a.id, target_id: b.id, show_earnings: false });
  await t.mutation(internal.sharing.startShare, { owner_id: b.id, target_id: a.id, show_earnings: false });
  const { thread_id } = (await a.as.mutation(api.threads.getOrCreateDirect, { other_user_id: b.id }))!;

  const { intent_id } = await a.as.mutation(api.attachments.generateUploadUrl, { expected_user_id: a.id, thread_id });
  const storage_id = await t.run((ctx) => ctx.storage.store(new Blob([new Uint8Array([1, 2, 3, 4])], { type: "image/jpeg" })));
  const args = { expected_user_id: a.id, intent_id, storage_id };

  const recorded = await a.as.mutation(api.attachments.record, args);
  expect(recorded).toEqual({ storageId: storage_id, mime_type: "image/jpeg", byte_size: 4 });
  expect(await a.as.mutation(api.attachments.record, args)).toEqual(recorded);

  const message = await a.as.mutation(api.messages.send, {
    thread_id,
    client_id: uuid(),
    attachments: [{ attachment_id: uuid(), storage_id, mime_type: "image/jpeg", byte_size: 4 }],
  });
  expect(message).toBeTruthy();
});
