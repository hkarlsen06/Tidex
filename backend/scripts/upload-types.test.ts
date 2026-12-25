import { expect, test } from "bun:test";
import { convexTest } from "convex-test";
import jpeg from "jpeg-js";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { modules } from "./convex-test-helpers";

// Stored files are served from the web app's own site, so a profile picture must be one of
// the picture formats the apps send. An SVG can carry a script.

type T = ReturnType<typeof convexTest>;
const uuid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';

async function addUser(t: T) {
  const id = uuid();
  await t.run(async (ctx) => {
    await ctx.db.insert("users", { id, clerk_user_id: `user_${id}`, created_at: now(), revision: 1 });
    await ctx.db.insert("user_settings", {
      user_id: id, monthly_goals_by_month: {}, theme: "system", calendar_animation_style: "horizontal", calendar_content_color_style: "workplace",
      default_startup_tab: "home", show_dashboard_clock_buttons: true, ai_data_sharing_enabled: false, wagey_showcase_seen: false,
      updated_at: now(), revision: 1,
    });
  });
  return { id, as: t.withIdentity({ subject: `user_${id}`, sid: `sess_${id}` }) };
}

const storedFiles = (t: T) => t.run(async (ctx) => (await ctx.db.system.query("_storage").collect()).map((f) => f.contentType));
const pictureUrl = async (user: Awaited<ReturnType<typeof addUser>>) => (await user.as.query(api.userSettings.mine, {}))!.profile_picture_url;

test("the profile picture route takes the apps' picture formats and refuses an SVG", async () => {
  const t = convexTest(schema, modules);
  const user = await addUser(t);
  const post = (type: string, body: BodyInit) => user.as.fetch("/profile-picture", { method: "POST", headers: { "Content-Type": type }, body });

  for (const type of ["image/svg+xml", "image/gif", "text/html"]) {
    expect((await post(type, SVG)).status).toBe(415);
  }
  expect(await storedFiles(t)).toEqual([]);
  expect(await pictureUrl(user)).toBeUndefined();

  for (const type of ["image/jpeg", "image/heic", "image/webp"]) {
    const response = await post(type, new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
    expect(response.status).toBe(200);
    expect(await pictureUrl(user)).toBe(((await response.json()) as { url: string }).url);
  }
  expect(await storedFiles(t)).toEqual(["image/webp"]);
});

test("a HEIC profile picture from an older iOS build is stored as a JPEG with its color profile", async () => {
  const t = convexTest(schema, modules);
  const user = await addUser(t);
  const body = await Bun.file(new URL("./fixtures/display-p3.heic", import.meta.url)).arrayBuffer();
  const response = await user.as.fetch("/profile-picture", { method: "POST", headers: { "Content-Type": "image/heic" }, body });
  expect(response.status).toBe(200);
  expect(await pictureUrl(user)).toBe(((await response.json()) as { url: string }).url);
  expect(await storedFiles(t)).toEqual(["image/jpeg"]);

  const bytes = await t.run(async (ctx) => {
    const [stored] = await ctx.db.system.query("_storage").collect();
    return await (await ctx.storage.get(stored._id))!.arrayBuffer();
  });
  const file = Buffer.from(bytes);
  const { width, height } = jpeg.decode(file);
  expect([width, height]).toEqual([64, 64]);
  expect(file.includes("ICC_PROFILE")).toBe(true);
});

test("the web's profile picture upload refuses an SVG too", async () => {
  const t = convexTest(schema, modules);
  const user = await addUser(t);
  const set = async (type: string) => {
    const { intent_id } = await user.as.mutation(api.userSettings.generateProfilePictureUploadUrl, { expected_user_id: user.id });
    const storage_id = await t.run((ctx) => ctx.storage.store(new Blob([SVG], { type })));
    return await user.as.mutation(api.userSettings.setProfilePicture, { expected_user_id: user.id, intent_id, storage_id });
  };
  expect(await set("image/svg+xml")).toEqual({ error: "unsupported_file_type" });
  expect(await storedFiles(t)).toEqual([]);
  expect(await set("image/jpeg")).toEqual({ url: expect.stringMatching(/^https:\/\//) });
});

test("a chat picture is served with nosniff", async () => {
  const t = convexTest(schema, modules);
  const sender = await addUser(t);
  const friend = await addUser(t);
  const real = globalThis.setTimeout;
  globalThis.setTimeout = ((() => 0) as unknown) as typeof setTimeout;
  try {
    await t.mutation(internal.sharing.startShare, { owner_id: sender.id, target_id: friend.id, show_earnings: false });
    const { thread_id } = (await sender.as.mutation(api.threads.getOrCreateDirect, { other_user_id: friend.id }))!;
    const bytes = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" });
    const storage_id = await t.run(async (ctx) => {
      const id = await ctx.storage.store(bytes);
      await ctx.db.insert("attachment_uploads", { storage_id: id, user_id: sender.id, thread_id, created_at: now() });
      return id;
    });
    const attachment = { attachment_id: uuid(), storage_id, mime_type: "image/jpeg", byte_size: bytes.size, width: 1, height: 1 };
    await sender.as.mutation(api.messages.send, { thread_id, client_id: uuid(), attachments: [attachment] });
    const response = await friend.as.fetch(`/attachments/${attachment.attachment_id}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/jpeg");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  } finally {
    globalThis.setTimeout = real;
  }
});
