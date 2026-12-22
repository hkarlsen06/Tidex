import { ConvexError } from "convex/values";
import type { MutationCtx } from "../_generated/server";
import { rowForBuild } from "./olderBuilds";
import { PAYROLL_REVISION } from "./shared/payroll/revision";

export { PAYROLL_REVISION };

/**
 * Payroll revisions are "YYYY-MM" strings, so they compare as strings. A client that sends
 * revision R understands every pay rule introduced in R or earlier. Builds that send none
 * understand only the original rules.
 */
const REVIEWED_RULES = "2026-11";
/**
 * Local supplements on top of an agreement, breaks at a fixed time after shift start, and a daily
 * overtime threshold with its start day. Older builds drop an unknown overtime key and would pay a
 * different amount of overtime.
 * An agreement's own daily threshold (`followsAgreement: true`) needs no newer build: older builds
 * count weekly overtime only, as they always have, and the agreement upkeep restores the threshold
 * if one of them saves the entry without it.
 */
const DECEMBER_2026_RULES = "2026-12";

const ruleFields = new Map<string, string>([
  ["stackingGroup", REVIEWED_RULES],
  ["dates", REVIEWED_RULES],
  ["excludedDates", REVIEWED_RULES],
  ["shiftStartDates", REVIEWED_RULES],
  ["shiftStartBefore", REVIEWED_RULES],
  ["excludedShiftStartDates", REVIEWED_RULES],
  ["minimumRate", REVIEWED_RULES],
  ["percentageBaseRate", REVIEWED_RULES],
  ["retainedSupplements", REVIEWED_RULES],
  ["origin", DECEMBER_2026_RULES],
  ["dailyThresholdHours", DECEMBER_2026_RULES],
  ["dailyThresholdFrom", DECEMBER_2026_RULES],
]);
const agreementDailyFields = new Set(["dailyThresholdHours", "dailyThresholdFrom"]);

const later = (a: string | undefined, b: string | undefined) =>
  a === undefined ? b : b === undefined || a >= b ? a : b;

/** The oldest payroll revision that can calculate and keep everything in `value`, or undefined. */
export function requiredPayrollRevision(value: unknown): string | undefined {
  if (value === null || typeof value !== "object") return undefined;
  if (Array.isArray(value)) return value.reduce<string | undefined>((max, item) => later(max, requiredPayrollRevision(item)), undefined);
  let required: string | undefined;
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined || item === null) continue;
    const field = ruleFields.get(key);
    const fromAgreement = agreementDailyFields.has(key) && (value as { followsAgreement?: unknown }).followsAgreement === true;
    if (field !== undefined && !fromAgreement) required = later(required, field);
    if (key === "retainSupplements" && item === true) required = later(required, REVIEWED_RULES);
    if (key === "baseRate" && typeof item === "number" && "weeklyThresholdHours" in value) {
      required = later(required, REVIEWED_RULES);
    }
    if (key === "premiumBaseMultiplier" && typeof item === "number" && item !== 1) {
      required = later(required, REVIEWED_RULES);
    }
    // Older builds read an unknown method as proportional, which moves the break's pay.
    if (key === "break_method" && item === "fixed_offset") required = later(required, DECEMBER_2026_RULES);
    required = later(required, requiredPayrollRevision(item));
  }
  return required;
}

/** Whether a client sending `revision` can calculate and keep everything in `value`. */
export function supportsPayroll(revision: string | undefined, value: unknown): boolean {
  const required = requiredPayrollRevision(value);
  return required === undefined || (revision !== undefined && revision >= required);
}

/** Whether a client sending `revision` reads a `fixed_offset` break correctly. */
export function supportsFixedBreaks(revision: string | undefined): boolean {
  return revision !== undefined && revision >= DECEMBER_2026_RULES;
}

export function requirePayrollRevision(
  revision: string | undefined,
  value: unknown,
): void {
  if (!supportsPayroll(revision, value)) {
    throw new ConvexError({
      code: "payroll_update_required",
      message:
        "Update Tidex to use this job's pay rules. Your saved pay settings have not changed.",
    });
  }
}

export async function requireCompatibleJob(
  ctx: MutationCtx,
  userId: string,
  table: string,
  row: Record<string, unknown>,
  revision?: string,
): Promise<void> {
  if (revision !== undefined && revision >= PAYROLL_REVISION) return;
  requirePayrollRevision(revision, rowForBuild(revision, row));
  const jobId = table === "jobs" ? row.id : row.job_id;
  if (
    typeof jobId !== "string" ||
    !["jobs", "user_shifts", "recurring_shifts", "wage_snapshots"].includes(
      table,
    )
  )
    return;
  const snapshots = await ctx.db
    .query("wage_snapshots")
    .withIndex("by_user_job_from_date", (q) =>
      q.eq("user_id", userId).eq("job_id", jobId),
    )
    .collect();
  requirePayrollRevision(
    revision,
    snapshots.filter((snapshot) => snapshot.deleted_at === undefined).map((snapshot) => rowForBuild(revision, snapshot)),
  );
}
