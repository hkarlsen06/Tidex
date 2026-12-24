import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { type ActionCtx, internalAction, internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import {
  buildLiveActivityEndPayload,
  buildLiveActivityHeaders,
  buildLiveActivityStartPayload,
  type LiveActivityPresentationInput,
} from "./lib/shared/liveActivityPayload";
import {
  findOngoingShift,
  isShiftOngoingAtLocalClock,
  type LiveActivityRecurringShift,
  type LiveActivityRegularShift,
  localClock,
  projectedRecurringShifts,
  zonedShiftRange,
} from "./lib/shared/liveActivityScheduling";
import { userByUuid } from "./lib/auth";
import { isOpenDelivery, OPEN_DELIVERY_STATUSES } from "./lib/liveActivityDelivery";
import { forgetDeadToken } from "./lib/pushDevices";
import { computeLiveActivityShift, overtimeWeekStart } from "./lib/shared/liveActivityPay";
import { type JobPayMeta, shiftPayoutTax } from "./lib/mcp/earnings";
import type { UserSettings, WageSnapshot } from "./lib/shared/payroll/types";
import { allowedRecipients, apnsConfigured, mayPush, sendToApns } from "./push";

// Port of _shared/live-activity-delivery.ts and the internal.*_live_activity_* SQL
// functions. A cron pass every 15 minutes starts a Live Activity on each device for the
// shift in progress in the device's time zone, and ends the one for a shift that is
// over. The pay shown comes from the same calculation the app uses, including weekly
// overtime from the user's earlier shifts that week.

const MAX_ATTEMPTS = 10;
const STALE_CLAIM_MS = 15 * 60_000;
const DEVICES_PER_PAGE = 200;

export type Snapshot = WageSnapshot & { user_id: string; job_id: string | null };

const isoDateOffset = (date: Date, days: number) => {
  const shifted = new Date(date);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
};

const numberValue = (value: unknown, fallback = 0) => {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

// The pay code compares these fields to null, as Postgres returned them.
export const asRegularShift = (s: Doc<"user_shifts">): LiveActivityRegularShift => ({
  id: s.id,
  user_id: s.user_id,
  job_id: s.job_id,
  shift_date: s.shift_date,
  start_time: s.start_time,
  end_time: s.end_time,
  custom_pause_windows: s.custom_pause_windows ?? null,
  custom_supplements: s.custom_supplements ?? null,
});

export const asRecurringShift = (r: Doc<"recurring_shifts">): LiveActivityRecurringShift => ({
  id: r.id,
  user_id: r.user_id,
  job_id: r.job_id,
  start_time: r.start_time,
  end_time: r.end_time,
  repeat_interval_weeks: r.repeat_interval_weeks,
  selected_days: r.selected_days,
  end_condition: r.end_condition ?? null,
  exclusions: r.exclusions ?? null,
  date_specific_pause_windows: r.date_specific_pause_windows ?? null,
  date_specific_supplements: r.date_specific_supplements ?? null,
});

export const asSnapshot = (w: Doc<"wage_snapshots">): Snapshot => ({
  id: w.id,
  user_id: w.user_id,
  job_id: w.job_id ?? null,
  from_date: w.from_date ?? null,
  hourly_wage: numberValue(w.hourly_wage),
  wage_addition: w.wage_addition ?? null,
  wage_level: w.wage_level ?? null,
  tariff_type_id: w.tariff_type_id ?? null,
  supplements: w.supplements,
  overtime: w.overtime ?? null,
  created_at: w.created_at,
  tax_enabled: w.tax_enabled ?? false,
  tax_percentage: numberValue(w.tax_percentage),
  break_enabled: w.break_enabled ?? true,
  break_method: w.break_method ?? "proportional",
  break_threshold_hours: numberValue(w.break_threshold_hours, 5.5),
  break_deduction_minutes: numberValue(w.break_deduction_minutes, 30),
  break_offset_minutes: w.break_offset_minutes ?? null,
} as Snapshot);

/** The job's newest snapshot on or before the shift's date, else the job's baseline. */
export function applicableWageSnapshot(shift: LiveActivityRegularShift, snapshots: Snapshot[]) {
  const forJob = snapshots.filter((s) => s.user_id === shift.user_id && s.job_id === shift.job_id);
  const scoped = forJob.length > 0 ? forJob : snapshots.filter((s) => s.user_id === shift.user_id && s.job_id === null);
  const baseline = scoped.find((s) => s.from_date === null) ?? null;
  return (
    scoped
      .filter((s) => s.from_date !== null && s.from_date <= shift.shift_date)
      .sort((a, b) => (b.from_date ?? "").localeCompare(a.from_date ?? ""))[0] ?? baseline
  );
}

type Person = {
  currency?: string;
  payrollDay?: number;
  halfTaxMonth?: 11 | 12;
  jobs: JobPayMeta[];
  regular: LiveActivityRegularShift[];
  recurring: LiveActivityRecurringShift[];
  snapshots: Snapshot[];
};

export function presentationForShift(
  shift: LiveActivityRegularShift,
  timeZone: string,
  person: Person,
): LiveActivityPresentationInput {
  const { snapshots } = person;
  const currency = person.jobs.find((j) => j.id === shift.job_id)?.currency ?? person.currency;
  const snapshotFor = (s: LiveActivityRegularShift) => applicableWageSnapshot(s, snapshots);
  const snapshot = snapshotFor(shift);
  const computed = computeLiveActivityShift(
    shift,
    person.regular,
    person.recurring,
    snapshotFor,
    { currency } as UserSettings,
  );
  const tax = shiftPayoutTax(shift, {
    jobs: person.jobs,
    snapshotFor,
    fallbackPayrollDay: person.payrollDay,
    fallbackHalfTaxMonth: person.halfTaxMonth,
  });
  const range = zonedShiftRange(shift, timeZone);
  return {
    shiftId: shift.id,
    date: shift.shift_date,
    start: shift.start_time.slice(0, 5),
    end: shift.end_time.slice(0, 5),
    hourly: computed.paidHours > 0 ? computed.basePay / computed.paidHours : numberValue(snapshot?.hourly_wage),
    supplement: computed.paidHours > 0 ? computed.supplementPay / computed.paidHours : 0,
    gross: computed.gross,
    net: tax.taxEnabled ? computed.gross * (1 - tax.effectiveTaxPercent / 100) : null,
    currency: currency ?? "kr",
    startDate: range.startDate,
    endDate: range.endDate,
  };
}

const fallbackEndPresentation = (shiftId: string, now: Date): LiveActivityPresentationInput => ({
  shiftId,
  date: now.toISOString().slice(0, 10),
  start: "00:00",
  end: "00:00",
  hourly: 0,
  supplement: 0,
  gross: 0,
  net: null,
  currency: null,
  startDate: now,
  endDate: now,
});

// ---------- Inputs and state changes ----------

/** Each device's open delivery. A device with several gets the one with the lowest shift id, then the oldest. */
async function openDeliveriesByDevice(ctx: QueryCtx) {
  const byDevice = new Map<string, Doc<"live_activity_deliveries">>();
  for (const status of OPEN_DELIVERY_STATUSES) {
    const rows = ctx.db.query("live_activity_deliveries").withIndex("by_status_updated_at", (q) => q.eq("status", status));
    for await (const row of rows) {
      const best = byDevice.get(row.push_device_id);
      if (
        best === undefined ||
        row.shift_id < best.shift_id ||
        (row.shift_id === best.shift_id && row._creationTime < best._creationTime)
      ) {
        byDevice.set(row.push_device_id, row);
      }
    }
  }
  return byDevice;
}

/**
 * One page of the iOS devices that can start an activity or have one open, with their owners'
 * shifts. Each device takes several reads, and Convex allows 4096 in one function, so reading
 * every device at once would stop Live Activities for everyone as Tidex grows.
 *
 * `people` leaves out anyone with nothing to start or end now. Another page may hold the same
 * person in full, for another of their devices, so never add an empty entry for them here.
 */
export const inputs = internalQuery({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }) => {
    const now = new Date();
    // Shifts from the start of the overtime week count toward the current shift's pay.
    const from = overtimeWeekStart(isoDateOffset(now, -2));
    const to = isoDateOffset(now, 2);
    // The dates a shift running now can have. The local date is UTC's or a day either side, and
    // an overnight shift has the local date before that.
    const nearFrom = isoDateOffset(now, -2);
    const nearTo = isoDateOffset(now, 1);
    const openByDevice = await openDeliveriesByDevice(ctx);
    // Whether each owner to look up has an open delivery on a device of this page.
    const owners = new Map<string, boolean>();
    const people = new Map<string, unknown>();
    const banned = new Map<string, boolean>();
    const devices = [];
    const page = await ctx.db.query("push_devices").paginate({ cursor, numItems: DEVICES_PER_PAGE });
    for (const d of page.page) {
      if (d.platform !== "ios") continue;
      const open = openByDevice.get(d.id);
      if (d.live_activity_push_to_start_token === undefined && open === undefined) continue;
      // A banned user's shifts stay out of the pass, so it starts nothing on their phone and ends what is open.
      if (!banned.has(d.user_id)) banned.set(d.user_id, (await userByUuid(ctx, d.user_id))?.banned_at !== undefined);
      const isBanned = banned.get(d.user_id) === true;
      if (isBanned && open === undefined) continue;
      devices.push({
        id: d.id,
        user_id: d.user_id,
        token: d.live_activity_push_to_start_token ?? null,
        time_zone: d.time_zone,
        apns_environment: d.apns_environment ?? null,
        delivery:
          open === undefined
            ? null
            : {
                id: open.id,
                shift_id: open.shift_id,
                status: open.status,
                update_token: open.update_token ?? null,
                start_sent_at: open.start_sent_at ?? null,
              },
      });
      if (!isBanned) owners.set(d.user_id, owners.get(d.user_id) === true || open !== undefined);
    }
    const live = <T extends { deleted_at?: string }>(rows: T[]) => rows.filter((r) => r.deleted_at === undefined);
    for (const [userId, hasOpenDelivery] of owners) {
      const regular = live(
        await ctx.db
          .query("user_shifts")
          .withIndex("by_user_shift_date", (q) => q.eq("user_id", userId).gte("shift_date", from).lte("shift_date", to))
          .collect(),
      );
      const recurring = live(
        await ctx.db
          .query("recurring_shifts")
          .withIndex("by_user_revision", (q) => q.eq("user_id", userId))
          .collect(),
      );
      const shiftNearby =
        recurring.length > 0 || regular.some((s) => s.shift_date >= nearFrom && s.shift_date <= nearTo);
      if (!hasOpenDelivery && !shiftNearby) continue;
      const settings = await ctx.db
        .query("user_settings")
        .withIndex("by_user_revision", (q) => q.eq("user_id", userId))
        .unique();
      people.set(userId, {
        currency: settings?.currency,
        payrollDay: settings?.payroll_day,
        halfTaxMonth: settings?.half_tax_month,
        jobs: live(
          await ctx.db
            .query("jobs")
            .withIndex("by_user_revision", (q) => q.eq("user_id", userId))
            .collect(),
        ),
        regular: regular.map(asRegularShift),
        recurring: recurring.map(asRecurringShift),
        snapshots: live(
          await ctx.db
            .query("wage_snapshots")
            .withIndex("by_user_revision", (q) => q.eq("user_id", userId))
            .collect(),
        ).map(asSnapshot),
      });
    }
    return {
      devices,
      people: Object.fromEntries(people) as Record<string, Person>,
      cursor: page.continueCursor,
      done: page.isDone,
    };
  },
});

