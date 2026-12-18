import { v, ConvexError } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { PAYROLL_REVISION } from "./lib/payrollCompatibility";
import { wageSnapshotWrites } from "./wageSnapshots";
import { CATALOGUE_REVISION, tariffCatalogue } from "./lib/tariffCatalogue";
import { publicRow } from "./lib/syncWrite";
import { upkeepAgreement, upkeepEntry } from "./lib/agreementUpkeep";
import { supplementLabel } from "./lib/mcp/pay";
import { supplementStackingConflicts } from "./lib/shared/payroll/supplementStacking";
import type { SupplementRule } from "./lib/shared/payroll/types";
import { roundToCents, wageAdditionFor, wageWithAddition } from "./lib/shared/payroll/wageAddition";

function requireDate(value: string) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  )
    throw new ConvexError("Invalid date");
}
function requireExclusions(ids: string[]) {
  if (
    ids.length === 0 ||
    ids.some(
      (id) =>
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          id,
        ),
    )
  )
    throw new ConvexError(
      "Explicitly exclude the App Review account before inspecting user wage setups",
    );
}

// Internal queries require the deployment admin key. App sessions cannot read the inventory or proposals.
export const inventory = internalQuery({
  args: {},
  handler: async (ctx) => ({
    types: await ctx.db.query("tariff_types").collect(),
    versions: await ctx.db.query("tariff_versions").collect(),
  }),
});

export const impact = internalQuery({
  args: {
    as_of: v.string(),
    exclude_user_ids: v.array(v.string()),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, { as_of, exclude_user_ids, cursor }) => {
    requireDate(as_of);
    requireExclusions(exclude_user_ids);
    const page = await ctx.db.query("jobs").paginate({ cursor, numItems: 100 });
    const counts: Record<
      string,
      {
        jobs: number;
        below_catalogue: number;
        at_catalogue: number;
        above_catalogue: number;
        unknown_category: number;
      }
    > = {};
    for (const job of page.page) {
      if (
        job.archived_at ||
        job.deleted_at ||
        exclude_user_ids.includes(job.user_id)
      )
        continue;
      const snapshots = await ctx.db
        .query("wage_snapshots")
        .withIndex("by_job", (q) => q.eq("job_id", job.id))
        .collect();
      const snapshot = snapshots
        .filter((s) => !s.deleted_at && (!s.from_date || s.from_date <= as_of))
        .sort((a, b) =>
          (b.from_date ?? "").localeCompare(a.from_date ?? ""),
        )[0];
      if (!snapshot?.tariff_type_id) continue;
      const entry = tariffCatalogue.find(
        (candidate) => candidate.type.id === snapshot.tariff_type_id,
      );
      const rate =
        snapshot.wage_level === undefined || snapshot.wage_level === null
          ? undefined
          : entry?.version.rates[String(snapshot.wage_level)];
      const bucket = (counts[snapshot.tariff_type_id] ??= {
        jobs: 0,
        below_catalogue: 0,
        at_catalogue: 0,
        above_catalogue: 0,
        unknown_category: 0,
      });
      bucket.jobs++;
      if (rate === undefined) bucket.unknown_category++;
      else if (snapshot.hourly_wage < rate - 0.005) bucket.below_catalogue++;
      else if (snapshot.hourly_wage > rate + 0.005) bucket.above_catalogue++;
      else bucket.at_catalogue++;
    }
    return { counts, cursor: page.continueCursor, done: page.isDone };
  },
});

/** Review items for the user's own rules that pay on top of a proposed agreement rule for the same hours. */
function stackingReviewItems(rules: SupplementRule[]): string[] {
  return supplementStackingConflicts(rules).map(
    ({ localIndex, agreementIndexes }) =>
      `Local supplement (${supplementLabel(rules[localIndex]!)}) would be paid on top of the proposed agreement supplement for the same hours (${agreementIndexes.map((i) => supplementLabel(rules[i]!)).join("; ")}). Ask the user whether their employer pays both.`,
  );
}

