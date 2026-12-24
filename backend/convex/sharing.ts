import { rowForBuild } from "./lib/olderBuilds";
import { PAYROLL_REVISION, requirePayrollRevision, supportsFixedBreaks, supportsPayroll } from "./lib/payrollCompatibility";
import { ConvexError, type ObjectType, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  type ActionCtx,
  action,
  internalMutation,
  internalQuery,
  type MutationCtx,
  mutation,
  type QueryCtx,
  query,
} from "./_generated/server";
import { getViewer, requireViewer, userByClerkId, userByUuid } from "./lib/auth";
import { blocksOf, deleteShareKeepingBlock, pairBlock, pairBlocked, recordBlock, removeBlock } from "./lib/blocks";
import { clerkUsersWithVerifiedEmail } from "./lib/clerk";
import { isObjectionable } from "./lib/messaging";
import { queueScreenshot, queueShareStarted } from "./lib/notify";
import { nextRevision, reserveRevisions } from "./lib/revision";
import { isScheduleTimeZone, scheduleTimeZone } from "./lib/scheduleTimeZone";
import { publicRow, reject } from "./lib/syncWrite";

// Ports of get_friends_tab_bootstrap, get_shared_month_payload, get_my_profile_username
// and update_my_profile_last_synced_at. The JSON keeps the Postgres shapes so the app's
// decoders still work. Users have no phone in Convex, so `phone` is always null.

type Share = Doc<"shift_shares">;

const dayMs = 86_400_000;
const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const isoWeekday = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday is 0
/** The Monday on or before `date`. */
const weekStart = (date: string) => isoDate(Date.parse(`${date}T00:00:00Z`) - isoWeekday(date) * dayMs);
/** The Sunday before the week of `date`: its night shift carries hours into Monday's overtime. */
const carryInStart = (date: string) => isoDate(Date.parse(`${weekStart(date)}T00:00:00Z`) - dayMs);
/** The Sunday on or after `date`. */
const weekEnd = (date: string) => isoDate(Date.parse(`${date}T00:00:00Z`) + (6 - isoWeekday(date)) * dayMs);

const emptyOvertime = { enabled: false, weeklyThresholdHours: 40, rules: [] };

async function loadedProfileOf(ctx: QueryCtx, userId: string, preloadedUser?: Doc<"users"> | null) {
  const [user, profile, settings] = await Promise.all([
    preloadedUser !== undefined ? preloadedUser : userByUuid(ctx, userId),
    ctx.db
      .query("profiles")
      .withIndex("by_uuid", (q) => q.eq("id", userId))
      .unique(),
    settingsOf(ctx, userId),
  ]);
  const profilePictureUrl = await pictureUrl(ctx, settings);
  return {
    profile,
    settings,
    profilePictureUrl,
    summary: {
      id: userId,
      email: user?.email ?? null,
      phone: null,
      username: profile?.username ?? null,
      firstName: user?.name ?? null,
      profilePictureUrl,
      oauthAvatarUrl: user?.avatar_url ?? null,
    },
  };
}

async function profileOf(ctx: QueryCtx, userId: string, preloadedUser?: Doc<"users"> | null) {
  return (await loadedProfileOf(ctx, userId, preloadedUser)).summary;
}

async function settingsOf(ctx: QueryCtx, userId: string) {
  return await ctx.db
    .query("user_settings")
    .withIndex("by_user_revision", (q) => q.eq("user_id", userId))
    .unique();
}

async function pictureUrl(ctx: QueryCtx, settings: Doc<"user_settings"> | null) {
  return settings?.profile_picture_storage_id === undefined
    ? null
    : await ctx.storage.getUrl(settings.profile_picture_storage_id);
}

/**
 * What a viewer may see of an owner's schedule. Pay details are blanked unless the
 * owner turned on show_earnings for this viewer. `range` limits the shifts, and
 * `goalMonth` (YYYY-MM) picks that month's goal from monthly_goals_by_month.
 */
export type SharedSchedulePreloaded = {
  profile?: Doc<"profiles"> | null;
  settings?: Doc<"user_settings"> | null;
  profilePictureUrl?: string | null;
  recurringRows?: Doc<"recurring_shifts">[];
};

