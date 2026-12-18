import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { jobUpdateArgs, jobWrites } from "./jobs";
import { requireViewer } from "./lib/auth";
import { byKeys, ownRowsQuery } from "./lib/ownRows";
import { requirePayrollRevision } from "./lib/payrollCompatibility";
import { isValidDailyThreshold, isValidDailyThresholdFrom, PAY_LIMITS } from "./lib/shared/payroll/limits";
import { rulesWithMidnightEnds } from "./lib/shared/payroll/midnightEnds";
import { isValidWageAddition } from "./lib/shared/payroll/wageAddition";
import { publicRow, reject, requireExpectedUser, requireLiveJob, syncedTable } from "./lib/syncWrite";

/** Supplements saved with a 00:00 end, from an older build, are kept ending at 24:00. */
const midnightSupplements = (supplements: unknown) => {
  const rules = rulesWithMidnightEnds(supplements);
  return rules === undefined ? {} : { supplements: rules };
};

const snapshots = syncedTable("wage_snapshots", {
  canonicalize: (snapshot, prev, changed) => ({
    ...(changed.has("supplements") ? midnightSupplements(snapshot.supplements) : {}),
    ...(snapshot.wage_addition !== undefined && dropsWageAddition(snapshot, prev, changed) ? { wage_addition: undefined } : {}),
    // Only a fixed break has a start time, so another method drops a leftover one.
    ...(snapshot.break_method !== "fixed_offset" && snapshot.break_offset_minutes !== undefined
      ? { break_offset_minutes: undefined }
      : {}),
    // Custom pay follows no agreement. An older build that switches an entry to custom pay leaves the
    // agreement's marker and daily limit in place, and saw no limit, so both go.
    ...(snapshot.tariff_type_id === undefined && overtimeField(snapshot.overtime, "followsAgreement") !== undefined
      ? { overtime: customOvertime(snapshot.overtime) }
      : {}),
  }),
  check: async (ctx, snapshot, _prev, changed) => {
    if (changed.has("job_id")) await requireLiveJob(ctx, snapshot.user_id, snapshot.job_id);
    const addition = snapshot.wage_addition;
    if (changed.has("wage_addition") && addition !== undefined && !isValidWageAddition(addition)) {
      reject("invalid_row", "wage_snapshots_wage_addition_check");
    }
    const tax = snapshot.tax_percentage;
    if (tax !== undefined && !(tax >= 0 && tax <= 100)) {
      reject("invalid_row", "wage_snapshots_tax_percentage_check");
    }
    // Older builds offered narrower ranges than these, and rows they saved stay valid. The checks
    // keep out values the two engines would read differently, or that iOS cannot decode.
    const threshold = snapshot.break_threshold_hours;
    if (changed.has("break_threshold_hours") && threshold != null && !(Number.isFinite(threshold) && threshold >= 0 && threshold <= 24)) {
      reject("invalid_row", "wage_snapshots_break_threshold_check");
    }
    const minutes = snapshot.break_deduction_minutes;
    if (changed.has("break_deduction_minutes") && minutes != null && !(Number.isInteger(minutes) && minutes >= 0 && minutes <= 24 * 60)) {
      reject("invalid_row", "wage_snapshots_break_minutes_check");
    }
    const offset = snapshot.break_offset_minutes;
    const { min, max } = PAY_LIMITS.breakOffsetMinutes;
    if (
      snapshot.break_method === "fixed_offset" &&
      !(Number.isInteger(offset) && offset! >= min && offset! <= max)
    ) {
      reject("invalid_row", "wage_snapshots_break_offset_check");
    }
    // Both engines turn a job's overtime off when its daily limit is unreadable.
    const daily = overtimeField(snapshot.overtime, "dailyThresholdHours");
    if (changed.has("overtime") && daily != null && !(typeof daily === "number" && isValidDailyThreshold(daily))) {
      reject("invalid_row", "wage_snapshots_overtime_daily_check");
    }
    const dailyFrom = overtimeField(snapshot.overtime, "dailyThresholdFrom");
    if (changed.has("overtime") && dailyFrom != null && !isValidDailyThresholdFrom(dailyFrom)) {
      reject("invalid_row", "wage_snapshots_overtime_daily_from_check");
    }
    // The payroll revision gate trusts this marker, and the agreement upkeep reads it.
    const follows = overtimeField(snapshot.overtime, "followsAgreement");
    if (changed.has("overtime") && follows !== undefined && typeof follows !== "boolean") {
      reject("invalid_row", "wage_snapshots_overtime_agreement_check");
    }
    // idx_wage_snapshots_baseline and idx_wage_snapshots_unique_date: one live snapshot
    // per job and from_date, where a missing from_date is the job's baseline.
    if (snapshot.deleted_at === undefined) {
      const clash = await ctx.db
        .query("wage_snapshots")
        .withIndex("by_user_job_from_date", (q) =>
          q
            .eq("user_id", snapshot.user_id)
            .eq("job_id", snapshot.job_id)
            .eq("from_date", snapshot.from_date),
        )
        .filter((q) => q.and(q.neq(q.field("id"), snapshot.id), q.eq(q.field("deleted_at"), undefined)))
        .first();
      if (clash !== null) reject("wage_snapshot_exists");
    }
  },
});

