import { afterEach, describe, expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { api, internal } from "../convex/_generated/api";
import type { OvertimeConfig, SupplementRule } from "../convex/lib/shared/payroll/types";
import { rowForBuild } from "../convex/lib/olderBuilds";
import { tariffCatalogue } from "../convex/lib/tariffCatalogue";
import { supersededDefinitions } from "../convex/lib/tariffCatalogue/history";
import { retailDateLists } from "../convex/lib/tariffCatalogue/retailHolidays";
import schema from "../convex/schema";

// Phones on builds before 3.1.2, on accounts with an HK retail job. Those builds send no payroll
// revision and drop every field their parser doesn't know, `dates` among them, so a dated rule that
// reached one would pay every day. OldPhone keeps exactly the fields 3.1.1 does.

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

type Json = Record<string, any>;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const USER = id(1);
const FRIEND = id(2);
const SHOP = id(3);
const ENTRY = id(4);
const now = "2026-12-22T12:00:00.000Z";

// The definitions this branch corrects and what replaces them, read by what they hold, so the same
// tests cover the branch that undoes the rules.
const retail = tariffCatalogue.find((entry) => entry.type.id === "hk_retail")!.version;
const definitions = [retail, ...supersededDefinitions.filter((d) => d.tariff_type_id === "hk_retail" && d.supplements !== undefined)] as {
  supplements: { rules: SupplementRule[] };
  overtime: OvertimeConfig;
}[];
const isDated = (rule: Json) => rule.dates != null;
const full = definitions.find((d) => d.supplements.rules.some(isDated))!;
const plain = definitions.find((d) => !d.supplements.rules.some(isDated))!;
const plainRules = plain.supplements.rules;
const redDay = full.supplements.rules.find((rule) => rule.rate === 115 && isDated(rule))!;
const eve = full.supplements.rules.find((rule) => rule.percent === 100)!;
const { dailyThresholdHours: _d, dailyThresholdFrom: _f, ...plainOvertime } = plain.overtime;
/** The current overtime as a build before 3.1.2 reads it: every rate that isn't for set dates. */
const shownOvertime = { ...plainOvertime, rules: full.overtime.rules.filter((rule) => !isDated(rule)) };
/** The overtime rule for the eves, the only dated one that also reaches overtime the user set. */
const eveOvertime = full.overtime.rules.filter((rule) => isDated(rule) && rule.dates!.join() === eve.dates!.join());

const pick = (value: Json, keys: string[]) => Object.fromEntries(keys.filter((key) => value[key] != null).map((key) => [key, value[key]]));
const supplementRule = (rule: Json) => pick(rule, ["days", "from", "to", "rate", "percent"]);
const shiftRule = (rule: Json) => pick(rule, ["from", "to", "rate", "percent", "isCustom"]);
const overtime = (value: Json) => ({
  ...pick(value, ["enabled", "weeklyThresholdHours"]),
  rules: value.rules.map((rule: Json) => pick(rule, ["days", "appliesOnHolidays", "from", "to", "percent"])),
});
const parsers: Record<string, (row: Json) => Json> = {
  wage_snapshots: (row) => ({
    ...pick(row, ["id", "job_id", "from_date", "hourly_wage", "wage_level", "tariff_type_id", "tax_enabled", "tax_percentage", "break_enabled", "break_method", "break_threshold_hours", "break_deduction_minutes", "revision", "deleted_at"]),
    supplements: { rules: row.supplements.rules.map(supplementRule) },
    overtime: overtime(row.overtime),
  }),
  user_shifts: (row) => ({
    ...pick(row, ["id", "job_id", "shift_date", "start_time", "end_time", "revision", "deleted_at"]),
    ...(row.custom_supplements ? { custom_supplements: { rules: row.custom_supplements.rules.map(shiftRule) } } : {}),
  }),
  recurring_shifts: (row) => ({
    ...pick(row, ["id", "job_id", "start_time", "end_time", "revision", "deleted_at"]),
    ...(row.date_specific_supplements
      ? { date_specific_supplements: Object.fromEntries(Object.entries<Json>(row.date_specific_supplements).map(([date, value]) => [date, { rules: value.rules.map(shiftRule) }])) }
      : {}),
  }),
  jobs: (row) => row,
};
const APIS = { wage_snapshots: api.wageSnapshots, user_shifts: api.userShifts, recurring_shifts: api.recurringShifts, jobs: api.jobs } as Json;
type Table = "wage_snapshots" | "user_shifts" | "recurring_shifts" | "jobs";

type T = ReturnType<typeof convexTest>;

/** A phone's local store and sync loop, as SyncCoordinator.swift has them. */
class Phone {
  rows: Record<string, Map<string, Json>> = {};
  cursors: Record<string, number> = {};
  dirty = new Map<string, Json>();
  constructor(readonly t: T, public revision?: string) {}

  private get client() {
    return this.t.withIdentity({ subject: "user_a", sid: "sess_a" });
  }
  private get sent() {
    return this.revision === undefined ? {} : { payroll_revision: this.revision };
  }
  private parse(table: Table, row: Json): Json {
    return this.revision === undefined ? parsers[table]!(row) : row;
  }
  private store(table: Table, row: Json) {
    (this.rows[table] ??= new Map()).set(row.id, this.parse(table, row));
  }
  /** The phone installs a build that reads dated rules, and keeps its store and cursors. */
  update(revision = "2026-12") {
    this.revision = revision;
  }
  async pull(table: Table) {
    for (;;) {
      const after = this.cursors[table] ?? 0;
      const page: Json = await this.client.query(api.sync.pull, { table, after, limit: 500, ...this.sent });
      for (const row of page.rows) {
        const local = this.rows[table]?.get(row.id);
        if (this.dirty.has(row.id) && local?.revision === row.revision) continue;
        this.store(table, row);
      }
      if (page.cursor > after) this.cursors[table] = page.cursor;
      if (page.done || page.cursor <= after) return;
    }
  }
  one(table: Table, rowId: string) {
    return this.rows[table]!.get(rowId)!;
  }
  async insert(table: Table, row: Json) {
    const reply: Json = await this.client.mutation(APIS[table].insert, { row, expected_user_id: USER, ...this.sent });
    expect(reply.status).toBe("ok");
    this.store(table, reply.row);
  }
  /** Saves locally, and sends only the changed fields, as the dirty-field push does. */
  async save(table: Table, rowId: string, set: Json, clear?: string[]) {
    const reply: Json = await this.client.mutation(APIS[table].update, {
      id: rowId, expected_revision: this.one(table, rowId).revision, expected_user_id: USER, set, ...(clear ? { clear } : {}), ...this.sent,
    });
    expect(reply.status).toBe("ok");
    this.store(table, reply.row);
  }
  async remove(table: Table, rowId: string) {
    const reply: Json = await this.client.mutation(APIS[table].remove, {
      id: rowId, expected_revision: this.one(table, rowId).revision, expected_user_id: USER, ...this.sent,
    });
    expect(reply.status).toBe("ok");
    this.store(table, reply.row);
  }
}

const agreementEntry = { id: ENTRY, job_id: SHOP, hourly_wage: 230.5, tariff_type_id: "hk_retail", wage_level: 1 };

async function account() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("users", { id: USER, clerk_user_id: "user_a", created_at: now, revision: 1 });
    await ctx.db.insert("users", { id: FRIEND, clerk_user_id: "user_b", created_at: now, revision: 1 });
    await ctx.db.insert("jobs", { id: SHOP, user_id: USER, name: "Shop", is_default: true, sort_order: 0, currency: "kr", created_at: now, updated_at: now, revision: 1 });
  });
  return t;
}
const stored = (t: T, table: Table = "wage_snapshots", rowId = ENTRY) =>
  t.run(async (ctx) => (await ctx.db.query(table).withIndex("by_uuid", (q) => q.eq("id", rowId)).unique())! as Json);