export async function sharedSchedule(
  ctx: QueryCtx,
  ownerId: string,
  requestedShowEarnings: boolean,
  range: { from?: string; to?: string },
  goalMonth?: string,
  payrollRevision?: string,
  preloaded?: SharedSchedulePreloaded,
) {
  const isCurrent = payrollRevision !== undefined && payrollRevision >= PAYROLL_REVISION;
  const checkAllShiftRules = requestedShowEarnings && !isCurrent;
  const [settings, rawShifts, rawRecurring, rawWages, rawJobs, ownerTimeZone] = await Promise.all([
    preloaded?.settings !== undefined ? preloaded.settings : settingsOf(ctx, ownerId),
    ctx.db
      .query("user_shifts")
      .withIndex("by_user_shift_date", (q) => {
        const user = q.eq("user_id", ownerId);
        if (checkAllShiftRules) return user;
        if (range.from !== undefined && range.to !== undefined) {
          return user.gte("shift_date", range.from).lte("shift_date", range.to);
        }
        if (range.from !== undefined) return user.gte("shift_date", range.from);
        if (range.to !== undefined) return user.lte("shift_date", range.to);
        return user;
      })
      .collect(),
    preloaded?.recurringRows !== undefined ? preloaded.recurringRows : liveRows(ctx, "recurring_shifts", ownerId),
    liveRows(ctx, "wage_snapshots", ownerId),
    ctx.db
      .query("jobs")
      .withIndex("by_user_revision", (q) => q.eq("user_id", ownerId))
      .collect(),
    preloaded?.profile !== undefined
      ? (isScheduleTimeZone(preloaded.profile?.schedule_time_zone) ? preloaded.profile.schedule_time_zone : null)
      : scheduleTimeZone(ctx, ownerId),
  ]);
  const monthGoal = goalMonth === undefined ? undefined : settings?.monthly_goals_by_month?.[goalMonth];
  // A goal is an income figure, so it follows the owner's earnings choice, as wages do.
  const showGoals = requestedShowEarnings;
  const profilePictureUrl =
    settings === null
      ? null
      : preloaded?.profilePictureUrl !== undefined
        ? preloaded.profilePictureUrl
        : await pictureUrl(ctx, settings);
  const settingsJson =
    settings === null
      ? { user_id: ownerId }
      : {
          user_id: settings.user_id,
          created_at: settings.created_at ?? null,
          updated_at: settings.updated_at,
          last_active: settings.last_active ?? null,
          monthly_goal: !showGoals
            ? null
            : Number.isInteger(monthGoal) && monthGoal >= 0
              ? monthGoal
              : (settings.monthly_goal ?? null),
          monthly_goals_by_month: showGoals ? settings.monthly_goals_by_month : null,
          default_shifts_view: settings.default_shifts_view ?? null,
          profile_picture_url: profilePictureUrl,
          payroll_day: settings.payroll_day ?? null,
          theme: settings.theme,
          half_tax_month: settings.half_tax_month ?? null,
          currency: settings.currency ?? null,
        };

  const shiftRows = rawShifts
    .filter((s) => s.deleted_at === undefined)
    .map((s) => rowForBuild(payrollRevision, s))
    .sort(
      (a, b) =>
        a.shift_date.localeCompare(b.shift_date) ||
        a.start_time.localeCompare(b.start_time) ||
        a.id.localeCompare(b.id),
    );
  const recurringRows = rawRecurring.map((r) => rowForBuild(payrollRevision, r)).sort((a, b) => a.id.localeCompare(b.id));
  const wageRows = rawWages.map((w) => rowForBuild(payrollRevision, w)).sort(
    (a, b) => (b.from_date ?? "").localeCompare(a.from_date ?? "") || a.id.localeCompare(b.id),
  );

  // Older apps can still show the schedule, but must not calculate these earnings.
  const showEarnings = requestedShowEarnings && (
    isCurrent || supportsPayroll(payrollRevision, {
      snapshots: wageRows,
      custom_supplements: shiftRows.map((s) => s.custom_supplements),
      date_specific_supplements: recurringRows.map((r) => r.date_specific_supplements),
    })
  );
  const shifts = shiftRows.filter((s) =>
    (range.from === undefined || s.shift_date >= range.from) &&
    (range.to === undefined || s.shift_date <= range.to)
  ).map((s) => ({
    id: s.id,
    user_id: s.user_id,
    job_id: s.job_id,
    shift_date: s.shift_date,
    start_time: s.start_time,
    end_time: s.end_time,
    custom_pause_windows: s.custom_pause_windows ?? null,
    custom_supplements: showEarnings ? (s.custom_supplements ?? null) : null,
    recurring_id: null,
    recurring_anchor_weekday: null,
  }));

  const recurring = recurringRows.map((r) => ({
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
    date_specific_supplements: showEarnings ? (r.date_specific_supplements ?? null) : null,
  }));

  const snapshots = wageRows.map((w) => {
    const shared = {
      id: w.id,
      user_id: w.user_id,
      job_id: w.job_id,
      from_date: w.from_date ?? null,
      break_enabled: w.break_enabled ?? null,
      // A fixed break deducts as many minutes as the other methods, so an older build that
      // reads it as proportional still shows the right hours. Its earnings stay hidden.
      break_method:
        w.break_method === "fixed_offset" && !supportsFixedBreaks(payrollRevision) ? "proportional" : (w.break_method ?? null),
      break_threshold_hours: w.break_threshold_hours ?? null,
      break_deduction_minutes: w.break_deduction_minutes ?? null,
      break_offset_minutes: supportsFixedBreaks(payrollRevision) ? (w.break_offset_minutes ?? null) : null,
      created_at: w.created_at ?? null,
    };
    return showEarnings
      ? {
          ...shared,
          hourly_wage: w.hourly_wage,
          wage_level: w.wage_level ?? null,
          tariff_type_id: w.tariff_type_id ?? null,
          supplements: w.supplements,
          overtime: w.overtime ?? emptyOvertime,
          tax_enabled: w.tax_enabled ?? null,
          tax_percentage: w.tax_percentage ?? null,
        }
      : {
          ...shared,
          hourly_wage: 0,
          wage_level: null,
          tariff_type_id: null,
          supplements: { rules: [] },
          overtime: emptyOvertime,
          tax_enabled: false,
          tax_percentage: 0,
        };
  });

  const jobs = [...rawJobs]
    .sort(
      (a, b) =>
        a.sort_order - b.sort_order ||
        (a.created_at ?? "").localeCompare(b.created_at ?? "") ||
        a.id.localeCompare(b.id),
    )
    .map((j) => {
      const { revision, ...job } = publicRow(j);
      return showGoals ? job : { ...job, monthly_goal: null };
    });

  const payload = { owner_time_zone: ownerTimeZone, show_earnings: showEarnings, settings: settingsJson, shifts, recurring_shifts: recurring, snapshots, jobs };
  requirePayrollRevision(payrollRevision, payload);
  return payload;
}

