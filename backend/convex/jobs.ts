import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { type MutationCtx, mutation } from "./_generated/server";
import { requireViewer } from "./lib/auth";
import { canonicalPayPeriodHistoryFix, isPayPeriodHistory, isPaydayHistory } from "./lib/mcp/payPeriod";
import { cancelShiftAdded } from "./lib/notify";
import { nextRevision } from "./lib/revision";
import { byKeys, ownRowsQuery } from "./lib/ownRows";
import { chars, reject, requireExpectedUser, syncedTable } from "./lib/syncWrite";

const PAY_START_DAY = /^([1-9]|1[0-9]|2[0-8])$/;
const PAYOUT_MONTH_OFFSET = /^[01]$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const PAYOUT_DELAY_DAYS = /^([0-9]|1[0-9]|2[0-7])$/;

/** jobs_pay_period_valid. Postgres compares the values as text, so 5 and "5" both pass. */
function validPayPeriod(value: unknown): boolean {
  if (value === undefined) return true;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const p = value as Record<string, unknown>;
  const text = (k: string) => (typeof p[k] === "string" || typeof p[k] === "number" ? String(p[k]) : "");
  const keys = Object.keys(p).sort().join(",");
  if (p.type === "monthly") {
    return (
      keys === "payoutMonthOffset,startDay,type" &&
      PAY_START_DAY.test(text("startDay")) &&
      PAYOUT_MONTH_OFFSET.test(text("payoutMonthOffset"))
    );
  }
  if (p.type === "biweekly") {
    return (
      keys === "anchorEnd,payoutDelayDays,type" &&
      ISO_DATE.test(text("anchorEnd")) &&
      PAYOUT_DELAY_DAYS.test(text("payoutDelayDays"))
    );
  }
  return false;
}

const isLive = (job: Pick<Doc<"jobs">, "deleted_at" | "archived_at">) => job.deleted_at === undefined && job.archived_at === undefined;

async function userJobs(ctx: MutationCtx, userId: string) {
  return await ctx.db
    .query("jobs")
    .withIndex("by_user_revision", (q) => q.eq("user_id", userId))
    .collect();
}

async function userSettings(ctx: MutationCtx, userId: string) {
  return await ctx.db
    .query("user_settings")
    .withIndex("by_user_revision", (q) => q.eq("user_id", userId))
    .unique();
}