async function put(t: T, fields: Json) {
  await t.run(async (ctx) => {
    await ctx.db.insert("wage_snapshots", { ...agreementEntry, user_id: USER, updated_at: now, revision: 1, ...fields } as never);
  });
}
const before = { supplements: plain.supplements, overtime: { ...plain.overtime, followsAgreement: true } };
/** The entry as the server holds it once it has the holiday rules. */
const withHolidays = { supplements: full.supplements, overtime: { ...full.overtime, followsAgreement: true } };
/** The entry a build before 3.1.2 had before the holiday rules came. */
function expectPlain(entry: Json) {
  expect(entry.supplements.rules).toEqual(plainRules);
  expect(entry.overtime).toEqual(overtime(plainOvertime));
}
/** What a build before 3.1.2 must be left with: the rules it can read, and nothing that pays every day. */
function expectShown(entry: Json) {
  expect(entry.supplements.rules).toEqual(plainRules);
  expect(entry.overtime).toEqual(overtime(shownOvertime));
}
async function everydayUse(phone: Phone) {
  const shift = id(50 + Math.floor(Math.random() * 1e6));
  const repeating = id(5_000_000 + Math.floor(Math.random() * 1e6));
  await phone.insert("user_shifts", { id: shift, job_id: SHOP, shift_date: "2026-12-24", start_time: "10:00", end_time: "16:00" });
  await phone.save("user_shifts", shift, { end_time: "17:00" });
  await phone.remove("user_shifts", shift);
  await phone.insert("recurring_shifts", { id: repeating, job_id: SHOP, start_time: "08:00", end_time: "16:00", repeat_interval_weeks: 1, selected_days: { "1": "2026-12-21" } });
  await phone.save("recurring_shifts", repeating, { end_time: "15:00" });
  await phone.remove("recurring_shifts", repeating);
  await phone.pull("jobs");
  await phone.save("jobs", SHOP, { name: "Shop 2" });
  await phone.save("wage_snapshots", ENTRY, { hourly_wage: 240, tax_enabled: true, tax_percentage: 30 });
}
const upkeep = (t: T) => {
  process.env.AGREEMENT_UPKEEP_USERS = "all";
  return t.mutation(internal.agreementUpkeep.run, {});
};
afterEach(() => {
  delete process.env.AGREEMENT_UPKEEP_USERS;
});