/** A user's rows that are not soft-deleted. These tables hold few rows per user. */
async function liveRows<T extends "recurring_shifts" | "wage_snapshots">(
  ctx: QueryCtx,
  table: T,
  userId: string,
): Promise<{ [K in "recurring_shifts" | "wage_snapshots"]: Doc<K> }[T][]> {
  const rows = await ctx.db
    .query(table as "recurring_shifts" | "wage_snapshots")
    .withIndex("by_user_revision", (q) => q.eq("user_id", userId))
    .collect();
  return rows.filter((r) => r.deleted_at === undefined) as { [K in "recurring_shifts" | "wage_snapshots"]: Doc<K> }[T][];
}

export async function sharesWith(ctx: QueryCtx, userId: string) {
  const [incoming, outgoing] = await Promise.all([
    ctx.db
      .query("shift_shares")
      .withIndex("by_viewer_revision", (q) => q.eq("viewer_id", userId))
      .collect(),
    ctx.db
      .query("shift_shares")
      .withIndex("by_owner_revision", (q) => q.eq("owner_id", userId))
      .collect(),
  ]);
  return { incoming, outgoing };
}

export const friendsBootstrap = query({
  args: {
    preview_start_date: v.optional(v.string()),
    preview_end_date: v.optional(v.string()),
    payroll_revision: v.optional(v.string()),
  },
  handler: async (ctx, { preview_start_date, preview_end_date, payroll_revision }) => {
    const { user } = await requireViewer(ctx);
    const { incoming, outgoing } = await sharesWith(ctx, user.id);
    const blocks = await blocksOf(ctx, user.id, { incoming, outgoing });
    const incomingBy = new Map(incoming.map((s) => [s.owner_id, s]));
    const outgoingBy = new Map(outgoing.map((s) => [s.viewer_id, s]));
    // People I blocked stay listed with no share left, so I can unblock them.
    const blockedByMe = [...blocks].filter(([, block]) => block.byMe).map(([id]) => id);
    const ids = [...new Set([...incomingBy.keys(), ...outgoingBy.keys(), ...blockedByMe])];
    const loadedProfiles = new Map(
      await Promise.all(ids.map(async (id) => [id, await loadedProfileOf(ctx, id)] as const)),
    );

    const friendRows = ids
      .filter((id) => loadedProfiles.get(id) !== undefined)
      .map((id) => {
        const p = loadedProfiles.get(id)!.summary;
        const i: Share | undefined = incomingBy.get(id);
        const o: Share | undefined = outgoingBy.get(id);
        // An email is shown only by sharing: someone I share with, who doesn't share with me,
        // hasn't given me theirs. Builds that label them by email get the username instead.
        const shown = i === undefined ? { ...p, email: null, firstName: p.firstName ?? p.username } : p;
        return {
          json: {
            ...shown,
            sharesWithMe:
              i === undefined
                ? null
                : {
                    hidden: i.hidden,
                    showEarningsToMe: i.show_earnings,
                    sharedAt: i.created_at,
                    notificationFrequency: i.muted ? "muted" : "instant",
                    ownerMuted: i.owner_muted,
                  },
            iShareWith:
              o === undefined
                ? null
                : { showEarningsToThem: o.show_earnings, sharedAt: o.created_at, ownerMuted: o.owner_muted },
          },
          block: blocks.get(id),
          sortName: (shown.firstName ?? shown.username ?? shown.email ?? "").toLowerCase(),
        };
      });
    const bySortName = (a: { sortName: string }, b: { sortName: string }) =>
      a.sortName < b.sortName ? -1 : a.sortName > b.sortName ? 1 : 0;

    const visibleIncoming = incoming.filter((s) => !blocks.has(s.owner_id));
    const range = {
      from: preview_start_date === undefined ? undefined : weekStart(preview_start_date),
      to: preview_end_date === undefined ? undefined : weekEnd(preview_end_date),
    };
    const perSharer = await Promise.all(
      visibleIncoming.map(async (s) => {
        const loaded = loadedProfiles.get(s.owner_id)!;
        const [latestRow, recurringRows] = await Promise.all([
          ctx.db
            .query("user_shifts")
            .withIndex("by_user_shift_date", (q) => q.eq("user_id", s.owner_id))
            .order("desc")
            .filter((q) => q.eq(q.field("deleted_at"), undefined))
            .first(),
          liveRows(ctx, "recurring_shifts", s.owner_id),
        ]);
        const schedule = await sharedSchedule(
          ctx,
          s.owner_id,
          s.show_earnings,
          range,
          undefined,
          payroll_revision,
          {
            profile: loaded.profile,
            settings: loaded.settings,
            profilePictureUrl: loaded.profilePictureUrl,
            recurringRows,
          },
        );
        const latest = latestRow?.shift_date;
        const hasRecurring = recurringRows.length > 0;
        return {
          share: s,
          sharer: {
            ...loaded.summary,
            sharedAt: s.created_at,
            showEarnings: schedule.show_earnings,
            hidden: s.hidden,
            hasSharedCalendarContent: latest !== undefined || hasRecurring,
            latestSharedShiftDate: latest ?? null,
            hasRecurringSharedShifts: hasRecurring,
          },
          previewPayload: {
            sharer_id: s.owner_id,
            ...schedule,
          },
        };
      }),
    );

    const sharers = [...perSharer]
      .sort((a, b) => b.share.created_at.localeCompare(a.share.created_at))
      .map((entry) => entry.sharer);
    const previewPayloads = [...perSharer]
      .sort((a, b) => a.share.owner_id.localeCompare(b.share.owner_id))
      .map((entry) => entry.previewPayload);

    return {
      sharers,
      friends: friendRows.filter((f) => f.block === undefined).sort(bySortName).map((f) => f.json),
      // Someone who blocked me is in neither list, so I can't tell.
      blockedFriends: friendRows.filter((f) => f.block?.byMe === true).sort(bySortName).map((f) => f.json),
      capacity: { canAdd: true, currentCount: outgoing.length, limit: 0 },
      previewPayloads,
    };
  },
});

