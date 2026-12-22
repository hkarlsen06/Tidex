import { expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { internal } from "../convex/_generated/api";
import { tariffCatalogue } from "../convex/lib/tariffCatalogue";
import type { SupplementRule } from "../convex/lib/shared/payroll/types";
import schema from "../convex/schema";

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

const USER = "00000000-0000-4000-8000-000000000001";
const JOB = "00000000-0000-4000-8000-000000000002";
const SNAPSHOT = "00000000-0000-4000-8000-000000000003";
const EXCLUDED = ["00000000-0000-4000-8000-0000000000ff"];
const version = (id: string) => tariffCatalogue.find((entry) => entry.type.id === id)!.version;
const retail = version("hk_retail");

const local = (extra: Partial<SupplementRule>): SupplementRule => ({
  days: [1, 2, 3, 4, 5],
  from: "19:00",
  to: "20:00",
  rate: 30,
  origin: "local",
  ...extra,
});

async function proposalFor(localRules: SupplementRule[], overtime?: unknown, agreement = retail) {
  const t = convexTest(schema, modules);
  const now = "2026-12-15T00:00:00.000Z";
  await t.run(async (ctx) => {
    await ctx.db.insert("jobs", {
      id: JOB,
      user_id: USER,
      name: "Shop",
      is_default: true,
      sort_order: 0,
      currency: "kr",
      created_at: now,
      updated_at: now,
      revision: 1,
    });
    await ctx.db.insert("wage_snapshots", {
      id: SNAPSHOT,
      user_id: USER,
      job_id: JOB,
      hourly_wage: agreement.rates["1"]!,
      wage_level: 1,
      tariff_type_id: agreement.tariff_type_id,
      supplements: { rules: [...agreement.supplements.rules, ...localRules] },
      overtime: overtime ?? agreement.overtime,
      updated_at: now,
      revision: 1,
    });
  });
  return t.query(internal.tariffMaintenance.correctionProposal, {
    job_id: JOB,
    expected_snapshot_id: SNAPSHOT,
    expected_revision: 1,
    from_date: agreement.effective_date,
    exclude_user_ids: EXCLUDED,
  });
}

test("a proposal asks for review of a kept local rule that stacks on a proposed agreement rule", async () => {
  const proposal = await proposalFor([local({ stackingGroup: "add-on:11111111-1111-4111-8111-111111111111" })]);
  const stacking = proposal.requires_review.filter((item) => item.startsWith("Local supplement"));
  expect(stacking).toEqual([
    "Local supplement (Mon, Tue, Wed, Thu, Fri 19:00-20:00, 30 kr/h) would be paid on top of the proposed agreement supplement for the same hours " +
      "(Mon, Tue, Wed, Thu, Fri 18:00-21:00, 22 kr/h; certain dates 00:00-24:00, 115 kr/h; certain dates 13:15-24:00, 100%). Ask the user whether their employer pays both.",
  ]);
  expect(proposal.changes.local_rules_kept).toBe(1);
});

test("a local rule that competes with the agreement's or lies elsewhere adds no review item", async () => {
  const elsewhere = local({ from: "00:00", to: "06:00", stackingGroup: "add-on:22222222-2222-4222-8222-222222222222" });
  // Butikkoverenskomsten pays nothing at night, where retail pays whole red days.
  for (const proposal of [await proposalFor([local({})]), await proposalFor([local({}), elsewhere], undefined, version("butikk_nho"))]) {
    expect(proposal.requires_review.some((item) => item.startsWith("Local supplement"))).toBe(false);
  }
});

test("a proposal keeps overtime the user changed and marks the agreement's own", async () => {
  const own = { ...retail.overtime!, weeklyThresholdHours: 35, followsAgreement: false };
  expect((await proposalFor([], own)).proposed.overtime).toEqual(own);
  const { dailyThresholdHours: _daily, ...beforeDaily } = retail.overtime!;
  expect((await proposalFor([], beforeDaily)).proposed.overtime).toEqual({ ...retail.overtime!, followsAgreement: true });
});