describe("a phone on 3.1.1 with an HK retail entry that has the holiday rules", () => {
  test("keeps the entry it had and saves everything on the job, and the rules stay on the server", async () => {
    const t = await account();
    await put(t, before);
    const phone = new Phone(t);
    await phone.pull("wage_snapshots");
    expectPlain(phone.one("wage_snapshots", ENTRY));

    await t.run(async (ctx) => {
      const row = await ctx.db.query("wage_snapshots").first();
      await ctx.db.patch(row!._id, { ...withHolidays, revision: 2 } as never);
    });
    await phone.pull("wage_snapshots");
    expectShown(phone.one("wage_snapshots", ENTRY));
    await everydayUse(phone);
    expectShown(phone.one("wage_snapshots", ENTRY));
    expect(await stored(t)).toMatchObject({ hourly_wage: 240, ...withHolidays });
  });

  test("gets the holiday rules once it is updated, also with a change it hadn't sent", async () => {
    for (const unsent of [false, true]) {
      const t = await account();
      await put(t, withHolidays);
      const phone = new Phone(t);
      await phone.pull("wage_snapshots");
      await phone.save("wage_snapshots", ENTRY, { hourly_wage: 240 });
      await phone.pull("wage_snapshots");
      if (unsent) phone.dirty.set(ENTRY, { hourly_wage: 250 });

      phone.update();
      if (unsent) {
        // Sync pulls before it pushes, and an unsent row skips a server row at its own revision.
        await phone.pull("wage_snapshots");
        expectShown(parsers.wage_snapshots!(phone.one("wage_snapshots", ENTRY)));
        await phone.save("wage_snapshots", ENTRY, phone.dirty.get(ENTRY)!);
        phone.dirty.clear();
      }
      await phone.pull("wage_snapshots");
      expect(phone.one("wage_snapshots", ENTRY)).toMatchObject({ hourly_wage: unsent ? 250 : 240, ...withHolidays });
    }
  });

  test("works after a fresh install, and beside a phone on a current build", async () => {
    const t = await account();
    const current = new Phone(t, "2026-12");
    // The current phone or the web makes the HK job while the old phone still syncs.
    await current.insert("wage_snapshots", { ...agreementEntry, ...withHolidays });
    const old = new Phone(t);
    await old.pull("wage_snapshots");
    expectShown(old.one("wage_snapshots", ENTRY));
    await everydayUse(old);

    await current.pull("wage_snapshots");
    expect(current.one("wage_snapshots", ENTRY)).toMatchObject({ hourly_wage: 240, ...withHolidays });
    await current.save("wage_snapshots", ENTRY, { hourly_wage: 245 });
    await old.pull("wage_snapshots");
    expect(old.one("wage_snapshots", ENTRY).hourly_wage).toBe(245);
    expectShown(old.one("wage_snapshots", ENTRY));
  });

  test("builds from 3.1.2 get the holiday rules", async () => {
    const t = await account();
    await put(t, withHolidays);
    const phone = new Phone(t, "2026-11");
    await phone.pull("wage_snapshots");
    expect(phone.one("wage_snapshots", ENTRY)).toMatchObject(withHolidays);
  });

  test("a stale save gets its answer without the holiday rules", async () => {
    const t = await account();
    await put(t, { ...withHolidays, revision: 5 });
    const client = t.withIdentity({ subject: "user_a", sid: "sess_a" });
    const conflict: Json = await client.mutation(api.wageSnapshots.update, { id: ENTRY, expected_revision: 3, expected_user_id: USER, set: { hourly_wage: 1 } });
    expect(conflict).toMatchObject({ status: "conflict", row: { revision: 5 } });
    expect(conflict.row.supplements.rules).toEqual(plainRules);
    const { tariff_type_id: _t, ...custom } = agreementEntry;
    const exists: Json = await client.mutation(api.wageSnapshots.insert, { row: { ...custom, ...before }, expected_user_id: USER });
    expect(exists.status).toBe("exists");
    expect(exists.row.supplements.rules).toEqual(plainRules);
  });

  test("other rules it can't read still wait for the update", async () => {
    const t = await account();
    const local = { days: [1], from: "08:00", to: "10:00", rate: 5, origin: "local" };
    await put(t, { ...withHolidays, supplements: { rules: [...full.supplements.rules, local] } });
    const phone = new Phone(t);
    await phone.pull("wage_snapshots");
    expect(phone.rows.wage_snapshots).toBeUndefined();
  });
});

