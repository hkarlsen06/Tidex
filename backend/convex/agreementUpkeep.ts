import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import { upkeepAgreement, upkeepEntry, type Upkeep, type UpkeepAgreement } from "./lib/agreementUpkeep";
import { PAYROLL_REVISION } from "./lib/payrollCompatibility";
import { tariffCatalogue } from "./lib/tariffCatalogue";
import { wageSnapshotWrites } from "./wageSnapshots";

// Applies catalogue corrections to the agreement rules saved pay entries copied, with no
// confirmation, as docs/payroll-history.md asks. A nightly cron runs it. Each write bumps the
// row's revision, so every device pulls the corrected entry.

const PAGE = 100;

/**
 * Whose entries `run` may change, from AGREEMENT_UPKEEP_USERS: "all", or user ids separated by
 * commas. Unset changes nothing, so a deployment writes only after an operator has read `preview`.
 */
export function upkeepUsers(): "all" | Set<string> {
  const value = process.env.AGREEMENT_UPKEEP_USERS?.trim() ?? "";
  if (value === "all") return "all";
  return new Set(value.split(",").map((id) => id.trim().toLowerCase()).filter((id) => id !== ""));
}

async function agreements(ctx: QueryCtx): Promise<Map<string, UpkeepAgreement>> {
  const legacy = await ctx.db.query("tariff_versions").collect();
  return new Map(
    tariffCatalogue.map((entry) => [
      entry.type.id,
      upkeepAgreement(entry.version, legacy.filter((row) => row.tariff_type_id === entry.type.id)),
    ]),
  );
}

type Planned = { snapshot: Doc<"wage_snapshots">; upkeep: Upkeep };

/** One page of agreement entries with what the upkeep would do to each. */
async function planPage(ctx: QueryCtx, cursor: string | null) {
  const page = await ctx.db.query("wage_snapshots").paginate({ cursor, numItems: PAGE });
  const known = await agreements(ctx);
  const planned: Planned[] = [];
  for (const snapshot of page.page) {
    if (snapshot.deleted_at !== undefined || snapshot.tariff_type_id === undefined) continue;
    const agreement = known.get(snapshot.tariff_type_id);
    if (agreement !== undefined) planned.push({ snapshot, upkeep: upkeepEntry(snapshot, agreement) });
  }
  // Outcomes per agreement, such as `overtime_user` for overtime the user owns.
  const counts: Counts = {};
  for (const { snapshot, upkeep } of planned) {
    const bucket = (counts[snapshot.tariff_type_id!] ??= {});
    for (const key of [`overtime_${upkeep.overtime}`, `supplements_${upkeep.supplements}`]) bucket[key] = (bucket[key] ?? 0) + 1;
  }
  // Entries whose rules match no definition Tidex knows. The upkeep leaves them as they are.
  const unrecognised = planned
    .filter(({ upkeep }) => upkeep.overtime === "unrecognised" || upkeep.supplements === "unrecognised")
    .map(({ snapshot }) => snapshot.id);
  return { planned, counts, unrecognised, cursor: page.continueCursor, done: page.isDone };
}

const changes = ({ upkeep }: Planned) => Object.keys(upkeep.set).length > 0;

/**
 * Corrects one page of agreement entries for the users AGREEMENT_UPKEEP_USERS names, logs what it
 * did, and schedules the next page. It always starts from the first page, and running it again
 * changes nothing, so a rerun also finishes a run that stopped partway.
 */
export const run = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, { cursor }) => {
    const users = upkeepUsers();
    if (users !== "all" && users.size === 0) {
      console.log("agreement upkeep is off: AGREEMENT_UPKEEP_USERS is not set");
      return { off: true as const };
    }
    const page = await planPage(ctx, cursor ?? null);
    const changed: string[] = [];
    const failed: { id: string; error: string }[] = [];
    let held = 0;
    for (const planned of page.planned.filter(changes)) {
      const { snapshot, upkeep } = planned;
      if (users !== "all" && !users.has(snapshot.user_id.toLowerCase())) {
        held++;
        continue;
      }
      // A row the write checks refuse, such as an old duplicate date, keeps its rules and doesn't stop the run.
      // The checks throw before the row is written.
      try {
        const result = await wageSnapshotWrites.update(ctx, snapshot.user_id, {
          id: snapshot.id,
          expected_revision: snapshot.revision,
          set: upkeep.set,
          payroll_revision: PAYROLL_REVISION,
        });
        if (result.status === "ok") changed.push(snapshot.id);
        else failed.push({ id: snapshot.id, error: result.status });
      } catch (error) {
        failed.push({ id: snapshot.id, error: String(error) });
      }
    }
    if (!page.done) await ctx.scheduler.runAfter(0, internal.agreementUpkeep.run, { cursor: page.cursor });
    const report = { changed, failed, held, unrecognised: page.unrecognised, counts: page.counts, done: page.done };
    console[failed.length > 0 ? "warn" : "log"](`agreement upkeep page ${JSON.stringify(report)}`);
    return report;
  },
});

type Counts = Record<string, Record<string, number>>;
type PreviewWrite = { id: string; user_id: string; tariff_type_id: string; from_date: string | null; set: Upkeep["set"] };
type PreviewPage = { writes: PreviewWrite[]; counts: Counts; unrecognised: string[]; cursor: string; done: boolean };

/** What `run` would change on one page, for every user, without writing. */
export const previewPage = internalQuery({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }): Promise<PreviewPage> => {
    const page = await planPage(ctx, cursor);
    const writes = page.planned.filter(changes).map(({ snapshot, upkeep }) => ({
      id: snapshot.id,
      user_id: snapshot.user_id,
      tariff_type_id: snapshot.tariff_type_id!,
      from_date: snapshot.from_date ?? null,
      set: upkeep.set,
    }));
    return { writes, counts: page.counts, unrecognised: page.unrecognised, cursor: page.cursor, done: page.done };
  },
});

/** What `run` would change across every page, for every user, without writing. */
export const preview = internalAction({
  args: {},
  handler: async (ctx): Promise<{ counts: Counts; unrecognised: string[]; writes: PreviewWrite[] }> => {
    const writes: PreviewWrite[] = [];
    const unrecognised: string[] = [];
    const counts: Counts = {};
    let cursor: string | null = null;
    for (;;) {
      const page: PreviewPage = await ctx.runQuery(internal.agreementUpkeep.previewPage, { cursor });
      writes.push(...page.writes);
      unrecognised.push(...page.unrecognised);
      for (const [tariff, outcomes] of Object.entries(page.counts)) {
        const bucket = (counts[tariff] ??= {});
        for (const [key, n] of Object.entries(outcomes)) bucket[key] = (bucket[key] ?? 0) + n;
      }
      if (page.done) break;
      cursor = page.cursor;
    }
    return { counts, unrecognised, writes };
  },
});
