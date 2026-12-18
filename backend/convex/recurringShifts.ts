import { byKeys, ownRowsQuery } from "./lib/ownRows";
import { datedRulesWithMidnightEnds } from "./lib/shared/payroll/midnightEnds";
import { requireLiveJob, syncedTable } from "./lib/syncWrite";

const recurring = syncedTable("recurring_shifts", {
  canonicalize: (shift, _prev, changed) => {
    const dated = changed.has("date_specific_supplements")
      ? datedRulesWithMidnightEnds(shift.date_specific_supplements)
      : undefined;
    return dated === undefined ? {} : { date_specific_supplements: dated };
  },
  check: async (ctx, shift, _prev, changed) => {
    if (changed.has("job_id")) await requireLiveJob(ctx, shift.user_id, shift.job_id);
  },
});

export const { insert, update, remove } = recurring;
/** The same writes for a known user, for the MCP server. */
export const recurringWrites = { insert: recurring.insertFor, update: recurring.updateFor, remove: recurring.removeFor };

/** Live recurring shifts, oldest first. */
export const list = ownRowsQuery("recurring_shifts", () => byKeys((r) => r.created_at, (r) => r.id));
