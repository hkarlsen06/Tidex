import { expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { ConvexError } from "convex/values";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

// A block lives in user_blocks, so it works for two people with no share between them.
// Blocks made before that table exist only as blocked_by_user_id on their share rows, and
// both must count everywhere.

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

type T = ReturnType<typeof convexTest>;
type User = Awaited<ReturnType<typeof addUser>>;
const uuid = () => crypto.randomUUID();
const now = () => new Date().toISOString();

async function addUser(t: T, fields: { name?: string; role?: "admin" } = {}) {
  const id = uuid();
  const clerk = `user_${id}`;
  await t.run(async (ctx) => {
    await ctx.db.insert("users", { id, clerk_user_id: clerk, created_at: now(), revision: 1, email: `${id}@example.com`, ...fields });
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

async function code(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ConvexError) return (error.data as { code: string }).code;
    throw error;
  }
  return "ok";
}

const share = (from: User, to: User) => holdingScheduled(() => from.as.mutation(api.sharing.shareBack, { recipient_id: to.id }));
const say = (from: User, thread_id: string, body: string) =>
  code(holdingScheduled(() => from.as.mutation(api.messages.send, { thread_id, client_id: uuid(), body })));
const block = (from: User, other: User) => code(from.as.mutation(api.sharing.blockUser, { other_user_id: other.id }));
const unblock = (from: User, other: User) => code(from.as.mutation(api.sharing.unblockUser, { other_user_id: other.id }));
const shareRows = (t: T) => t.run((ctx) => ctx.db.query("shift_shares").collect());
const blockRows = async (t: T) =>
  (await t.run((ctx) => ctx.db.query("user_blocks").collect())).map((b) => [b.blocker_id, b.blocked_id]);

async function lists(viewer: User) {
  const boot = await viewer.as.query(api.sharing.friendsBootstrap, {});
  return {
    friends: boot.friends.map((f) => f.id),
    blocked: boot.blockedFriends.map((f) => f.id),
    sharers: boot.sharers.map((s) => s.id),
  };
}

/** Two friends with a chat, after Ada removed both shares. */
async function formerFriends() {
  const t = convexTest(schema, modules);
  const ada = await addUser(t, { name: "Ada" });
  const bo = await addUser(t, { name: "Bo" });
  await share(ada, bo);
  await share(bo, ada);
  const { thread_id } = (await holdingScheduled(() => ada.as.mutation(api.threads.getOrCreateDirect, { other_user_id: bo.id })))!;
  expect(await ada.as.mutation(api.sharing.removeShare, { viewer_id: bo.id })).toBe(true);
  expect(await ada.as.mutation(api.sharing.removeSharer, { owner_id: bo.id })).toBe(true);
  expect(await shareRows(t)).toEqual([]);
  return { t, ada, bo, thread_id };
}

test("a block works with no share left, and closes the chat to the blocked person", async () => {
  const { t, ada, bo, thread_id } = await formerFriends();
  expect(await say(bo, thread_id, "Still here")).toBe("ok");

  expect(await block(ada, bo)).toBe("ok");
  expect(await say(bo, thread_id, "And now?")).toBe("posting_not_allowed");
  expect(await code(bo.as.query(api.messages.thread, { thread_id }))).toBe("thread_access_denied");
  expect(await share(bo, ada)).toMatchObject({ success: false, code: "blocked" });
  expect(await bo.as.query(api.sharing.invitePreview, { user_id: ada.id })).toBeNull();
  expect(await code(holdingScheduled(() => bo.as.mutation(api.threads.getOrCreateDirect, { other_user_id: ada.id })))).toBe("direct_thread_not_allowed");

  // The blocker can find the person again to unblock them. The blocked person sees nothing of it.
  expect(await lists(ada)).toEqual({ friends: [], blocked: [bo.id], sharers: [] });
  expect(await lists(bo)).toEqual({ friends: [], blocked: [], sharers: [] });
  const [listed] = (await ada.as.query(api.sharing.friendsBootstrap, {})).blockedFriends;
  expect(listed).toMatchObject({ firstName: "Bo", email: null, sharesWithMe: null, iShareWith: null });

  // Unblocking brings back no share.
  expect(await unblock(ada, bo)).toBe("ok");
  expect(await shareRows(t)).toEqual([]);
  expect(await blockRows(t)).toEqual([]);
  expect(await lists(ada)).toEqual({ friends: [], blocked: [], sharers: [] });
  expect(await unblock(ada, bo)).toBe("not_found");
});

test("a stranger can be blocked before they share, a missing user cannot, and one block per pair holds", async () => {
  const t = convexTest(schema, modules);
  const ada = await addUser(t);
  const stranger = await addUser(t);
  expect(await block(ada, stranger)).toBe("ok");
  expect(await block(ada, stranger)).toBe("ok");
  expect(await blockRows(t)).toEqual([[ada.id, stranger.id]]);
  expect(await share(stranger, ada)).toMatchObject({ success: false, code: "blocked" });
  expect(await share(ada, stranger)).toMatchObject({ success: false, code: "blocked" });
  // The blocked person can't take the block over and lift it.
  expect(await block(stranger, ada)).toBe("blocked_by_other");
  expect(await unblock(stranger, ada)).toBe("not_found");
  expect(await blockRows(t)).toEqual([[ada.id, stranger.id]]);

  expect(await code(ada.as.mutation(api.sharing.blockUser, { other_user_id: uuid() }))).toBe("not_found");
  expect(await code(ada.as.mutation(api.sharing.blockUser, { other_user_id: ada.id }))).toBe("invalid");
});

test("blocking friends still hides their shares, and unblocking restores exactly those", async () => {
  const t = convexTest(schema, modules);
  const ada = await addUser(t);
  const bo = await addUser(t);
  await share(ada, bo);
  await share(bo, ada);
  expect(await block(ada, bo)).toBe("ok");
  expect((await shareRows(t)).map((s) => s.blocked_by_user_id)).toEqual([ada.id, ada.id]);
  expect(await blockRows(t)).toEqual([[ada.id, bo.id]]);
  expect(await lists(ada)).toEqual({ friends: [], blocked: [bo.id], sharers: [] });
  expect(await lists(bo)).toEqual({ friends: [], blocked: [], sharers: [] });
  expect(await bo.as.query(api.sharing.sharedMonth, { owner_id: ada.id, year: 2026, month: 12 })).toBeNull();

  expect(await unblock(ada, bo)).toBe("ok");
  expect((await shareRows(t)).map((s) => [s.blocked_by_user_id, s.hidden])).toEqual([[undefined, false], [undefined, false]]);
  expect(await blockRows(t)).toEqual([]);
  expect(await lists(ada)).toEqual({ friends: [bo.id], blocked: [], sharers: [bo.id] });
});

test("a block from before the table, kept only on the share rows, still counts and can be lifted", async () => {
  const t = convexTest(schema, modules);
  const ada = await addUser(t);
  const bo = await addUser(t);
  await share(ada, bo);
  await share(bo, ada);
  const { thread_id } = (await holdingScheduled(() => ada.as.mutation(api.threads.getOrCreateDirect, { other_user_id: bo.id })))!;
  await t.run(async (ctx) => {
    for (const s of await ctx.db.query("shift_shares").collect()) {
      await ctx.db.patch(s._id, { hidden: true, blocked: true, blocked_by_user_id: ada.id });
    }
  });
  expect(await say(bo, thread_id, "Hello?")).toBe("posting_not_allowed");
  expect(await lists(ada)).toEqual({ friends: [], blocked: [bo.id], sharers: [] });
  expect(await lists(bo)).toEqual({ friends: [], blocked: [], sharers: [] });
  expect(await block(bo, ada)).toBe("blocked_by_other");

  expect(await unblock(ada, bo)).toBe("ok");
  expect(await say(bo, thread_id, "Hello again")).toBe("ok");
  expect(await lists(ada)).toEqual({ friends: [bo.id], blocked: [], sharers: [bo.id] });
});

test("a share that appears for a blocked pair shows nothing and sends nothing", async () => {
  const t = convexTest(schema, modules);
  const admin = await addUser(t, { role: "admin" });
  const ada = await addUser(t);
  const bo = await addUser(t);
  expect(await block(ada, bo)).toBe("ok");
  // Support can still create a share by hand. It must not get around the block.
  expect(await admin.as.mutation(api.admin.createShare, { owner_id: bo.id, viewer_id: ada.id })).toMatchObject({ success: true });
  expect(await admin.as.mutation(api.admin.createShare, { owner_id: ada.id, viewer_id: bo.id })).toMatchObject({ success: true });

  expect(await lists(ada)).toEqual({ friends: [], blocked: [bo.id], sharers: [] });
  expect(await lists(bo)).toEqual({ friends: [], blocked: [], sharers: [] });
  expect(await bo.as.query(api.sharing.sharedMonth, { owner_id: ada.id, year: 2026, month: 12 })).toBeNull();
  expect(await ada.as.query(api.sharing.sharedMonth, { owner_id: bo.id, year: 2026, month: 12 })).toBeNull();
  expect((await t.query(internal.mcpSocial.listFriends, { user_id: bo.id })).friends).toEqual([]);
  expect((await t.query(internal.mcpSocial.listFriends, { user_id: ada.id })).friends).toEqual([]);

  // A new shift of Ada's is not announced to Bo.
  const job = uuid();
  await holdingScheduled(async () => {
    await ada.as.mutation(api.jobs.insert, { row: { id: job, name: "Café" }, expected_user_id: ada.id, payroll_revision: "2026-11" });
    await ada.as.mutation(api.userShifts.insert, {
      row: { id: uuid(), job_id: job, shift_date: "2026-12-28", start_time: "09:00", end_time: "17:00" },
      expected_user_id: ada.id,
      payroll_revision: "2026-11",
    });
  });
  const pushes = await t.run((ctx) => ctx.db.query("notifications_outbox").collect());
  expect(pushes.filter((n) => n.notification_type === "shared_shift_added")).toEqual([]);
});

test("deleting an account removes the blocks it made and the blocks on it", async () => {
  const t = convexTest(schema, modules);
  const ada = await addUser(t);
  const bo = await addUser(t);
  const cy = await addUser(t);
  expect(await block(ada, bo)).toBe("ok");
  expect(await block(bo, cy)).toBe("ok");
  expect(await block(ada, cy)).toBe("ok");
  while (!(await t.mutation(internal.account.step, { user_id: bo.id, first: false })));
  expect(await blockRows(t)).toEqual([[ada.id, cy.id]]);
});

test("an owner the viewer blocked can stop sharing for good", async () => {
  const t = convexTest(schema, modules);
  const owner = await addUser(t);
  const viewer = await addUser(t);
  await share(owner, viewer);
  expect(await block(viewer, owner)).toBe("ok");

  expect(await owner.as.mutation(api.sharing.removeShare, { viewer_id: viewer.id })).toBe(true);
  expect(await shareRows(t)).toEqual([]);
  // The viewer's block stands, and lifting it later brings no schedule back.
  expect(await share(owner, viewer)).toMatchObject({ success: false, code: "blocked" });
  expect(await unblock(viewer, owner)).toBe("ok");
  expect(await lists(viewer)).toEqual({ friends: [], blocked: [], sharers: [] });
  expect(await viewer.as.query(api.sharing.sharedMonth, { owner_id: owner.id, year: 2026, month: 12 })).toBeNull();
});

test("removing a share never lifts a block that lived only on that share", async () => {
  const t = convexTest(schema, modules);
  const admin = await addUser(t, { role: "admin" });
  const ada = await addUser(t);
  const oldBlock = async (owner: User, viewer: User) => {
    await share(owner, viewer);
    await t.run(async (ctx) => {
      for (const s of await ctx.db.query("shift_shares").collect()) {
        if (s.owner_id === owner.id && s.viewer_id === viewer.id) await ctx.db.patch(s._id, { hidden: true, blocked: true, blocked_by_user_id: ada.id });
      }
    });
  };

  // Ada blocked each of them before user_blocks existed, then the one share between them goes.
  const sharedWith = await addUser(t);
  await oldBlock(ada, sharedWith);
  expect(await ada.as.mutation(api.sharing.removeShare, { viewer_id: sharedWith.id })).toBe(true);

  const sharer = await addUser(t);
  await oldBlock(sharer, ada);
  expect(await ada.as.mutation(api.sharing.removeSharer, { owner_id: sharer.id })).toBe(true);

  const leaver = await addUser(t);
  await oldBlock(leaver, ada);
  expect(await leaver.as.mutation(api.sharing.removeShare, { viewer_id: ada.id })).toBe(true);

  const supportCase = await addUser(t);
  await oldBlock(supportCase, ada);
  const [row] = await shareRows(t);
  expect(await admin.as.mutation(api.admin.deleteShare, { share_id: row!.id })).toMatchObject({ success: true });

  expect(await shareRows(t)).toEqual([]);
  for (const other of [sharedWith, sharer, leaver, supportCase]) {
    expect(await share(other, ada)).toMatchObject({ success: false, code: "blocked" });
  }
  expect((await lists(ada)).blocked.sort()).toEqual([sharedWith.id, sharer.id, leaver.id, supportCase.id].sort());
});
