import type { MutationCtx } from "./_generated/server";
import { byKeys, ownRowsQuery } from "./lib/ownRows";
import { chars, reject, syncedTable } from "./lib/syncWrite";

const within = (value: string | undefined, max: number) => value === undefined || chars(value) <= max;
const trimmedWithin = (value: string | undefined, max: number) =>
  value === undefined || (chars(value.trim()) >= 1 && chars(value.trim()) <= max);

/** An adjustment's job may be archived: a payout of an archived job still gets corrections. */
async function requireOwnJob(ctx: MutationCtx, userId: string, jobId: string) {
  const job = await ctx.db
    .query("jobs")
    .withIndex("by_uuid", (q) => q.eq("id", jobId))
    .unique();
  if (job === null || job.user_id !== userId || job.deleted_at !== undefined) {
    reject("job_not_available", "job_id must belong to same user");
  }
}

const adjustments = syncedTable("payroll_adjustments", {
  check: async (ctx, adjustment, _prev, changed) => {
    if (changed.has("job_id") && adjustment.job_id !== undefined) {
      await requireOwnJob(ctx, adjustment.user_id, adjustment.job_id);
    }
    const a = adjustment;
    const broken = [
      [trimmedWithin(a.currency, 12), "payroll_adjustments_currency_check"],
      [trimmedWithin(a.description, 240), "payroll_adjustments_description_check"],
      [within(a.note, 1000), "payroll_adjustments_note_check"],
      [within(a.curated_note, 1000), "payroll_adjustments_curated_note_check"],
      [within(a.curated_description, 2000), "payroll_adjustments_curated_description_check"],
      [trimmedWithin(a.curated_link, 2048), "payroll_adjustments_curated_link_check"],
      [trimmedWithin(a.curated_link_title, 120), "payroll_adjustments_curated_link_title_check"],
      [
        a.earned_from_date === undefined ||
          a.earned_to_date === undefined ||
          a.earned_from_date <= a.earned_to_date,
        "payroll_adjustments_earned_range_check",
      ],
    ] as const;
    const failed = broken.find(([ok]) => !ok);
    if (failed !== undefined) reject("invalid_row", failed[1]);
  },
});

export const { insert, update, remove } = adjustments;
/** The same writes for a known user, for the MCP server. */
export const adjustmentWrites = { insert: adjustments.insertFor, update: adjustments.updateFor, remove: adjustments.removeFor };

/** Live payroll adjustments by payout date, then by when they were made. */
export const list = ownRowsQuery("payroll_adjustments", () => byKeys((a) => a.payout_date, (a) => a.created_at, (a) => a.id));