export const correctionProposal = internalQuery({
  args: {
    job_id: v.string(),
    expected_snapshot_id: v.string(),
    expected_revision: v.number(),
    from_date: v.string(),
    exclude_user_ids: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    requireDate(args.from_date);
    requireExclusions(args.exclude_user_ids);
    const job = await ctx.db
      .query("jobs")
      .withIndex("by_uuid", (q) => q.eq("id", args.job_id))
      .unique();
    if (
      !job ||
      job.archived_at ||
      job.deleted_at ||
      args.exclude_user_ids.includes(job.user_id)
    )
      throw new ConvexError("Job is unavailable or excluded");
    const rows = await ctx.db
      .query("wage_snapshots")
      .withIndex("by_job", (q) => q.eq("job_id", job.id))
      .collect();
    const source = rows
      .filter(
        (r) => !r.deleted_at && (!r.from_date || r.from_date <= args.from_date),
      )
      .sort((a, b) => (b.from_date ?? "").localeCompare(a.from_date ?? ""))[0];
    if (
      !source ||
      source.id !== args.expected_snapshot_id ||
      source.revision !== args.expected_revision
    )
      throw new ConvexError("Wage setup changed; regenerate the proposal");
    if (rows.some((r) => !r.deleted_at && r.from_date === args.from_date))
      throw new ConvexError("A snapshot already exists on the proposed date");
    const entry = tariffCatalogue.find(
      (e) => e.type.id === source.tariff_type_id,
    );
    if (!entry || source.wage_level === undefined || source.wage_level === null)
      throw new ConvexError(
        "No verified category; choose qualification and schedule in the app",
      );
    const rate = entry.version.rates[String(source.wage_level)];
    if (
      rate === undefined ||
      args.from_date < entry.version.effective_date ||
      args.from_date > entry.version.valid_through
    )
      throw new ConvexError("Category or date is outside verified coverage");
    // A wage addition is the user's own and carries into the new period on top of its rate.
    const proposedWage =
      source.wage_addition === undefined
        ? Math.max(source.hourly_wage, rate)
        : wageWithAddition(rate, source.wage_addition);
    // The user's local rules stay on top of the new agreement rules.
    const local = ((source.supplements as { rules?: SupplementRule[] } | undefined)?.rules ?? []).filter(
      (rule) => rule.origin === "local",
    );
    const supplements = { rules: [...entry.version.supplements.rules, ...local] };
    // Overtime the user changed stays. Overtime that follows the agreement takes the new version's.
    const legacy = await ctx.db
      .query("tariff_versions")
      .withIndex("by_type_effective_date", (q) => q.eq("tariff_type_id", entry.type.id))
      .collect();
    const followed = upkeepEntry(
      { overtime: source.overtime, supplements: source.supplements },
      upkeepAgreement(entry.version, legacy),
    ).overtime;
    const overtime =
      followed === "current" || followed === "corrected"
        ? { ...entry.version.overtime, followsAgreement: true }
        : source.overtime;
    return {
      revision: CATALOGUE_REVISION,
      writes: 0,
      job_id: job.id,
      source_snapshot_id: source.id,
      expected_revision: source.revision,
      original: publicRow(source),
      proposed: {
        ...publicRow(source),
        id: null,
        from_date: args.from_date,
        hourly_wage: proposedWage,
        supplements,
        overtime,
      },
      changes: {
        hourly_wage: { before: source.hourly_wage, after: proposedWage },
        supplements: {
          before: source.supplements,
          after: supplements,
        },
        local_rules_kept: local.length,
        overtime: { before: source.overtime, after: overtime },
      },
      requires_review: [
        "Confirm employment agreement, category and schedule",
        "Reconcile custom supplements rather than replacing them",
        "Check that kept local supplements don't duplicate a new agreement rule",
        ...stackingReviewItems(supplements.rules),
        "Release compatible clients before applying rich payroll rules",
        "Earlier periods keep their saved wages. Back pay for them is a separate reviewed operation",
      ],
    };
  },
});

