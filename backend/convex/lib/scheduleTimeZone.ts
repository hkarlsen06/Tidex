import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { nextRevision } from "./revision";

/*
 * Decision: one fixed schedule time zone per account, editable by its owner, instead of following
 * the latest phone zone. Following the phone needs less setup, but opening the app while
 * travelling would reinterpret every existing and future shift, and two devices could alternate
 * the value. Initialise an absent zone only from a valid incoming named zone, never from the
 * push-device fallback, which can be an Oslo default. Ordinary activity reports never change an
 * established zone. Different work locations in different zones may need a per-job model later.
 */

export function isTimeZone(value: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Named zones shared by Intl and Foundation, without abbreviations or numeric offsets. */
export function isScheduleTimeZone(value: string | undefined): value is string {
  if (value === undefined || value.length > 100) return false;
  if (value !== "UTC" && !/^[A-Z][A-Za-z_+-]*(?:\/[A-Z][A-Za-z0-9_+-]*)+$/.test(value)) return false;
  return isTimeZone(value);
}

export const profileOf = (ctx: QueryCtx, userId: string) =>
  ctx.db.query("profiles").withIndex("by_uuid", (q) => q.eq("id", userId)).unique();

/** Updates the user's profile row, or creates it. An undefined field is cleared. */
export async function saveProfile(ctx: MutationCtx, userId: string, fields: Partial<Pick<Doc<"profiles">, "username" | "schedule_time_zone">>) {
  const profile = await profileOf(ctx, userId);
  const now = new Date().toISOString();
  const row = { ...fields, updated_at: now, revision: await nextRevision(ctx) };
  if (profile === null) await ctx.db.insert("profiles", { id: userId, created_at: now, ...row });
  else await ctx.db.patch(profile._id, row);
}

export async function scheduleTimeZone(ctx: QueryCtx, userId: string) {
  const profile = await profileOf(ctx, userId);
  return isScheduleTimeZone(profile?.schedule_time_zone) ? profile.schedule_time_zone : null;
}

export async function saveScheduleTimeZone(
  ctx: MutationCtx,
  userId: string,
  zone: string,
  onlyIfAbsent: boolean,
) {
  if (onlyIfAbsent && (await profileOf(ctx, userId))?.schedule_time_zone !== undefined) return false;
  await saveProfile(ctx, userId, { schedule_time_zone: zone });
  return true;
}