const jobs = syncedTable(
  "jobs",
  {
    defaults: async (ctx, userId) => ({
      is_default: false,
      sort_order: 0,
      payroll_day: 15,
      monthly_goal: 20000,
      currency: (await userSettings(ctx, userId))?.currency ?? "kr",
    }),

    // Old builds write pay_period alone, which can leave the last history entry equal to it.
    canonicalize: (job) => canonicalPayPeriodHistoryFix(job),

    check: async (ctx, job, prev) => {
      if (chars(job.name) < 1 || chars(job.name) > 100) reject("invalid_row", "jobs_name_check");
      if (job.color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(job.color)) {
        reject("invalid_row", "jobs_color_check");
      }
      if (job.payroll_day !== undefined && !(job.payroll_day >= 1 && job.payroll_day <= 31)) {
        reject("invalid_row", "jobs_payroll_day_check");
      }
      if (!validPayPeriod(job.pay_period)) reject("invalid_row", "jobs_pay_period_valid");
      if (job.pay_period_history !== undefined && !isPayPeriodHistory(job.pay_period_history)) {
        reject("invalid_row", "jobs_pay_period_history_valid");
      }
      if (job.payday_history !== undefined && !isPaydayHistory(job.payday_history)) {
        reject("invalid_row", "jobs_payday_history_valid");
      }
      if (prev !== null && prev.currency !== job.currency) reject("currency_immutable");
      // idx_jobs_default: one live default job per user.
      if (job.is_default && isLive(job)) {
        const other = (await userJobs(ctx, job.user_id)).find(
          (j) => j.id !== job.id && j.is_default && isLive(j),
        );
        if (other !== undefined) reject("default_job_exists");
      }
    },

    // sync_default_job_to_legacy_settings: the default job's pay settings live in
    // user_settings too, for older code that still reads them there.
    afterWrite: async (ctx, job, changed) => {
      const mirrored = ["payroll_day", "half_tax_month", "monthly_goal", "is_default", "currency"];
      if (!job.is_default || !mirrored.some((k) => changed.has(k))) return;
      const settings = await userSettings(ctx, job.user_id);
      if (settings === null) return;
      await ctx.db.patch(settings._id, {
        payroll_day: job.payroll_day,
        half_tax_month: job.half_tax_month,
        monthly_goal: job.monthly_goal,
        currency: job.currency,
        updated_at: new Date().toISOString(),
        revision: await nextRevision(ctx),
      });
    },

    // prevent_job_delete_with_active_dependents
    beforeRemove: async (ctx, job) => {
      const live = <R extends { deleted_at?: string }>(rows: R[]) =>
        rows.some((r) => r.deleted_at === undefined);
      const byJob = (t: "user_shifts" | "recurring_shifts" | "payroll_adjustments") =>
        ctx.db
          .query(t)
          .withIndex("by_job", (q) => q.eq("job_id", job.id))
          .collect();
      if (live(await byJob("user_shifts"))) {
        reject("job_has_active_dependents", "cannot delete job with active shifts");
      }
      if (live(await byJob("recurring_shifts"))) {
        reject("job_has_active_dependents", "cannot delete job with active recurring shifts");
      }
      if (live(await byJob("payroll_adjustments"))) {
        reject("job_has_active_dependents", "cannot delete job with active payroll adjustments");
      }
    },

    // set_wage_snapshots_deleted_at_from_job
    afterRemove: async (ctx, job) => {
      const snapshots = await ctx.db
        .query("wage_snapshots")
        .withIndex("by_job", (q) => q.eq("job_id", job.id))
        .collect();
      for (const s of snapshots) {
        if (s.deleted_at === job.deleted_at) continue;
        await ctx.db.patch(s._id, {
          deleted_at: job.deleted_at,
          updated_at: job.updated_at,
          revision: await nextRevision(ctx),
        });
      }
    },

    removePatch: { is_default: false },
  },
  ["is_default", "sort_order", "currency"],
);

export const { insert, update, remove } = jobs;
/** The same writes for a known user, for the MCP server. */
export const jobWrites = { insert: jobs.insertFor, update: jobs.updateFor, remove: jobs.removeFor };
/** `jobs:update`'s row arguments, for mutations that update a job together with other rows. */
export const jobUpdateArgs = jobs.updateArgs;

/**
 * Makes a live job the one default, for the web. iOS swaps the flag in one store transaction
 * (LocalStoreActor.setJobDefault). As two calls, a failure or a closed tab between them left the
 * account without a default job, and shifts without a job dropped out of the payout cards.
 */
export const setDefault = mutation({
  args: { expected_user_id: v.string(), id: v.string(), payroll_revision: v.optional(v.string()) },
  handler: async (ctx, { expected_user_id, id, payroll_revision }) => {
    const { user } = await requireViewer(ctx);
    requireExpectedUser(user.id, expected_user_id);
    const live = (await userJobs(ctx, user.id)).filter(isLive);
    const target = live.find((job) => job.id === id);
    if (target === undefined) reject("job_not_available");
    // The old default goes first, or the check refuses a second live default.
    const changes = [...live.filter((job) => job.id !== id && job.is_default), ...(target.is_default ? [] : [target])];
    for (const job of changes) {
      await jobs.updateFor(ctx, user.id, { id: job.id, expected_revision: job.revision, set: { is_default: job.id === id }, payroll_revision });
    }
    return null;
  },
});

/**
 * Live jobs, archived ones included, in the app's order: sort_order, then name. The app
 * compares names with localizedStandardCompare, which counts digits as numbers and
 * follows the device language, so this uses the user's app language.
 */