/** One month of a friend's schedule, padded to whole ISO weeks and the Sunday before. Null without a share. */
export const sharedMonth = query({
  args: { owner_id: v.string(), year: v.number(), month: v.number(), payroll_revision: v.optional(v.string()) },
  handler: async (ctx, { owner_id, year, month, payroll_revision }) => {
    const { user } = await requireViewer(ctx);
    const share = await ctx.db
      .query("shift_shares")
      .withIndex("by_owner_viewer", (q) => q.eq("owner_id", owner_id).eq("viewer_id", user.id))
      .unique();
    if (share === null || (await pairBlocked(ctx, user.id, owner_id))) return null;
    const first = isoDate(Date.UTC(year, month - 1, 1));
    const last = isoDate(Date.UTC(year, month, 0));
    return {
      owner_id,
      ...(await sharedSchedule(
        ctx,
        owner_id,
        share.show_earnings,
        { from: carryInStart(first), to: weekEnd(last) },
        first.slice(0, 7),
        payroll_revision,
      )),
    };
  },
});

export const myUsername = query({
  args: {},
  handler: async (ctx) => {
    const { user } = await requireViewer(ctx);
    const profile = await ctx.db
      .query("profiles")
      .withIndex("by_uuid", (q) => q.eq("id", user.id))
      .unique();
    return profile?.username ?? null;
  },
});

