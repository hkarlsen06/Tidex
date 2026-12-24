import { afterEach, expect, setSystemTime, test } from "bun:test";
import { convexTest } from "convex-test";
import { internal } from "../convex/_generated/api";
import schema from "../convex/schema";

// The privacy policy says an admin log entry keeps a deleted account's email for at most 90 days.

const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(new URL("../convex/", import.meta.url).pathname)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);
afterEach(() => setSystemTime());

const OLD = "2026-08-01T00:00:00.000Z";

test("a deleted account's email leaves both logs after 90 days, and a live account's stays", async () => {
  const t = convexTest(schema, modules);
  setSystemTime(new Date("2026-12-24T00:00:00Z"));
  const user = (id: string, email: string) => ({ id, email, clerk_user_id: id, created_at: OLD, revision: 1 });
  await t.run(async (ctx) => {
    await ctx.db.insert("users", user("admin", "admin@tidex.test"));
    await ctx.db.insert("users", user("live", "live@tidex.test"));
    await ctx.db.insert("users", user("leaving", "leaving@tidex.test"));
    const audit = { admin_id: "admin", admin_email: "admin@tidex.test", created_at: OLD };
    await ctx.db.insert("admin_audit_log", { ...audit, id: "live", action: "user_ban", target_user_id: "live", target_email: "live@tidex.test" });
    await ctx.db.insert("admin_audit_log", { ...audit, id: "leaving", action: "user_ban", target_user_id: "leaving", target_email: "leaving@tidex.test" });
    // Copied from Postgres, which cleared the ids of deleted accounts.
    await ctx.db.insert("admin_audit_log", { ...audit, id: "no-id", action: "user_ban", target_email: "gone@tidex.test" });
    await ctx.db.insert("admin_audit_log", { ...audit, id: "failed", action: "admin_action_failed", metadata: { owner_id: "gone", owner_email: "gone@tidex.test", viewer_id: "live", viewer_email: "live@tidex.test" } });
    // Deleted once, then signed up again with the same email.
    await ctx.db.insert("admin_audit_log", { id: "returned", action: "user_deleted_self", admin_email: "live@tidex.test", target_email: "live@tidex.test", created_at: OLD });
    const start = { action: "start" as const, admin_user_id: "admin", created_at: OLD };
    await ctx.db.insert("impersonation_audit_log", { ...start, id: "imp-gone", target_user_id: "gone", metadata: JSON.stringify({ target_email: "gone@tidex.test", source: "app" }) });
    await ctx.db.insert("impersonation_audit_log", { ...start, id: "imp-live", target_user_id: "live", metadata: { target_email: "live@tidex.test" } });
  });

  const logs = () =>
    t.run(async (ctx) => {
      const rows = [...(await ctx.db.query("admin_audit_log").collect()), ...(await ctx.db.query("impersonation_audit_log").collect())];
      return Object.fromEntries(rows.map((row) => [row.action === "user_deleted_self" && row.id !== "returned" ? "deletion" : row.id, row])) as Record<string, any>;
    });

  await t.withIdentity({ subject: "leaving" }).mutation(internal.account.begin, {});
  await t.mutation(internal.account.step, { user_id: "leaving" });
  await t.mutation(internal.maintenance.clearDeletedEmails, {});

  const now = await logs();
  expect(now.live).toMatchObject({ target_email: "live@tidex.test", admin_email: "admin@tidex.test" });
  for (const id of ["leaving", "no-id"]) {
    expect(now[id].target_email).toBeUndefined();
    expect(now[id].admin_email).toBe("admin@tidex.test");
  }
  expect(now.leaving).toMatchObject({ action: "user_ban", target_user_id: "leaving" });
  expect(now.failed.metadata).toEqual({ owner_id: "gone", viewer_id: "live", viewer_email: "live@tidex.test" });
  expect([now.returned.target_email, now.returned.admin_email]).toEqual([undefined, "unknown"]);
  expect(JSON.parse(now["imp-gone"].metadata)).toEqual({ source: "app" });
  expect(now["imp-live"].metadata).toEqual({ target_email: "live@tidex.test" });
  // The deletion itself keeps the email for 90 days.
  expect(now.deletion).toMatchObject({ target_email: "leaving@tidex.test", admin_email: "leaving@tidex.test" });

  setSystemTime(new Date("2027-03-25T00:00:00Z"));
  await t.mutation(internal.maintenance.clearDeletedEmails, {});
  const later = await logs();
  expect(later.deletion).toMatchObject({ admin_email: "unknown", target_user_id: "leaving" });
  expect(later.deletion.target_email).toBeUndefined();
  expect(await t.mutation(internal.maintenance.clearDeletedEmails, {})).toBe(0);
});
