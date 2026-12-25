import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { query } from "./_generated/server";
import { requireViewer } from "./lib/auth";
import { rowForBuild } from "./lib/olderBuilds";
import { publicRow } from "./lib/syncWrite";
import { literals } from "./lib/validators";
import { supportsPayroll } from "./lib/payrollCompatibility";
import { settingsRow } from "./userSettings";

const DEFAULT_PAGE = 500;
const MAX_PAGE = 1000;
/** More rows than any user has in one table. */
const MAX_HELD_PAGE = 8000;

const TABLES = [
  "jobs",
  "user_shifts",
  "events",
  "recurring_shifts",
  "wage_snapshots",
  "payroll_adjustments",
  "user_settings",
  "notification_preferences",
] as const;

/**
 * One page of a synced table, oldest revision first. The app passes the last revision
 * it has as `after` and keeps pulling until `done`. Soft-deleted rows are included so
 * the app can remove them locally.
 */
export const pull = query({
  args: {
    table: literals(...TABLES),
    after: v.number(),
    limit: v.optional(v.number()),
    payroll_revision: v.optional(v.string()),
  },
  handler: async (ctx, { table, after, limit, payroll_revision }) => {
    const { user } = await requireViewer(ctx);
    const size = Math.min(Math.max(Math.floor(limit ?? DEFAULT_PAGE), 1), MAX_PAGE);
    const rowsAfter = (limit: number) =>
      ctx.db
        .query(table)
        .withIndex("by_user_revision", (q) => q.eq("user_id", user.id).gt("revision", after))
        .take(limit);
    let rows = await rowsAfter(size);

    // An older build gets every row it can keep. A live row with pay rules it can't read stays on
    // the server, or arrives without retail's holiday rules (lib/olderBuilds.ts). The cursor waits
    // before the first such row, so the build pulls the whole row once the app is updated.
    // Rows after it arrive again on the next pull, which the app applies as no change.
    type Row = (typeof rows)[number];
    const deleted = (row: Row) => "deleted_at" in row && row.deleted_at !== undefined;
    const shown = (row: Row) => (deleted(row) ? row : rowForBuild(payroll_revision, row));
    const keeps = (row: Row) => deleted(row) || supportsPayroll(payroll_revision, shown(row));
    const held = rows.findIndex((row) => !keeps(row) || shown(row) !== row);
    // The cursor doesn't move past the held row, so there is no next page to bring the rest.
    if (held !== -1 && rows.length === size) rows = await rowsAfter(MAX_HELD_PAGE);
    const kept = held === -1 ? rows : rows.filter(keeps).map(shown);
    const page = await Promise.all(
      kept.map((row) =>
        table === "user_settings" ? settingsRow(ctx, row as Doc<"user_settings">) : publicRow(row),
      ),
    );
    if (held !== -1) return { rows: page, cursor: held === 0 ? after : rows[held - 1].revision, done: true };
    return {
      rows: page,
      cursor: rows.at(-1)?.revision ?? after,
      done: rows.length < size,
    };
  },
});

/**
 * The newest revision in each synced table for the viewer. The app subscribes to this and
 * pulls a table when its number passes the app's cursor, so changes made elsewhere arrive
 * while the app is open. It reads one row per table, so it re-runs only when that changes.
 */
export const revisions = query({
  args: {},
  handler: async (ctx) => {
    const { user } = await requireViewer(ctx);
    const newest = await Promise.all(
      TABLES.map((table) =>
        ctx.db
          .query(table)
          .withIndex("by_user_revision", (q) => q.eq("user_id", user.id))
          .order("desc")
          .first(),
      ),
    );
    return Object.fromEntries(TABLES.map((table, i) => [table, newest[i]?.revision ?? 0]));
  },
});