/**
 * Port of set_my_profile_username. An empty name clears it. Errors carry the codes
 * "username_invalid", "username_blocked" and "username_taken".
 */
export const setMyUsername = mutation({
  args: { username: v.string() },
  handler: async (ctx, { username }) => {
    const { user } = await requireViewer(ctx);
    const value = username.trim().toLowerCase();
    if (value !== "") {
      if (isObjectionable(value)) reject("username_blocked", "Username blocked by safety filter");
      if (!/^[a-z0-9_]{3,20}$/.test(value) || !/[a-z]/.test(value)) reject("username_invalid");
      const taken = await ctx.db
        .query("profiles")
        .withIndex("by_username", (q) => q.eq("username", value))
        .first();
      if (taken !== null && taken.id !== user.id) reject("username_taken");
    }
    const profile = await ctx.db
      .query("profiles")
      .withIndex("by_uuid", (q) => q.eq("id", user.id))
      .unique();
    const now = new Date().toISOString();
    const revision = await nextRevision(ctx);
    if (profile === null) {
      await ctx.db.insert("profiles", {
        id: user.id,
        username: value === "" ? undefined : value,
        created_at: now,
        updated_at: now,
        revision,
      });
    } else {
      await ctx.db.patch(profile._id, {
        username: value === "" ? undefined : value,
        updated_at: now,
        revision,
      });
    }
    return value === "" ? null : value;
  },
});

export const setLastSyncedAt = mutation({
  args: { last_synced_at: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { user } = await requireViewer(ctx);
    const parsed = args.last_synced_at === undefined ? Number.NaN : Date.parse(args.last_synced_at);
    const now = new Date().toISOString();
    const lastSyncedAt = Number.isNaN(parsed) ? now : new Date(parsed).toISOString();
    const profile = await ctx.db
      .query("profiles")
      .withIndex("by_uuid", (q) => q.eq("id", user.id))
      .unique();
    const revision = await nextRevision(ctx);
    if (profile === null) {
      await ctx.db.insert("profiles", {
        id: user.id,
        last_synced_at: lastSyncedAt,
        created_at: now,
        updated_at: now,
        revision,
      });
    } else {
      await ctx.db.patch(profile._id, { last_synced_at: lastSyncedAt, updated_at: now, revision });
    }
    return lastSyncedAt;
  },
});

