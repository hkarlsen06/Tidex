import { describe, expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

// A queued shift snapshot is sent after the share it was built for may have changed.

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

const uuid = () => crypto.randomUUID();
type T = ReturnType<typeof convexTest>;

async function addUser(t: T) {
  const id = uuid();
  const clerk = `user_${id}`;
  await t.run(async (ctx) => {
    await ctx.db.insert("users", { id, clerk_user_id: clerk, created_at: new Date().toISOString(), revision: 1 });
  });
  return { id, as: t.withIdentity({ subject: clerk, sid: `sess_${id}` }) };
}

const snapshot = (ownerId: string) => ({
  schema_version: 1,
  owner_user_id: ownerId,
  owner_display_name: "Ada",
  owner_avatar_url: null,
  shift_id: uuid(),
  job_name: "Cafe",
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

async function setup(showEarnings: boolean) {
  const t = convexTest(schema, modules);
  const a = await addUser(t);
  const b = await addUser(t);
  await t.mutation(internal.sharing.startShare, { owner_id: a.id, target_id: b.id, show_earnings: showEarnings });
  await t.mutation(internal.sharing.startShare, { owner_id: b.id, target_id: a.id, show_earnings: true });
  const { thread_id } = (await a.as.mutation(api.threads.getOrCreateDirect, { other_user_id: b.id }))!;
  const send = (who: typeof a, s: ReturnType<typeof snapshot>) =>
    who.as.mutation(api.messages.send, {
      thread_id,
      client_id: uuid(),
      metadata: { content: { kind: "shift_snapshot", shift_snapshot: s } },
    });
  const sent = (message: { metadata: unknown }) =>
    (message.metadata as { content: { shift_snapshot: ReturnType<typeof snapshot> } }).content.shift_snapshot;
  return { t, a, b, send, sent };
}

const stripped = { includes_earnings: false, gross_pay: null, net_pay: null, tax_enabled: false };

describe("shift snapshot earnings on send", () => {
  test("the owner's earnings go to a friend who may see them", async () => {
    const { a, send, sent } = await setup(true);
    expect(sent(await send(a, snapshot(a.id)))).toMatchObject({ includes_earnings: true, gross_pay: 1600, net_pay: 1200 });
  });

  test("earnings are dropped when the owner turned them off before the queued send", async () => {
    const { a, b, send, sent } = await setup(true);
    await a.as.mutation(api.sharing.updateMyShare, { viewer_id: b.id, show_earnings: false });
    const message = sent(await send(a, snapshot(a.id)));
    expect(message).toMatchObject(stripped);
    expect(message.paid_hours).toBe(8);
  });

  test("earnings are dropped when the owner shares no earnings with the recipient", async () => {
    const { a, send, sent } = await setup(false);
    expect(sent(await send(a, snapshot(a.id)))).toMatchObject(stripped);
  });

  test("a friend's shift sent back to its owner carries no earnings", async () => {
    const { a, b, send, sent } = await setup(true);
    expect(sent(await send(b, snapshot(a.id)))).toMatchObject(stripped);
  });

  describe("a friend's shift sent to a third user", () => {
    // iOS puts the owner's pay on a friend's shift whenever the sender may see it.
    async function thirdParty(earnings: { toSender: boolean; toRecipient: boolean }) {
      const t = convexTest(schema, modules);
      const [owner, sender, recipient] = [await addUser(t), await addUser(t), await addUser(t)];
      await t.mutation(internal.sharing.startShare, { owner_id: owner.id, target_id: sender.id, show_earnings: earnings.toSender });
      await t.mutation(internal.sharing.startShare, { owner_id: owner.id, target_id: recipient.id, show_earnings: earnings.toRecipient });
      await t.mutation(internal.sharing.startShare, { owner_id: sender.id, target_id: recipient.id, show_earnings: false });
      const { thread_id } = (await sender.as.mutation(api.threads.getOrCreateDirect, { other_user_id: recipient.id }))!;
      const send = async () => {
        const message = await sender.as.mutation(api.messages.send, {
          thread_id,
          client_id: uuid(),
          metadata: { content: { kind: "shift_snapshot", shift_snapshot: snapshot(owner.id) } },
        });
        return (message.metadata as { content: { shift_snapshot: ReturnType<typeof snapshot> } }).content.shift_snapshot;
      };
      return { owner, recipient, send };
    }

    test("keeps the pay when the owner shares earnings with both", async () => {
      const { send } = await thirdParty({ toSender: true, toRecipient: true });
      expect(await send()).toMatchObject({ includes_earnings: true, gross_pay: 1600, net_pay: 1200, tax_enabled: true });
    });

    test("drops the pay when the recipient may not see it", async () => {
      const { send } = await thirdParty({ toSender: true, toRecipient: false });
      expect(await send()).toMatchObject(stripped);
    });

    test("drops the pay when the sender may not see it", async () => {
      const { send } = await thirdParty({ toSender: false, toRecipient: true });
      expect(await send()).toMatchObject(stripped);
    });

    test("drops the pay when the recipient blocked the owner", async () => {
      const { owner, recipient, send } = await thirdParty({ toSender: true, toRecipient: true });
      await recipient.as.mutation(api.sharing.blockUser, { other_user_id: owner.id });
      expect(await send()).toMatchObject(stripped);
    });
  });

  test("the recipient reads the stripped snapshot", async () => {
    const { a, b, send } = await setup(true);
    await a.as.mutation(api.sharing.updateMyShare, { viewer_id: b.id, show_earnings: false });
    const message = await send(a, snapshot(a.id));
    const seen = await b.as.query(api.messages.get, { message_id: message.id });
    expect(JSON.stringify(seen)).not.toContain("1600");
  });
});

// iOS saves a shift ending at midnight with end_time 24:00 and sends it as is.
test("a snapshot ending at 24:00 is accepted and stored ending at 00:00", async () => {
  const { a, b, send, sent } = await setup(true);
  const message = await send(a, { ...snapshot(a.id), start_time: "16:00", end_time: "24:00" });
  expect(sent(message)).toMatchObject({ start_time: "16:00", end_time: "00:00" });
  const seen = await b.as.query(api.messages.get, { message_id: message.id });
  expect(JSON.stringify(seen)).toContain('"end_time":"00:00"');
});
