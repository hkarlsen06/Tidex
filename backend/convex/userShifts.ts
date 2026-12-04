import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { requireViewer } from "./lib/auth";
import { cancelShiftAdded, queueShiftAdded } from "./lib/notify";
import { byKeys, ownRowsQuery } from "./lib/ownRows";
import { reject, requireExpectedUser, requireLiveJob, syncedTable } from "./lib/syncWrite";
import { recurringWrites } from "./recurringShifts";

const shifts = syncedTable("user_shifts", {
  check: async (ctx, shift, _prev, changed) => {
    if (changed.has("job_id")) await requireLiveJob(ctx, shift.user_id, shift.job_id);
  },
  // queue_shift_added_notification and cancel_shift_added_notification_for_deleted_shift
  afterInsert: queueShiftAdded,
  afterRemove: cancelShiftAdded,
});

export const { insert, update, remove } = shifts;
/** The same writes for a known user, for the MCP server. */
export const shiftWrites = { insert: shifts.insertFor, update: shifts.updateFor, remove: shifts.removeFor };

/** Live shifts by date and start time. */
export const list = ownRowsQuery("user_shifts", () =>
  byKeys((s) => s.shift_date, (s) => s.start_time, (s) => s.id),
);

const MAX_BATCH = 200;

/**
 * A calendar import: each row goes through the same insert as `insert`, and the reply
 * has its result at the row's index. One rejected row rolls back the whole batch.
 */
export const insertMany = mutation({
  args: { expected_user_id: v.string(), payroll_revision: v.string(), rows: v.array(shifts.insertRow) },
  handler: async (ctx, { expected_user_id, payroll_revision, rows }) => {
    const { user } = await requireViewer(ctx);
    requireExpectedUser(user.id, expected_user_id);
    if (rows.length > MAX_BATCH) reject("invalid", `At most ${MAX_BATCH} rows per call`);
    const results = [];
    for (const row of rows as (Record<string, unknown> & { id: string })[]) {
      results.push(await shifts.insertFor(ctx, user.id, { row, payroll_revision }));
    }
    return results;
  },
});

/**
 * Web only: saves an edited recurring occurrence as a stored shift and, in the same
 * transaction, excludes its date from the pattern and drops the date's note. A failure leaves
 * neither, and a retry with the same row id finds the shift and changes nothing. A pattern
 * deleted meanwhile keeps the edited shift, as the iOS sync does.
 */
export const replaceOccurrence = mutation({
  args: {
    expected_user_id: v.string(),
    payroll_revision: v.string(),
    recurring_id: v.string(),
    date: v.string(),
    row: shifts.insertRow,
  },
  handler: async (ctx, { expected_user_id, payroll_revision, recurring_id, date, row }) => {
    const { user } = await requireViewer(ctx);
    requireExpectedUser(user.id, expected_user_id);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) reject("invalid", "date must be YYYY-MM-DD");
    const saved = await shifts.insertFor(ctx, user.id, { row: row as Record<string, unknown> & { id: string }, payroll_revision });
    if (saved.status === "exists") return saved;
    const pattern = await ctx.db
      .query("recurring_shifts")
      .withIndex("by_uuid", (q) => q.eq("id", recurring_id))
      .unique();
    if (pattern === null || pattern.user_id !== user.id || pattern.deleted_at !== undefined) return saved;
    const exclusions: unknown[] = Array.isArray(pattern.exclusions) ? pattern.exclusions : [];
    const notes = pattern.date_specific_notes as Record<string, unknown> | null | undefined;
    const set: Record<string, unknown> = {};
    if (!exclusions.includes(date)) set.exclusions = [...exclusions, date].sort();
    if (notes && typeof notes === "object" && date in notes) {
      const { [date]: _dropped, ...rest } = notes;
      set.date_specific_notes = rest;
    }
    if (Object.keys(set).length > 0) {
      await recurringWrites.update(ctx, user.id, { id: recurring_id, expected_revision: pattern.revision, set, payroll_revision });
    }
    return saved;
  },
});