// ---- Writes ----

export async function shareBetween(ctx: QueryCtx, ownerId: string, viewerId: string) {
  return await ctx.db
    .query("shift_shares")
    .withIndex("by_owner_viewer", (q) => q.eq("owner_id", ownerId).eq("viewer_id", viewerId))
    .unique();
}

/** The user stops sharing with `viewerId`, blocked or not. A block on the pair stays. */
export async function removeShareFor(ctx: MutationCtx, userId: string, viewerId: string) {
  const share = await shareBetween(ctx, userId, viewerId);
  if (share === null) return false;
  await deleteShareKeepingBlock(ctx, share);
  return true;
}

export const removeShare = mutation({
  args: { viewer_id: v.string() },
  handler: async (ctx, { viewer_id }) => await removeShareFor(ctx, (await requireViewer(ctx)).user.id, viewer_id),
});

/** I remove `owner_id` from the people who share with me. */
export const removeSharer = mutation({
  args: { owner_id: v.string() },
  handler: async (ctx, { owner_id }) => {
    const { user } = await requireViewer(ctx);
    const share = await shareBetween(ctx, owner_id, user.id);
    if (share === null) return false;
    await deleteShareKeepingBlock(ctx, share);
    return true;
  },
});

const myShareArgs = {
  viewer_id: v.string(),
  show_earnings: v.optional(v.boolean()),
  owner_muted: v.optional(v.boolean()),
};

/** The owner's side of a share: show_earnings and owner_muted. */
export async function updateMyShareFor(
  ctx: MutationCtx,
  userId: string,
  { viewer_id, ...fields }: ObjectType<typeof myShareArgs>,
) {
  const share = await shareBetween(ctx, userId, viewer_id);
  if (share === null) return false;
  await ctx.db.patch(share._id, { ...fields, revision: await nextRevision(ctx) });
  return true;
}

export const updateMyShare = mutation({
  args: myShareArgs,
  handler: async (ctx, args) => await updateMyShareFor(ctx, (await requireViewer(ctx)).user.id, args),
});

const sharerArgs = {
  owner_id: v.string(),
  hidden: v.optional(v.boolean()),
  muted: v.optional(v.boolean()),
};

/** The viewer's side of a share: hidden (and the legacy `blocked` copy) and muted. */
export async function updateSharerFor(
  ctx: MutationCtx,
  userId: string,
  { owner_id, hidden, muted }: ObjectType<typeof sharerArgs>,
) {
  const share = await shareBetween(ctx, owner_id, userId);
  if (share === null) return false;
  await ctx.db.patch(share._id, {
    ...(hidden === undefined ? {} : { hidden, blocked: hidden }),
    ...(muted === undefined ? {} : { muted }),
    revision: await nextRevision(ctx),
  });
  return true;
}

export const updateSharer = mutation({
  args: sharerArgs,
  handler: async (ctx, args) => await updateSharerFor(ctx, (await requireViewer(ctx)).user.id, args),
});

/**
 * Port of block_user_pair. The block is a user_blocks row, so it needs no share between the
 * two. Shares that exist are hidden as well, as older blocks were.
 */
export const blockUser = mutation({
  args: { other_user_id: v.string() },
  handler: async (ctx, { other_user_id }) => {
    const { user } = await requireViewer(ctx);
    if (other_user_id === user.id) reject("invalid", "Cannot block yourself");
    const [other, mine, theirs] = await Promise.all([
      userByUuid(ctx, other_user_id),
      shareBetween(ctx, user.id, other_user_id),
      shareBetween(ctx, other_user_id, user.id),
    ]);
    if (other === null) reject("not_found", "User not found");
    const shares = [mine, theirs];
    // One block per pair. Overwriting the other user's block would let the blocked user
    // take it over and then unblock themselves.
    if ((await pairBlock(ctx, user.id, other_user_id, shares)).byThem) {
      reject("blocked_by_other", "The other user has blocked this pair");
    }
    await recordBlock(ctx, user.id, other_user_id);
    const toBlock = shares.filter((s): s is Share => s !== null);
    const firstRev = await reserveRevisions(ctx, toBlock.length);
    await Promise.all(
      toBlock.map((share, i) =>
        ctx.db.patch(share._id, {
          hidden: true,
          blocked: true,
          blocked_by_user_id: user.id,
          revision: firstRev + i,
        }),
      ),
    );
    return null;
  },
});