async function deliveryById(ctx: { db: any }, id: string): Promise<Doc<"live_activity_deliveries"> | null> {
  return await ctx.db
    .query("live_activity_deliveries")
    .withIndex("by_uuid", (q: any) => q.eq("id", id))
    .unique();
}

/** claim_live_activity_start. Returns the delivery id, or null when another pass has it. */
export const claimStart = internalMutation({
  args: { push_device_id: v.string(), shift_id: v.string() },
  handler: async (ctx, { push_device_id, shift_id }) => {
    const device = await ctx.db
      .query("push_devices")
      .withIndex("by_uuid", (q) => q.eq("id", push_device_id))
      .unique();
    if (device?.live_activity_push_to_start_token === undefined) return null;
    const deliveries = await ctx.db
      .query("live_activity_deliveries")
      .withIndex("by_push_device_shift", (q) => q.eq("push_device_id", push_device_id))
      .collect();
    // One open activity per device, as the partial unique index required.
    if (deliveries.some((d) => d.shift_id !== shift_id && isOpenDelivery(d.status))) return null;
    const now = new Date();
    const iso = now.toISOString();
    const existing = deliveries.find((d) => d.shift_id === shift_id);
    if (existing === undefined) {
      const id = crypto.randomUUID();
      await ctx.db.insert("live_activity_deliveries", {
        id,
        push_device_id,
        shift_id,
        status: "starting",
        claimed_at: iso,
        attempts: 1,
        created_at: iso,
        updated_at: iso,
      });
      return id;
    }
    const staleClaim =
      existing.claimed_at === undefined || Date.parse(existing.claimed_at) < now.getTime() - STALE_CLAIM_MS;
    const retryStart =
      existing.status === "starting" && existing.start_sent_at === undefined && existing.attempts < MAX_ATTEMPTS && staleClaim;
    // A failed start is retried once the device registers a new token.
    const retryFailed = existing.status === "failed" && device.updated_at > existing.updated_at;
    if (!retryStart && !retryFailed) return null;
    await ctx.db.patch(existing._id, {
      status: "starting",
      claimed_at: iso,
      attempts: existing.status === "failed" ? 1 : existing.attempts + 1,
      last_error: undefined,
      updated_at: iso,
    });
    return existing.id;
  },
});

