import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { requireViewer } from "./lib/auth";
import { cancelShiftAdded, queueShiftAdded } from "./lib/notify";
import { byKeys, ownRowsQuery } from "./lib/ownRows";
import { reject, requireExpectedUser, requireLiveJob, syncedTable } from "./lib/syncWrite";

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
