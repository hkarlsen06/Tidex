import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

/** The `fcm_token` an iPhone's row gets, since only Android has a real one. */
export const apnsPlaceholder = (apnsToken: string) => `apns_${apnsToken.slice(0, 32)}`;

/** Deletes a phone's registration and the Live Activity deliveries that belong to it. */
export async function deletePushDevice(ctx: MutationCtx, device: Doc<"push_devices">) {
  for (const delivery of await ctx.db
    .query("live_activity_deliveries")
    .withIndex("by_push_device_shift", (q) => q.eq("push_device_id", device.id))
    .collect()) {
    await ctx.db.delete(delivery._id);
  }
  await ctx.db.delete(device._id);
}

/**
 * APNs reported one of a phone's tokens dead. Only a row that still holds that token changes,
 * because the phone can register a new one while the send is in flight. A row whose other
 * token is gone too is deleted: a reinstall registers under a new device id, and its old row
 * would otherwise stay for good.
 */
export async function forgetDeadToken(
  ctx: MutationCtx,
  deviceId: string,
  field: "apns_token" | "live_activity_push_to_start_token",
  token: string,
) {
  const device = await ctx.db
    .query("push_devices")
    .withIndex("by_uuid", (q) => q.eq("id", deviceId))
    .unique();
  if (device === null || device[field] !== token) return;
  const other = field === "apns_token" ? device.live_activity_push_to_start_token : device.apns_token;
  if (other === undefined) await deletePushDevice(ctx, device);
  else await ctx.db.patch(device._id, { [field]: undefined, updated_at: new Date().toISOString() });
}