export const completeStart = internalMutation({
  args: { delivery_id: v.string(), apns_environment: v.union(v.literal("production"), v.literal("sandbox")) },
  handler: async (ctx, { delivery_id, apns_environment }) => {
    const d = await deliveryById(ctx, delivery_id);
    if (d === null || d.status !== "starting" || d.start_sent_at !== undefined) return;
    const now = new Date().toISOString();
    await ctx.db.patch(d._id, { start_sent_at: now, claimed_at: undefined, last_error: undefined, updated_at: now });
    const device = await ctx.db
      .query("push_devices")
      .withIndex("by_uuid", (q) => q.eq("id", d.push_device_id))
      .unique();
    if (device !== null) await ctx.db.patch(device._id, { apns_environment, updated_at: now });
  },
});

export const failStart = internalMutation({
  args: {
    delivery_id: v.string(),
    error: v.string(),
    invalidate_token: v.boolean(),
    // The push-to-start token that failed. A run that started before this existed sends none,
    // and with no token to compare the device keeps its own for the next start to report.
    push_to_start_token: v.optional(v.string()),
  },
  handler: async (ctx, { delivery_id, error, invalidate_token, push_to_start_token }) => {
    const d = await deliveryById(ctx, delivery_id);
    if (d === null || d.status !== "starting" || d.start_sent_at !== undefined) return;
    const now = new Date().toISOString();
    await ctx.db.patch(d._id, {
      status: invalidate_token || d.attempts >= MAX_ATTEMPTS ? "failed" : "starting",
      claimed_at: undefined,
      last_error: error.slice(0, 1000),
      updated_at: now,
    });
    if (!invalidate_token || push_to_start_token === undefined) return;
    await forgetDeadToken(ctx, d.push_device_id, "live_activity_push_to_start_token", push_to_start_token);
  },
});

