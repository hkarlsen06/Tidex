import type { FriendShift, SchedulePayload } from "./schedule";

/**
 * Prices a friend's shifts with the shared pay engine when the owner shares earnings.
 * The engine (`@payroll` computeShiftsInRange) has not landed yet, so every shift keeps
 * `pay: null` and the schedule shows times only.
 */
export function priceShifts(payload: SchedulePayload, shifts: FriendShift[], _from: string, _to: string): FriendShift[] {
  if (!payload.show_earnings) return shifts;
  return shifts;
}