describe("what a phone on 3.1.1 changes on such an entry", () => {
  const seeded = async (fields: Json = withHolidays) => {
    const t = await account();
    await put(t, fields);
    const phone = new Phone(t);
    await phone.pull("wage_snapshots");
    return { t, phone };
  };

  test("sending the rules back unchanged keeps them", async () => {
    const { t, phone } = await seeded();
    const entry = phone.one("wage_snapshots", ENTRY);
    await phone.save("wage_snapshots", ENTRY, { supplements: entry.supplements, overtime: entry.overtime });
    expect(await stored(t)).toMatchObject(withHolidays);
  });

  test("moving to custom pay keeps the holiday rules, and so does editing them there", async () => {
    const { t, phone } = await seeded();
    await phone.save("wage_snapshots", ENTRY, { hourly_wage: 250 }, ["tariff_type_id", "wage_level"]);
    expect((await stored(t)).supplements).toEqual(full.supplements);
    const edited = plainRules.map((rule, i) => (i === 0 ? { ...rule, rate: 30 } : rule));
    await phone.save("wage_snapshots", ENTRY, { supplements: { rules: edited } });
    expect((await stored(t)).supplements.rules).toEqual([...edited, redDay, eve]);
    expect(phone.one("wage_snapshots", ENTRY).supplements.rules).toEqual(edited);
    // Removing every rule removes the ones it doesn't show too.
    await phone.save("wage_snapshots", ENTRY, { supplements: { rules: [] } });
    expect((await stored(t)).supplements.rules).toEqual([]);
  });

  test("a raise with the rules it copied keeps the holiday rules, on custom pay and on HK retail", async () => {
    const { overtime: agreementOvertime, supplements } = withHolidays;
    const { followsAgreement: _m, dailyThresholdHours: _h, dailyThresholdFrom: _s, ...customOvertime } = agreementOvertime as Json;
    const raise = id(5);
    for (const custom of [true, false]) {
      const agreement = custom ? { tariff_type_id: undefined, wage_level: undefined } : {};
      const { t, phone } = await seeded({ ...agreement, supplements, overtime: custom ? customOvertime : agreementOvertime });
      const copied = phone.one("wage_snapshots", ENTRY);
      await phone.insert("wage_snapshots", { ...pick(copied, ["job_id", "tariff_type_id", "wage_level", "supplements", "overtime"]), id: raise, from_date: "2027-01-01", hourly_wage: 260 });
      expect(await stored(t, "wage_snapshots", raise)).toMatchObject({ hourly_wage: 260, supplements, overtime: custom ? customOvertime : agreementOvertime });
      expectShown(phone.one("wage_snapshots", raise));
      // A second raise copies the first, and rules the user changed on the way stay as sent.
      const edited = { rules: plainRules.map((rule, i) => (i === 0 ? { ...rule, rate: 30 } : rule)) };
      await phone.insert("wage_snapshots", { ...pick(copied, ["job_id", "tariff_type_id", "wage_level", "overtime"]), id: id(6), from_date: "2027-02-01", hourly_wage: 270, supplements: edited });
      expect(await stored(t, "wage_snapshots", id(6))).toMatchObject({ supplements: edited, overtime: custom ? customOvertime : agreementOvertime });
    }
  });

  test("a raise after an entry without the holiday rules gets none from an earlier entry", async () => {
    const { t, phone } = await seeded();
    await t.run(async (ctx) => {
      await ctx.db.insert("wage_snapshots", { id: id(7), user_id: USER, job_id: SHOP, from_date: "2026-12-01", hourly_wage: 240, supplements: plain.supplements, overtime: plainOvertime, updated_at: now, revision: 2 } as never);
    });
    await phone.insert("wage_snapshots", { id: id(5), job_id: SHOP, from_date: "2027-01-01", hourly_wage: 260, supplements: plain.supplements, overtime: overtime(plainOvertime) });
    expect((await stored(t, "wage_snapshots", id(5))).supplements).toEqual(plain.supplements);
  });

  test("moving to another agreement leaves no HK rule behind", async () => {
    const { t, phone } = await seeded();
    // Its overtime is the same as shown, so the phone sends only the agreement and the supplements.
    await phone.save("wage_snapshots", ENTRY, { tariff_type_id: "riksavtalen_hotel", supplements: { rules: [{ days: [7], from: "00:00", to: "24:00", rate: 30 }] } });
    const { supplements, overtime: saved } = await stored(t);
    expect([...supplements.rules, ...saved.rules].filter(isDated)).toEqual([]);
    expect(saved.rules).toEqual(shownOvertime.rules);
  });

  test("a shift whose supplements a newer build changed on an eve still syncs both ways", async () => {
    const { t, phone } = await seeded();
    const current = new Phone(t, "2026-12");
    const [shift, repeating] = [id(20), id(21)];
    const { days: _days, ...eveRule } = eve;
    const own = { from: "10:00", to: "12:00", rate: 10, isCustom: true };
    await current.insert("user_shifts", { id: shift, job_id: SHOP, shift_date: "2026-12-24", start_time: "10:00", end_time: "16:00", custom_supplements: { rules: [own, eveRule] } });
    await current.insert("recurring_shifts", {
      id: repeating, job_id: SHOP, start_time: "10:00", end_time: "16:00", repeat_interval_weeks: 1, selected_days: { "4": "2026-12-24" },
      date_specific_supplements: { "2026-12-24": { rules: [own, eveRule] } },
    });
    await phone.pull("user_shifts");
    await phone.pull("recurring_shifts");
    expect(phone.one("user_shifts", shift).custom_supplements.rules).toEqual([own]);
    await phone.save("user_shifts", shift, { end_time: "17:00", custom_supplements: { rules: [{ ...own, rate: 12 }] } });
    expect((await stored(t, "user_shifts", shift)).custom_supplements.rules).toEqual([{ ...own, rate: 12 }, eveRule]);
    const dates = { "2026-12-24": { rules: [own] }, "2026-12-31": { rules: [own] } };
    await phone.save("recurring_shifts", repeating, { date_specific_supplements: dates });
    expect((await stored(t, "recurring_shifts", repeating)).date_specific_supplements).toEqual({ "2026-12-24": { rules: [own, eveRule] }, "2026-12-31": { rules: [own] } });
  });

  test("a fresh install gets every shift after such a shift, past one page", async () => {
    const { t, phone } = await seeded();
    const { days: _days, ...eveRule } = eve;
    await t.run(async (ctx) => {
      for (let i = 0; i < 620; i++) {
        await ctx.db.insert("user_shifts", {
          id: id(10_000 + i), user_id: USER, job_id: SHOP, shift_date: "2026-12-24", start_time: "10:00", end_time: "16:00", updated_at: now, revision: 10 + i,
          ...(i === 3 ? { custom_supplements: { rules: [eveRule] } } : {}),
        } as never);
      }
    });
    await phone.pull("user_shifts");
    expect(phone.rows.user_shifts!.size).toBe(620);
    phone.update();
    await phone.pull("user_shifts");
    expect(phone.one("user_shifts", id(10_003)).custom_supplements.rules).toEqual([eveRule]);
  });
});