/** The shift ended before ActivityKit accepted the start, so nothing is on screen to end. */
export const cancelStart = internalMutation({
  args: { delivery_id: v.string() },
  handler: async (ctx, { delivery_id }) => {
    const d = await deliveryById(ctx, delivery_id);
    if (d === null || d.status !== "starting" || d.start_sent_at !== undefined) return;
    await ctx.db.patch(d._id, {
      status: "failed",
      claimed_at: undefined,
      last_error: "Shift ended before Live Activity start was accepted",
      updated_at: new Date().toISOString(),
    });
  },
});

/**
 * The start was sent, the shift is over and the app never reported an update token, so no push
 * can end the activity. Closing the delivery lets the device's next shift start. A token that
 * arrives late reopens it in devices:registerLiveActivityUpdateToken.
 */
export const abandonStart = internalMutation({
  args: { delivery_id: v.string() },
  handler: async (ctx, { delivery_id }) => {
    const d = await deliveryById(ctx, delivery_id);
    if (d === null || d.status !== "starting" || d.start_sent_at === undefined || d.update_token !== undefined) return;
    await ctx.db.patch(d._id, {
      status: "failed",
      claimed_at: undefined,
      last_error: "No update token arrived before the shift ended",
      updated_at: new Date().toISOString(),
    });
  },
});