/** Port of unblock_user_pair. Only the user who blocked can unblock. */
export const unblockUser = mutation({
  args: { other_user_id: v.string() },
  handler: async (ctx, { other_user_id }) => {
    const { user } = await requireViewer(ctx);
    if (other_user_id === user.id) reject("invalid", "Cannot unblock yourself");
    const [mine, theirs] = await Promise.all([
      shareBetween(ctx, user.id, other_user_id),
      shareBetween(ctx, other_user_id, user.id),
    ]);
    const shares = [mine, theirs].filter((s): s is Share => s !== null && s.blocked_by_user_id === user.id);
    const removed = await removeBlock(ctx, user.id, other_user_id);
    if (!removed && shares.length === 0) reject("not_found", "No active block exists for this user pair");
    const firstRev = await reserveRevisions(ctx, shares.length);
    await Promise.all(
      shares.map((share, i) =>
        ctx.db.patch(share._id, {
          hidden: false,
          blocked: false,
          blocked_by_user_id: undefined,
          revision: firstRev + i,
        }),
      ),
    );
    return null;
  },
});

// The app maps `code` to its own copy. Builds from before `code` show a generic message and
// never display `error`, which keeps the Postgres version's Norwegian text for them.
const shareErrors = {
  no_identifier: "Vennligst oppgi en gyldig e-post eller et brukernavn",
  not_found: "Fant ingen bruker med denne e-posten eller dette brukernavnet",
  self: "Du kan ikke dele med deg selv",
  blocked: "Du kan ikke dele vaktene dine med denne brukeren",
  exists: "Du deler allerede vaktene dine med denne brukeren",
};

export type ShareFailureCode = keyof typeof shareErrors;
export type ShareResult = { success: true } | { success: false; code: ShareFailureCode; error: string };

const shareFailure = (code: ShareFailureCode): ShareResult => ({ success: false, code, error: shareErrors[code] });

/**
 * Starts sharing the owner's shifts with `targetId`, and tells them. Shared by
 * createShare, shareBack and the MCP server.
 */
export async function startShareFor(
  ctx: MutationCtx,
  ownerId: string,
  targetId: string | null,
  showEarnings: boolean,
): Promise<ShareResult> {
  if (targetId === null) return shareFailure("not_found");
  if (targetId === ownerId) return shareFailure("self");
  const [targetUser, mine, theirs] = await Promise.all([
    userByUuid(ctx, targetId),
    shareBetween(ctx, ownerId, targetId),
    shareBetween(ctx, targetId, ownerId),
  ]);
  if (targetUser === null) return shareFailure("not_found");
  if (await pairBlocked(ctx, ownerId, targetId, [mine, theirs])) return shareFailure("blocked");
  if (mine !== null) return shareFailure("exists");
  await ctx.db.insert("shift_shares", {
    id: crypto.randomUUID(),
    owner_id: ownerId,
    viewer_id: targetId,
    show_earnings: showEarnings,
    blocked: false,
    muted: false,
    owner_muted: false,
    hidden: false,
    created_at: new Date().toISOString(),
    revision: await nextRevision(ctx),
  });
  await queueShareStarted(ctx, ownerId, targetId);
  return { success: true };
}

export const startShare = internalMutation({
  args: { owner_id: v.string(), target_id: v.union(v.string(), v.null()), show_earnings: v.boolean() },
  handler: async (ctx, { owner_id, target_id, show_earnings }): Promise<ShareResult> =>
    await startShareFor(ctx, owner_id, target_id, show_earnings),
});