test("a friend on 3.1.1 still sees earnings, without the holiday rules", async () => {
  const t = await account();
  await put(t, withHolidays);
  await t.run(async (ctx) => {
    await ctx.db.insert("shift_shares", { id: id(30), owner_id: USER, viewer_id: FRIEND, show_earnings: true, blocked: false, muted: false, owner_muted: false, hidden: false, created_at: now, revision: 1 });
  });
  const friend = t.withIdentity({ subject: "user_b", sid: "sess_b" });
  const month = { owner_id: USER, year: 2026, month: 12 };
  const seen = async (payroll_revision?: string) => {
    const result: Json = await friend.query(api.sharing.sharedMonth, { ...month, payroll_revision });
    return { show: result.show_earnings, rules: result.snapshots[0].supplements.rules };
  };
  expect(await seen()).toEqual({ show: true, rules: plainRules });
  expect(await seen("2026-12")).toEqual({ show: true, rules: full.supplements.rules });
});

test("the date lists in retailHolidays.ts are the ones retail's rules have", () => {
  const rules = definitions.flatMap((d) => [...d.supplements.rules, ...d.overtime.rules]).filter(isDated);
  const lists = (dates: string[][]) => [...new Set(dates.map((list) => list.join()))].sort();
  expect(lists(retailDateLists)).toEqual(lists(rules.map((rule) => rule.dates!)));
});