/** claim_live_activity_end */
export const claimEnd = internalMutation({
  args: { delivery_id: v.string() },
  handler: async (ctx, { delivery_id }) => {
    const d = await deliveryById(ctx, delivery_id);
    if (d === null || d.update_token === undefined || d.end_sent_at !== undefined) return false;
    const now = Date.now();
    const retry =
      d.status === "ending" &&
      d.attempts < MAX_ATTEMPTS &&
      (d.claimed_at === undefined || Date.parse(d.claimed_at) < now - STALE_CLAIM_MS);
    if (d.status !== "active" && !retry) return false;
    const iso = new Date(now).toISOString();
    await ctx.db.patch(d._id, {
      status: "ending",
      claimed_at: iso,
      attempts: d.status === "active" ? 1 : d.attempts + 1,
      updated_at: iso,
    });
    return true;
  },
});

export const completeEnd = internalMutation({
  args: { delivery_id: v.string() },
  handler: async (ctx, { delivery_id }) => {
    const d = await deliveryById(ctx, delivery_id);
    if (d === null || d.status !== "ending") return;
    const now = new Date().toISOString();
    await ctx.db.patch(d._id, {
      status: "ended",
      end_sent_at: d.end_sent_at ?? now,
      ended_at: d.ended_at ?? now,
      claimed_at: undefined,
      last_error: undefined,
      updated_at: now,
    });
  },
});

export const failEnd = internalMutation({
  args: { delivery_id: v.string(), error: v.string(), invalidate_token: v.boolean() },
  handler: async (ctx, { delivery_id, error, invalidate_token }) => {
    const d = await deliveryById(ctx, delivery_id);
    if (d === null || d.status !== "ending" || d.end_sent_at !== undefined) return;
    await ctx.db.patch(d._id, {
      status: invalidate_token || d.attempts >= MAX_ATTEMPTS ? "failed" : "ending",
      update_token: invalidate_token ? undefined : d.update_token,
      claimed_at: undefined,
      last_error: error.slice(0, 1000),
      updated_at: new Date().toISOString(),
    });
  },
});

// ---------- The pass ----------

type Inputs = {
  devices: {
    id: string;
    user_id: string;
    token: string | null;
    time_zone: string;
    apns_environment: "production" | "sandbox" | null;
    delivery: { id: string; shift_id: string; status: string; update_token: string | null; start_sent_at: string | null } | null;
  }[];
  people: Record<string, Person>;
};

/** Every page of `inputs`. */
async function allInputs(ctx: ActionCtx): Promise<Inputs> {
  const all: Inputs = { devices: [], people: {} };
  let cursor: string | null = null;
  for (;;) {
    const page: Inputs & { cursor: string; done: boolean } = await ctx.runQuery(internal.liveActivities.inputs, { cursor });
    all.devices.push(...page.devices);
    Object.assign(all.people, page.people);
    if (page.done) return all;
    cursor = page.cursor;
  }
}

/** Whether a shift is running now by its own times, also when another shift is the ongoing one. */
function shiftStillRunning(shiftId: string, now: Date, timeZone: string, person: Person): boolean {
  const clock = localClock(now, timeZone);
  const projected = projectedRecurringShifts(person.recurring, [clock.previousDate, clock.date]);
  return [...person.regular, ...projected].some((s) => s.id === shiftId && isShiftOngoingAtLocalClock(s, clock));
}

