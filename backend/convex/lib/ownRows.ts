import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { query } from "../_generated/server";
import { getViewer } from "./auth";
import { requirePayrollRevision } from "./payrollCompatibility";
import { type IdTable, publicRow } from "./syncWrite";

export type OwnRow<T extends IdTable> = Omit<Doc<T>, "_id" | "_creationTime">;
type Compare<R> = (a: R, b: R) => number;

/** Orders by each key in turn, comparing strings by code unit as `sync.pull` cursors do. */
export function byKeys<R>(...keys: ((row: R) => string | number | undefined)[]): Compare<R> {
  return (a, b) => {
    for (const key of keys) {
      const x = key(a) ?? "";
      const y = key(b) ?? "";
      if (x < y) return -1;
      if (x > y) return 1;
    }
    return 0;
  };
}

/**
 * The viewer's live rows of a synced table in the shape `sync.pull` returns, for the web
 * app's reactive reads. Null until `users.ensureCurrent` has made the viewer, so a fresh
 * sign-in renders a loading state instead of an error.
 */
export function ownRowsQuery<T extends IdTable>(
  table: T,
  order: (viewer: Doc<"users">) => Compare<OwnRow<T>>,
) {
  return query({
    args: { payroll_revision: v.string() },
    handler: async (ctx, { payroll_revision }): Promise<OwnRow<T>[] | null> => {
      const viewer = await getViewer(ctx);
      if (viewer === null) return null;
      const rows = (
        await ctx.db
          .query(table as IdTable)
          .withIndex("by_user_revision", (q) => q.eq("user_id", viewer.user.id))
          .collect()
      ).filter((row) => row.deleted_at === undefined);
      requirePayrollRevision(payroll_revision, rows);
      return (rows.map(publicRow) as unknown as OwnRow<T>[]).sort(order(viewer.user));
    },
  });
}
