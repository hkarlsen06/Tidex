import type { Doc } from "../_generated/dataModel";

type DeliveryStatus = Doc<"live_activity_deliveries">["status"];

/** The states the server may still push to. */
export const OPEN_DELIVERY_STATUSES = ["starting", "active", "ending"] as const satisfies readonly DeliveryStatus[];

/** A delivery the server may still push to: starting, active or ending. */
export function isOpenDelivery(status: DeliveryStatus): boolean {
  return (OPEN_DELIVERY_STATUSES as readonly DeliveryStatus[]).includes(status);
}