const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];
const LIMITING_KEYS = [
  "percent",
  "dates",
  "excludedDates",
  "shiftStartDates",
  "excludedShiftStartDates",
  "shiftStartBefore",
  "minimumRate",
  "percentageBaseRate",
] as const;

/**
 * A local rule that pays a fixed rate for every hour of every day, with no date limits: a raise
 * the user entered as a supplement because the editors forced the agreement's table rate.
 */
export function isWageTopUp(rule: SupplementRule): boolean {
  return (
    rule.origin === "local" &&
    typeof rule.rate === "number" &&
    Number.isFinite(rule.rate) &&
    rule.rate > 0 &&
    (rule.from === "00:00" || rule.from === "00:01") &&
    (rule.to === "23:59" || rule.to === "24:00") &&
    ALL_DAYS.every((day) => rule.days?.includes(day)) &&
    LIMITING_KEYS.every((key) => rule[key] === undefined || rule[key] === null)
  );
}

type TopUpEntry = {
  user_id: string;
  job_id: string;
  snapshot_id: string;
  from_date: string | null;
  rate: number;
  hourly_wage: { before: number; after: number };
  wage_addition: { before: number | null; after: number | null };
  status: "planned" | "moved" | "conflict" | "failed";
  error?: string;
};

/**
 * Moves all-day local top-ups on agreement entries into the entry's own wage: raises
 * `hourly_wage` by the rule's rate, adds the rate to `wage_addition` and removes the rule. Older
 * builds price from `hourly_wage`, so they handle the result. One page per call; pass the returned
 * cursor until `done`. `dryRun` lists the entries without writing.
 */
export const moveWageTopUps = internalMutation({
  args: {
    dryRun: v.boolean(),
    exclude_user_ids: v.array(v.string()),
    cursor: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, { dryRun, exclude_user_ids, cursor }) => {
    requireExclusions(exclude_user_ids);
    const page = await ctx.db.query("wage_snapshots").paginate({ cursor: cursor ?? null, numItems: 200 });
    const entries: TopUpEntry[] = [];
    for (const snapshot of page.page) {
      if (
        snapshot.deleted_at !== undefined ||
        snapshot.tariff_type_id === undefined ||
        snapshot.wage_level === undefined ||
        exclude_user_ids.includes(snapshot.user_id)
      )
        continue;
      const rules = (snapshot.supplements as { rules?: SupplementRule[] } | undefined)?.rules ?? [];
      const topUps = rules.filter(isWageTopUp);
      if (topUps.length === 0) continue;
      const rate = roundToCents(topUps.reduce((sum, rule) => sum + rule.rate!, 0));
      const addition = wageAdditionFor(rate + (snapshot.wage_addition ?? 0), 0);
      const hourlyWage = roundToCents(snapshot.hourly_wage + rate);
      const entry: TopUpEntry = {
        user_id: snapshot.user_id,
        job_id: snapshot.job_id,
        snapshot_id: snapshot.id,
        from_date: snapshot.from_date ?? null,
        rate,
        hourly_wage: { before: snapshot.hourly_wage, after: hourlyWage },
        wage_addition: { before: snapshot.wage_addition ?? null, after: addition ?? null },
        status: "planned",
      };
      entries.push(entry);
      if (dryRun) continue;
      try {
        const result = await wageSnapshotWrites.update(ctx, snapshot.user_id, {
          id: snapshot.id,
          expected_revision: snapshot.revision,
          set: {
            hourly_wage: hourlyWage,
            ...(addition === undefined ? {} : { wage_addition: addition }),
            supplements: { ...(snapshot.supplements as object), rules: rules.filter((rule) => !isWageTopUp(rule)) },
          },
          clear: addition === undefined ? ["wage_addition"] : [],
          payroll_revision: PAYROLL_REVISION,
        });
        entry.status = result.status === "ok" ? "moved" : "conflict";
      } catch (error) {
        entry.status = "failed";
        entry.error = String(error);
      }
    }
    return { entries, cursor: page.continueCursor, done: page.isDone };
  },
});