const WAGE_FIELDS = ["hourly_wage", "wage_level", "tariff_type_id"] as const;

/**
 * Whether a saved wage addition goes. Only an agreement entry with a level has one. A write that
 * changes the wage, level or agreement without setting or clearing the addition comes from an older
 * build, whose hourly_wage is then the whole wage. Sending an unchanged value is no change, because
 * older builds resend fields they marked dirty.
 */
export function dropsWageAddition(
  snapshot: { tariff_type_id?: string; wage_level?: number } & Record<string, unknown>,
  prev: Record<string, unknown> | null,
  changed: ReadonlySet<string>,
): boolean {
  if (snapshot.tariff_type_id === undefined || snapshot.wage_level === undefined) return true;
  if (changed.has("wage_addition") || prev === null) return false;
  return WAGE_FIELDS.some((key) => changed.has(key) && snapshot[key] !== prev[key]);
}

const overtimeField = (overtime: unknown, key: "dailyThresholdHours" | "dailyThresholdFrom" | "followsAgreement"): unknown =>
  typeof overtime === "object" && overtime !== null ? (overtime as Record<string, unknown>)[key] : undefined;

function customOvertime(overtime: unknown): unknown {
  const { followsAgreement, ...rest } = overtime as Record<string, unknown>;
  if (followsAgreement === true) {
    delete rest.dailyThresholdHours;
    delete rest.dailyThresholdFrom;
  }
  return rest;
}

export const { insert, update, remove } = snapshots;
/** The same writes for a known user, for the MCP server. */
export const wageSnapshotWrites = { insert: snapshots.insertFor, update: snapshots.updateFor, remove: snapshots.removeFor };

/**
 * One save from the web's pay editor: the wage change's snapshot writes in plan order, then the
 * job's payday and pay period. iOS commits these to its local store at once. As separate calls,
 * January's raise could save while February's carried-forward update failed, and a retry would
 * plan against the saved January and leave February at the old wage. Each row gets the checks of
 * insert and update. A refusal or a stale revision throws, so nothing is saved.
 *
 * The plan depends on every entry of the job, not only the ones it writes. A February entry
 * another device added after planning would keep the old wage. So the client sends the id and
 * revision of each live snapshot of the job it planned over. When the job's live snapshots
 * differ, nothing is saved and the reply returns them as a conflict.
 */
export const applyChange = mutation({
  args: {
    expected_user_id: v.string(),
    payroll_revision: v.optional(v.string()),
    job_id: v.string(),
    planned_over: v.array(v.object({ id: v.string(), revision: v.number() })),
    snapshots: v.array(
      v.union(
        v.object({ kind: v.literal("insert"), row: snapshots.insertRow }),
        v.object({ kind: v.literal("update"), ...snapshots.updateArgs }),
      ),
    ),
    job: v.optional(v.object(jobUpdateArgs)),
  },
  handler: async (ctx, { expected_user_id, payroll_revision, job_id, planned_over, snapshots: writes, job }) => {
    const { user } = await requireViewer(ctx);
    requireExpectedUser(user.id, expected_user_id);
    const live = (
      await ctx.db
        .query("wage_snapshots")
        .withIndex("by_user_job_from_date", (q) => q.eq("user_id", user.id).eq("job_id", job_id))
        .collect()
    ).filter((s) => s.deleted_at === undefined);
    const planned = new Map(planned_over.map((s) => [s.id, s.revision]));
    if (live.length !== planned.size || live.some((s) => planned.get(s.id) !== s.revision)) {
      requirePayrollRevision(payroll_revision, live);
      return { status: "conflict" as const, snapshots: live.map(publicRow) };
    }
    for (const write of writes) {
      const result =
        write.kind === "insert"
          ? await snapshots.insertFor(ctx, user.id, { row: write.row as Record<string, unknown> & { id: string }, payroll_revision })
          : await snapshots.updateFor(ctx, user.id, { id: write.id, expected_revision: write.expected_revision, set: write.set, clear: write.clear, payroll_revision });
      if (result.status === "conflict") reject("conflict");
    }
    if (job !== undefined && (await jobWrites.update(ctx, user.id, { ...job, payroll_revision })).status === "conflict") {
      reject("conflict");
    }
    return { status: "ok" as const };
  },
});

/** Live wage snapshots per job, the baseline (no from_date) first, then by from_date. */
export const list = ownRowsQuery("wage_snapshots", () => byKeys((s) => s.job_id, (s) => s.from_date, (s) => s.id));
