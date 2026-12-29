import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { action, type ActionCtx, internalQuery } from "./_generated/server";
import { avatarOf, DAY_MS, language, nameOf, requireAdmin, requireTimeZone } from "./admin";
import { buildStats, type Detail, FIELDS, isLeftOutOfStats, isTestAddress, type Overview, type PeriodDays, type RecentRows, type StatsRows, type StatsTable } from "./lib/adminStats";
import { SUPERADMIN_USER_ID, userByUuid } from "./lib/auth";

// The admin Stats page: `overview` is the page and `detail` is what a tap on one of its numbers opens.
// They are actions, because together the tables are too large for one query to read for long. Both build
// everything from the same rows, so a number and the people behind it always agree.

/** Rows a page of one table holds. The widest table, user_shifts, is about 400 bytes a row. */
const PAGE = 4000;
/** People a detail lists. Its title still has the full count. */
const MAX_PEOPLE = 500;

const TABLES = Object.keys(FIELDS) as StatsTable[];

export const rows = internalQuery({
  args: { table: v.string(), cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { table, cursor }) => {
    await requireAdmin(ctx);
    const name = table as StatsTable;
    const page = await ctx.db.query(name).paginate({ cursor, numItems: PAGE });
    const fields: readonly string[] = FIELDS[name];
    return {
      rows: page.page.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => fields.includes(key)))),
      cursor: page.isDone ? null : page.continueCursor,
    };
  },
});

export const recent = internalQuery({
  args: {},
  handler: async (ctx): Promise<RecentRows & { adminId: string }> => {
    const admin = await requireAdmin(ctx);
    const since = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString();
    const text = (value: unknown) => (typeof value === "string" ? value : undefined);
    const signIn: Doc<"auth_diagnostic_events">[] = [];
    for (const severity of ["warning", "error"] as const) {
      signIn.push(
        ...(await ctx.db
          .query("auth_diagnostic_events")
          .withIndex("by_severity_occurred_at", (q) => q.eq("severity", severity).gte("occurred_at", since(7)))
          .collect()),
      );
    }
    return {
      adminId: admin.id,
      signIn: signIn.map((e) => ({
        // A signed-out app can't prove who it is, so this id is what it claims.
        user_id: e.user_id ?? text(e.metadata?.reported_user_id),
        install_id: text(e.metadata?.install_id),
        event_type: e.event_type,
        app_version: e.app_version,
        build_number: e.build_number,
        occurred_at: e.occurred_at,
      })),
      failedPushes: (
        await ctx.db
          .query("notifications_outbox")
          .withIndex("by_status_created_at", (q) => q.eq("status", "failed").gte("created_at", since(7)))
          .collect()
      ).map(({ recipient_id, notification_type, error_message, created_at }) => ({ recipient_id, notification_type, error_message, created_at })),
      deletions: (
        await ctx.db
          .query("admin_audit_log")
          .withIndex("by_created_at", (q) => q.gte("created_at", since(30)))
          .collect()
      )
        .filter((e) => e.action === "user_deleted_self" && !isTestAddress(e.target_email))
        .map((e) => e.created_at),
    };
  },
});

/** The list rows of the given users, in the shape of `listUsers` without its counts. */
export const people = internalQuery({
  args: { ids: v.array(v.string()) },
  handler: async (ctx, { ids }) => {
    await requireAdmin(ctx);
    const found = await Promise.all(
      ids.map(async (id) => {
        const user = await userByUuid(ctx, id);
        if (user === null) return [];
        return [
          {
            id,
            email: user.email ?? null,
            name: nameOf(user),
            avatarUrl: await avatarOf(ctx, user),
            lastSignInAt: user.last_sign_in_at ?? null,
            createdAt: user.created_at,
            language: language(user.locale),
            isBanned: user.banned_at !== undefined,
            leftOutOfStats: isLeftOutOfStats(user),
            isAdmin: user.role === "admin",
            isSuperAdmin: id === SUPERADMIN_USER_ID,
          },
        ];
      }),
    );
    return found.flat();
  },
});

async function build(ctx: ActionCtx, args: { days: PeriodDays; time_zone?: string }) {
  const timeZone = args.time_zone ?? "Europe/Oslo";
  requireTimeZone(timeZone);
  const { adminId, ...recentRows } = await ctx.runQuery(internal.adminStats.recent, {});
  const tables = await Promise.all(
    TABLES.map(async (table) => {
      const all: object[] = [];
      let cursor: string | null = null;
      do {
        const page: { rows: object[]; cursor: string | null } = await ctx.runQuery(internal.adminStats.rows, { table, cursor });
        for (const row of page.rows) all.push(row);
        cursor = page.cursor;
      } while (cursor !== null);
      return [table, all] as const;
    }),
  );
  return buildStats(Object.fromEntries(tables) as unknown as StatsRows, recentRows, { adminId, days: args.days, timeZone, now: Date.now() });
}

const args = { days: v.union(v.literal(7), v.literal(30), v.literal(84)), time_zone: v.optional(v.string()) };

export const overview = action({
  args,
  handler: async (ctx, args): Promise<Overview> => (await build(ctx, args)).overview,
});

type ListedUser = { id: string; email: string | null; name: string | null; avatarUrl: string | null; lastSignInAt: string | null; createdAt: string; language: string; isBanned: boolean; leftOutOfStats: boolean; isAdmin: boolean; isSuperAdmin: boolean };
type PeopleGroup = { title: string; total: number; people: { user: ListedUser; note: string | null }[] };

export const detail = action({
  args: { ...args, key: v.string() },
  handler: async (ctx, { key, ...args }): Promise<Omit<Detail, "people"> & { key: string; people: PeopleGroup[] }> => {
    const found = (await build(ctx, args)).details.get(key);
    // An app version or a failure can drop out of the numbers between the page and the tap.
    if (found === undefined) throw new ConvexError({ code: "not_found", message: "Nothing counts here any more. Refresh the stats." });
    const listed = found.people.map((g) => ({ ...g, total: g.people.length, people: g.people.slice(0, MAX_PEOPLE) }));
    const ids = [...new Set(listed.flatMap((g) => g.people.map((p) => p.id)))];
    const users = new Map((await ctx.runQuery(internal.adminStats.people, { ids })).map((u) => [u.id, u]));
    return {
      ...found,
      key,
      people: listed.map(({ title, total, people }) => ({
        title,
        total,
        people: people.flatMap(({ id, note }) => {
          const user = users.get(id);
          return user === undefined ? [] : [{ user, note }];
        }),
      })),
    };
  },
});
