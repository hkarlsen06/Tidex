import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireViewer } from "./lib/auth";
import { isScheduleTimeZone, saveScheduleTimeZone, scheduleTimeZone } from "./lib/scheduleTimeZone";
import { reject, requireExpectedUser } from "./lib/syncWrite";

export const mine = query({
  args: {},
  handler: async ctx => {
    const { user } = await requireViewer(ctx);
    return await scheduleTimeZone(ctx, user.id);
  },
});

export const setMine = mutation({
  args: { time_zone: v.string(), expected_user_id: v.string() },
  handler: async (ctx, { time_zone, expected_user_id }) => {
    const { user, impersonationSessionId } = await requireViewer(ctx);
    requireExpectedUser(user.id, expected_user_id);
    if (impersonationSessionId !== null) reject("not_authorized");
    if (!isScheduleTimeZone(time_zone)) reject("invalid_time_zone");
    await saveScheduleTimeZone(ctx, user.id, time_zone, false);
    return time_zone;
  },
});
