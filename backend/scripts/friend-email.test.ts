import { expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";

// Sharing is one-sided: anyone can share their shifts with anyone, by username or user id.
// That must not hand them the other person's email address.

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

type T = ReturnType<typeof convexTest>;
const now = () => new Date().toISOString();

async function addUser(t: T, fields: { email?: string; name?: string; username?: string } = {}) {
  const id = crypto.randomUUID();
  const clerk = `user_${id}`;
  await t.run(async (ctx) => {
    await ctx.db.insert("users", { id, clerk_user_id: clerk, created_at: now(), revision: 1, email: fields.email, name: fields.name });
    if (fields.username !== undefined) {
      await ctx.db.insert("profiles", { id, username: fields.username, created_at: now(), updated_at: now(), revision: 1 });
    }
  });
  return { id, as: t.withIdentity({ subject: clerk, sid: `sess_${id}` }) };
}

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

const share = (from: Awaited<ReturnType<typeof addUser>>, to: { id: string }) =>
  holdingScheduled(() => from.as.mutation(api.sharing.shareBack, { recipient_id: to.id }));

async function friendOf(viewer: Awaited<ReturnType<typeof addUser>>, other: { id: string }) {
  const { friends } = await viewer.as.query(api.sharing.friendsBootstrap, {});
  const { email, firstName, username } = friends.find((f) => f.id === other.id)!;
  return { email, firstName, username };
}

test("sharing with someone does not show you their email, and they keep a label", async () => {
  const t = convexTest(schema, modules);
  const vera = await addUser(t, { email: "vera@example.com", username: "vera" });
  const nina = await addUser(t, { email: "nina@example.com", name: "Nina", username: "nina" });
  const nobody = await addUser(t, { email: "nobody@example.com" });
  const stranger = await addUser(t, { email: "stranger@example.com", name: "Sam" });
  for (const person of [vera, nina, nobody]) expect(await share(stranger, person)).toEqual({ success: true });

  // Builds that drop the username for these cards show the first name, so it carries the username.
  expect(await friendOf(stranger, vera)).toEqual({ email: null, firstName: "vera", username: "vera" });
  expect(await friendOf(stranger, nina)).toEqual({ email: null, firstName: "Nina", username: "nina" });
  expect(await friendOf(stranger, nobody)).toEqual({ email: null, firstName: null, username: null });
  expect(JSON.stringify(await stranger.as.query(api.sharing.friendsBootstrap, {}))).not.toContain("@example.com");

  // The people shared with do see who shares with them.
  expect(await friendOf(vera, stranger)).toEqual({ email: "stranger@example.com", firstName: "Sam", username: null });
});

test("a person who shares back shows their email", async () => {
  const t = convexTest(schema, modules);
  const vera = await addUser(t, { email: "vera@example.com", username: "vera" });
  const friend = await addUser(t);
  await share(friend, vera);
  await share(vera, friend);
  expect(await friendOf(friend, vera)).toEqual({ email: "vera@example.com", firstName: null, username: "vera" });
  const { sharers } = await friend.as.query(api.sharing.friendsBootstrap, {});
  expect(sharers.map((s) => s.email)).toEqual(["vera@example.com"]);
});

test("a chat and its pushes name a person by username, never by email", async () => {
  const t = convexTest(schema, modules);
  const vera = await addUser(t, { email: "vera@example.com", username: "vera" });
  const nobody = await addUser(t, { email: "nobody@example.com" });
  const stranger = await addUser(t, { email: "stranger@example.com" });
  await share(stranger, vera);
  await share(stranger, nobody);

  const withVera = (await holdingScheduled(() => stranger.as.mutation(api.threads.getOrCreateDirect, { other_user_id: vera.id })))!;
  expect(withVera.counterpart_display_name).toBe("vera");
  const opened = await stranger.as.query(api.messages.thread, { thread_id: withVera.thread_id });
  expect(opened.counterpart_state?.display_name).toBe("vera");
  const withNobody = (await holdingScheduled(() => stranger.as.mutation(api.threads.getOrCreateDirect, { other_user_id: nobody.id })))!;
  expect(withNobody.counterpart_display_name).toBe("Someone");
  const { threads } = await stranger.as.query(api.threads.inbox, {});
  expect(threads.map((thread) => thread.counterpart_display_name).sort()).toEqual(["Someone", "vera"]);

  // Vera answers. The push to the stranger carries her username, and theirs to her no email either.
  await holdingScheduled(() => vera.as.mutation(api.messages.send, { thread_id: withVera.thread_id, client_id: crypto.randomUUID(), body: "Who is this?" }));
  await holdingScheduled(() => stranger.as.mutation(api.messages.send, { thread_id: withVera.thread_id, client_id: crypto.randomUUID(), body: "Hi" }));
  const pushes = await t.run((ctx) => ctx.db.query("notifications_outbox").collect());
  expect(pushes.filter((n) => n.notification_type === "thread_message").map((n) => n.title).sort()).toEqual(["Someone", "vera"]);
  expect(JSON.stringify(pushes)).not.toContain("@example.com");
});