test("no other agreement's entry reaches an old build short of rules", () => {
  for (const { type, version } of tariffCatalogue.filter((entry) => entry.type.id !== "hk_retail")) {
    const entry = { tariff_type_id: type.id, supplements: version.supplements, overtime: version.overtime };
    expect(rowForBuild(undefined, entry)).toBe(entry);
  }
});

describe("a phone on 3.1.1 that picks HK retail itself", () => {
  const legacy = { tariff_type_id: "hk_retail", rates: { "1": 230.5 }, supplements: plain.supplements, overtime: plainOvertime };

  test("is offered the rules it can read, and the nightly run brings the entry up to date", async () => {
    const t = await account();
    await t.run(async (ctx) => {
      await ctx.db.insert("tariff_versions", { id: id(40), effective_date: "2026-06-01", ...legacy } as never);
    });
    const phone = new Phone(t);
    const [version]: Json[] = await t.withIdentity({ subject: "user_a", sid: "sess_a" }).query(api.tariffs.versions, { tariff_type: "hk_retail" });
    expect([...version!.supplements.rules, ...version!.overtime.rules].filter(isDated)).toEqual([]);
    await phone.insert("wage_snapshots", { ...agreementEntry, supplements: version!.supplements, overtime: version!.overtime });
    expect(await upkeep(t)).toMatchObject({ changed: [ENTRY], failed: [] });
    expect(await stored(t)).toMatchObject({ supplements: retail.supplements, overtime: { ...retail.overtime, followsAgreement: true } });

    await phone.pull("wage_snapshots");
    expectShown(phone.one("wage_snapshots", ENTRY));
    await everydayUse(phone);

    // Its own weekly limit, saved without the rules it never saw, gets them back the next night.
    await phone.save("wage_snapshots", ENTRY, { overtime: { ...overtime(shownOvertime), weeklyThresholdHours: 35 } });
    await upkeep(t);
    const saved = (await stored(t)).overtime;
    expect(saved.weeklyThresholdHours).toBe(35);
    // The eve rule keeps an overtime hour from paying less than the eve supplement. The agreement's
    // other dated rate, for the days before a helligdag, stays out of overtime the user set.
    expect(eveOvertime.length).toBe(1);
    expect(saved.rules.filter(isDated)).toEqual(eveOvertime);
    await phone.pull("wage_snapshots");
    expect(phone.one("wage_snapshots", ENTRY).overtime).toEqual({ ...overtime(shownOvertime), weeklyThresholdHours: 35 });
    await everydayUse(phone);
  });
});