/** One pass of process-live-activities. crons.ts runs it at :01, :16, :31 and :46. */
export const run = internalAction({
  args: {},
  handler: async (ctx): Promise<Record<string, unknown>> => {
    if (!apnsConfigured()) return { skipped: "APNs is not configured" };
    const allowed = allowedRecipients();
    if (allowed !== "all" && allowed.size === 0) return { skipped: "APNS_RECIPIENTS is not set" };
    const now = new Date();
    const inputs: Inputs = await allInputs(ctx);
    const people = inputs.people;
    const devices = inputs.devices.filter((d) => mayPush(allowed, d.user_id));
    const summary = { devices: devices.length, started: 0, ended: 0, failed: 0, waitingForUpdateToken: 0 };
    const bundleId = process.env.APNS_BUNDLE_ID ?? "no.tidex.app";
    const headers = (expiration: Date, deviceId: string) =>
      buildLiveActivityHeaders({ bundleId, expiration, collapseId: `live-activity:${deviceId}`, now });

    let next = 0;
    const worker = async () => {
      while (next < devices.length) {
        const device = devices[next++]!;
        const person = people[device.user_id] ?? { jobs: [], regular: [], recurring: [], snapshots: [] };
        const ongoing = findOngoingShift(now, device.time_zone, person.regular, person.recurring);
        const delivery = device.delivery;

        if (delivery !== null && delivery.shift_id !== ongoing?.id) {
          if (delivery.update_token === null) {
            if (delivery.start_sent_at === null) {
              await ctx.runMutation(internal.liveActivities.cancelStart, { delivery_id: delivery.id });
            } else if (shiftStillRunning(delivery.shift_id, now, device.time_zone, person)) {
              // Another shift took its place as the ongoing one, and the token can still come.
              summary.waitingForUpdateToken += 1;
            } else {
              await ctx.runMutation(internal.liveActivities.abandonStart, { delivery_id: delivery.id });
            }
            continue;
          }
          if (!(await ctx.runMutation(internal.liveActivities.claimEnd, { delivery_id: delivery.id }))) continue;
          const projected = projectedRecurringShifts(person.recurring, [isoDateOffset(now, -1), isoDateOffset(now, 0)]);
          const ended = [...person.regular, ...projected].find((s) => s.id === delivery.shift_id);
          const presentation =
            ended === undefined
              ? fallbackEndPresentation(delivery.shift_id, now)
              : presentationForShift(ended, device.time_zone, person);
          const result = await sendToApns(
            ctx,
            delivery.update_token,
            buildLiveActivityEndPayload(presentation, now) as unknown as Record<string, unknown>,
            headers(new Date(now.getTime() + 5 * 60_000), device.id),
            device.apns_environment,
          ).catch(() => ({ success: false as const }));
          if (result.success) {
            await ctx.runMutation(internal.liveActivities.completeEnd, { delivery_id: delivery.id });
            summary.ended += 1;
          } else {
            await ctx.runMutation(internal.liveActivities.failEnd, {
              delivery_id: delivery.id,
              error: "APNs rejected Live Activity end",
              invalidate_token: "invalidToken" in result && result.invalidToken === true,
            });
            summary.failed += 1;
          }
          // An end must settle before the next activity starts, in a later pass.
          continue;
        }

        if (ongoing === null || ongoing === undefined) continue;
        if (delivery?.start_sent_at || delivery?.status === "active" || delivery?.status === "ending") continue;
        if (device.token === null) continue;
        const deliveryId = await ctx.runMutation(internal.liveActivities.claimStart, {
          push_device_id: device.id,
          shift_id: ongoing.id,
        });
        if (deliveryId === null) continue;
        const presentation = presentationForShift(ongoing, device.time_zone, person);
        const result = await sendToApns(
          ctx,
          device.token,
          buildLiveActivityStartPayload(presentation, now) as unknown as Record<string, unknown>,
          headers(presentation.endDate, device.id),
          device.apns_environment,
        ).catch(() => ({ success: false as const }));
        if (result.success && "environment" in result && result.environment !== undefined) {
          await ctx.runMutation(internal.liveActivities.completeStart, {
            delivery_id: deliveryId,
            apns_environment: result.environment,
          });
          summary.started += 1;
        } else {
          await ctx.runMutation(internal.liveActivities.failStart, {
            delivery_id: deliveryId,
            error: "APNs rejected Live Activity start",
            invalidate_token: "invalidToken" in result && result.invalidToken === true,
            push_to_start_token: device.token,
          });
          summary.failed += 1;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(8, devices.length) }, worker));
    return summary;
  },
});