export const list = ownRowsQuery("jobs", (user) => {
  const names = nameCollator(user.locale);
  const byId = byKeys<{ id: string }>((job) => job.id);
  return (a, b) => a.sort_order - b.sort_order || names.compare(a.name, b.name) || byId(a, b);
});

function nameCollator(locale: string | undefined) {
  try {
    return new Intl.Collator(locale ?? "nb", { numeric: true });
  } catch {
    return new Intl.Collator("nb", { numeric: true });
  }
}

const historyTables = ["user_shifts", "recurring_shifts", "payroll_adjustments", "wage_snapshots"] as const;

/**
 * Port of delete_archived_job. Without a token it returns what would be deleted and a
 * confirmation token. With the token it soft-deletes the archived job and all its live
 * history, unless any of those rows changed since the preview. A retry after a lost
 * success response returns the earlier deletion instead of failing.
 */
export async function deleteArchivedFor(
  ctx: MutationCtx,
  userId: string,
  { job_id, confirmation_token }: { job_id: string; confirmation_token?: string },
) {
  const job = await ctx.db
    .query("jobs")
    .withIndex("by_uuid", (q) => q.eq("id", job_id))
    .unique();
  if (job === null || job.user_id !== userId) reject("not_found", "workplace not found");

  const receipt = {
    job_id: job.id,
    user_id: job.user_id,
    job_name: job.name,
    job_revision: job.revision,
  };
  if (job.deleted_at !== undefined) {
    if (confirmation_token === undefined) reject("not_found", "workplace not found");
    return {
      ...receipt,
      confirmation_token,
      user_shifts: 0,
      recurring_shifts: 0,
      payroll_adjustments: 0,
      wage_snapshots: 0,
      deleted_at_epoch: Date.parse(job.deleted_at) / 1000,
    };
  }
  if (job.archived_at === undefined || job.is_default) {
    reject("not_archived", "archive the workplace before deleting it");
  }

  const history = Object.fromEntries(
    await Promise.all(
      historyTables.map(async (t) => {
        const rows = await ctx.db
          .query(t)
          .withIndex("by_job", (q) => q.eq("job_id", job.id))
          .collect();
        return [t, rows.filter((r) => r.user_id === userId && r.deleted_at === undefined)] as const;
      }),
    ),
  ) as { [T in (typeof historyTables)[number]]: Doc<T>[] };

  // Every write gives its row a revision above all earlier ones. An added or edited
  // row raises the highest revision, and a deleted one leaves the live history, so
  // the count drops. Either changes the token.
  const live = Object.values(history).flat();
  const token = `${Math.max(job.revision, ...live.map((r) => r.revision))}:${live.length}`;
  const result = {
    ...receipt,
    confirmation_token: token,
    user_shifts: history.user_shifts.length,
    recurring_shifts: history.recurring_shifts.length,
    payroll_adjustments: history.payroll_adjustments.length,
    wage_snapshots: history.wage_snapshots.length,
    deleted_at_epoch: null as number | null,
  };
  if (confirmation_token === undefined) return result;
  if (confirmation_token !== token) {
    reject("history_changed", "workplace history changed; review deletion again");
  }

  const now = new Date();
  const deletedAt = now.toISOString();
  for (const row of live) {
    await ctx.db.patch(row._id, {
      deleted_at: deletedAt,
      updated_at: deletedAt,
      revision: await nextRevision(ctx),
    });
  }
  for (const shift of history.user_shifts) await cancelShiftAdded(ctx, shift);
  const jobRevision = await nextRevision(ctx);
  await ctx.db.patch(job._id, {
    deleted_at: deletedAt,
    is_default: false,
    updated_at: deletedAt,
    revision: jobRevision,
  });
  return { ...result, job_revision: jobRevision, deleted_at_epoch: now.getTime() / 1000 };
}

export const deleteArchived = mutation({
  args: { job_id: v.string(), confirmation_token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { user } = await requireViewer(ctx);
    return await deleteArchivedFor(ctx, user.id, args);
  },
});