export const shareBack = mutation({
  args: { recipient_id: v.string(), show_earnings: v.optional(v.boolean()) },
  handler: async (ctx, { recipient_id, show_earnings }): Promise<ShareResult> =>
    await startShareFor(ctx, (await requireViewer(ctx)).user.id, recipient_id, show_earnings ?? false),
});

/**
 * Who an invite link (tidex.no/invite/<user_id>) names, shown before the opener shares their
 * shifts with them. Null when the user does not exist or either of the two blocked the other.
 * Leaves out the email address, since anyone holding the link can ask.
 */
export const invitePreview = query({
  args: { user_id: v.string() },
  handler: async (ctx, { user_id }) => {
    const { user } = await requireViewer(ctx);
    const [inviter, mine, theirs] = await Promise.all([
      userByUuid(ctx, user_id),
      shareBetween(ctx, user.id, user_id),
      shareBetween(ctx, user_id, user.id),
    ]);
    if (inviter === null) return null;
    if (await pairBlocked(ctx, user.id, user_id, [mine, theirs])) return null;
    const { firstName, username, profilePictureUrl, oauthAvatarUrl } = await profileOf(ctx, user_id, inviter);
    return { id: user_id, firstName, username, profilePictureUrl, oauthAvatarUrl, alreadySharing: mine !== null };
  },
});

/**
 * The user a trimmed, non-empty identifier names, or null. An identifier with @ inside
 * it is an email, matched only against verified addresses in Clerk. Anything else is a
 * username, with or without a leading @. N+1 has no phone sign-in, so phone numbers
 * match nobody.
 */
export async function shareTargetFor(ctx: ActionCtx, identifier: string): Promise<string | null> {
  if (identifier.includes("@") && !identifier.startsWith("@")) {
    const clerkUsers = await clerkUsersWithVerifiedEmail(identifier);
    return await ctx.runQuery(internal.sharing.userIdForClerkUsers, {
      clerk_user_ids: clerkUsers.map((u) => u.id),
    });
  }
  const username = identifier.toLowerCase().replace(/^@/, "");
  return await ctx.runQuery(internal.sharing.userIdForUsername, { username });
}

/** Port of manage_sharing_action's createShare. */
export const createShare = action({
  args: { identifier: v.string(), show_earnings: v.optional(v.boolean()) },
  handler: async (ctx, { identifier, show_earnings }): Promise<ShareResult> => {
    const owner = await ctx.runQuery(internal.sharing.viewerId, {});
    if (owner === null) throw new ConvexError({ code: "not_authorized" });
    const trimmed = identifier.trim();
    if (trimmed === "") return shareFailure("no_identifier");
    return await ctx.runMutation(internal.sharing.startShare, {
      owner_id: owner,
      target_id: await shareTargetFor(ctx, trimmed),
      show_earnings: show_earnings ?? false,
    });
  },
});

export const viewerId = internalQuery({
  args: {},
  handler: async (ctx) => (await getViewer(ctx))?.user.id ?? null,
});

export const userIdForClerkUsers = internalQuery({
  args: { clerk_user_ids: v.array(v.string()) },
  handler: async (ctx, { clerk_user_ids }) => {
    for (const id of clerk_user_ids) {
      const user = await userByClerkId(ctx, id);
      if (user !== null) return user.id;
    }
    return null;
  },
});

export const userIdForUsername = internalQuery({
  args: { username: v.string() },
  handler: async (ctx, { username }) =>
    (
      await ctx.db
        .query("profiles")
        .withIndex("by_username", (q) => q.eq("username", username))
        .first()
    )?.id ?? null,
});

/** Port of report_sharing_screenshot: tells the owner whose shifts were captured. */
export const reportScreenshot = mutation({
  args: { sharer_id: v.string() },
  handler: async (ctx, { sharer_id }) => {
    const { user } = await requireViewer(ctx);
    if (sharer_id === user.id) return { success: true, skipped: true };
    if ((await shareBetween(ctx, sharer_id, user.id)) === null) reject("forbidden", "No access to sharer");
    await queueScreenshot(ctx, user.id, sharer_id, undefined);
    return { success: true };
  },
});
