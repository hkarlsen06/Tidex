import { afterEach, expect, setSystemTime, test } from "bun:test";
import { convexTest } from "convex-test";
import { exportPKCS8, generateKeyPair } from "jose";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

// A chat push waits in the outbox, and its message can be deleted or edited before it leaves.
// The sender checks the message then. A notification already on the phone is taken back by a
// silent push. Apple is replaced by a fetch that records each request.

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

const uuid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const realFetch = globalThis.fetch;
const savedEnv = { ...process.env };
afterEach(() => {
  setSystemTime();
  globalThis.fetch = realFetch;
  process.env = { ...savedEnv };
});

/** Runs `fn` with scheduled functions recorded instead of started, so the test decides when a push leaves. */
async function holdingScheduled<R>(fn: () => Promise<R>) {
  const real = globalThis.setTimeout;
  globalThis.setTimeout = ((() => 0) as unknown) as typeof setTimeout;
  try {
    return await fn();
  } finally {
    globalThis.setTimeout = real;
  }
}

type Sent = { headers: Record<string, string>; payload: Record<string, any> };

async function setup() {
  const { privateKey } = await generateKeyPair("ES256", { extractable: true });
  Object.assign(process.env, { APNS_KEY_ID: "key", APNS_TEAM_ID: "team", APNS_PRIVATE_KEY: await exportPKCS8(privateKey), APNS_RECIPIENTS: "all" });
  for (const name of ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "APNS_SANDBOX_KEY_ID", "APNS_SANDBOX_PRIVATE_KEY"]) delete process.env[name];
  const sent: Sent[] = [];
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    sent.push({ headers: init.headers as Record<string, string>, payload: JSON.parse(init.body as string) });
    return new Response(null, { status: 200 });
  }) as unknown as typeof fetch;

  const t = convexTest(schema, modules);
  const addUser = async (role?: "admin") => {
    const id = uuid();
    await t.run((ctx) => ctx.db.insert("users", { id, clerk_user_id: `user_${id}`, name: "Kari", created_at: now(), revision: 1, role }));
    return { id, as: t.withIdentity({ subject: `user_${id}`, sid: `sess_${id}` }) };
  };
  const [sender, reader, admin] = [await addUser(), await addUser(), await addUser("admin")];
  const thread_id = await holdingScheduled(async () => {
    await t.mutation(internal.sharing.startShare, { owner_id: sender.id, target_id: reader.id, show_earnings: true });
    await reader.as.mutation(api.devices.registerPush, { platform: "ios", device_id: "phone", apns_token: "a".repeat(64) });
    return (await sender.as.mutation(api.threads.getOrCreateDirect, { other_user_id: reader.id }))!.thread_id;
  });
  // Each message gets its own second. Two of the same millisecond have no order of their own.
  let clock = Date.now();
  const send = async (body: string): Promise<string> => {
    setSystemTime(new Date((clock += 1000)));
    return (await holdingScheduled(() => sender.as.mutation(api.messages.send, { thread_id, client_id: uuid(), body } as never)) as { id: string }).id;
  };
  const remove = (message_id: string) => holdingScheduled(() => sender.as.mutation(api.messages.remove, { message_id }));
  /** One sender pass. Returns the visible alerts and the silent pushes it sent. */
  const deliver = async () => {
    sent.length = 0;
    await holdingScheduled(() => t.action(internal.push.run, {}));
    return {
      alerts: sent.flatMap((s) => (s.payload.notification_presentation === undefined ? [] : [{ ...s.payload.notification_presentation.alert, message_id: s.payload.message_id, count: s.payload.message_count }])),
      silent: sent.flatMap((s) => (s.payload.notification_presentation === undefined ? [s] : [])),
    };
  };
  // The "is sharing shifts with you" push leaves here, so each test sees only its chat pushes.
  await deliver();
  return { t, sender, reader, admin, thread_id, send, remove, deliver };
}

test("a message deleted before its push leaves is never announced", async () => {
  const { send, remove, deliver } = await setup();
  await remove(await send("a secret"));

  const { alerts, silent } = await deliver();

  expect(alerts).toEqual([]);
  // Nothing reached the phone, so there is nothing to take back either.
  expect(silent).toEqual([]);
});

test("when the newest waiting message is deleted, the older ones are still announced", async () => {
  const { send, remove, deliver } = await setup();
  const first = await send("first");
  await send("second");
  await remove(await send("third"));

  const { alerts } = await deliver();

  expect(alerts).toEqual([{ title: "Kari", body: "second", message_id: expect.any(String), count: 2 }]);
  expect(alerts[0]!.message_id).not.toBe(first);

  // "second" is what the phone shows now, so deleting it has to take that notification back.
  await remove(alerts[0]!.message_id);
  expect((await deliver()).silent.map((s) => s.payload.message_id)).toEqual([alerts[0]!.message_id]);
});

test("a message edited before its push leaves is announced with its new text", async () => {
  const { sender, send, deliver } = await setup();
  const id = await send("see you at 8");
  await holdingScheduled(() => sender.as.mutation(api.messages.edit, { message_id: id, body: "see you at 9" }));

  const { alerts } = await deliver();

  expect(alerts.map((a) => a.body)).toEqual(["see you at 9"]);
});

test("deleting an announced message sends a silent push that names it", async () => {
  const { reader, admin, thread_id, send, remove, deliver } = await setup();
  const bySender = await send("delete me");
  expect((await deliver()).alerts.map((a) => a.body)).toEqual(["delete me"]);

  await remove(bySender);
  const afterSender = await deliver();

  expect(afterSender.alerts).toEqual([]);
  expect(afterSender.silent.map((s) => s.payload)).toEqual([
    { aps: { "content-available": 1 }, delivery_mode: "withdraw", type: "thread_message_withdrawn", thread_id, message_id: bySender, recipient_user_id: reader.id },
  ]);
  expect(afterSender.silent[0]!.headers["apns-push-type"]).toBe("background");

  // An admin's delete takes the notification back the same way.
  const byAdmin = await send("report me");
  await deliver();
  await holdingScheduled(() => admin.as.mutation(api.admin.deleteMessage, { message_id: byAdmin }));
  expect((await deliver()).silent.filter((s) => s.payload.delivery_mode === "withdraw").map((s) => s.payload.message_id)).toEqual([byAdmin]);
});
