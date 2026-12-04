import { type PricedShift, shiftGrossPay, shiftNetPay } from "@payroll";

/** The `shift_snapshot` a chat message carries (FriendShiftSnapshot). Schema version 1. */
export type ShiftSnapshot = {
  schema_version: 1;
  owner_user_id: string;
  owner_display_name: string;
  owner_avatar_url: string | null;
  shift_id: string;
  job_name: string | null;
  job_color_hex: string | null;
  shift_date: string;
  start_time: string;
  end_time: string;
  paid_hours: number;
  currency: string;
  includes_earnings: boolean;
  gross_pay: number | null;
  net_pay: number | null;
  tax_enabled: boolean;
  source: string;
};

/** The message metadata the backend accepts for a snapshot (messaging.richContentKind). */
export const snapshotMetadata = (snapshot: ShiftSnapshot) => ({ content: { kind: "shift_snapshot", shift_snapshot: snapshot } });

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The snapshot in a message's metadata, or null when it has none this build can draw. */
export function snapshotOf(metadata: unknown): ShiftSnapshot | null {
  if (!isObject(metadata) || !isObject(metadata.content)) return null;
  const content = metadata.content;
  if (typeof content.kind !== "string" || content.kind.trim() !== "shift_snapshot") return null;
  const s = content.shift_snapshot;
  if (!isObject(s) || String(s.schema_version) !== "1") return null;
  if (typeof s.shift_date !== "string" || typeof s.start_time !== "string" || typeof s.end_time !== "string") return null;
  return s as unknown as ShiftSnapshot;
}

/** What the backend's UUID check accepts (versions 1 to 5). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** SnapshotRichContentIdentifier.deterministicUUID: a version 5 style id from a SHA-256 of the seed. */
async function deterministicUuid(seed: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(seed))).slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function normalizedUuid(candidates: (string | null | undefined)[], seed: string): Promise<string> {
  for (const candidate of candidates) {
    const trimmed = candidate?.trim();
    if (trimmed && UUID.test(trimmed)) return trimmed.toLowerCase();
  }
  return deterministicUuid(seed);
}

const blankToNull = (value: string | null | undefined) => value?.trim() || null;

/** "HH:mm" as the server takes it: a shift stored as ending at 24:00 ends at 00:00. */
const wireTime = (time: string) => (time.startsWith("24:00") ? "00:00" : time.slice(0, 5));

export type SnapshotSource = {
  shift: PricedShift;
  jobName: string | null;
  jobColorHex: string | null;
  currency: string;
  owner: { id: string; displayName: string; avatarUrl: string | null };
};

/**
 * OwnShiftSnapshotBuilder and SharedShiftSnapshotBuilder: the shift as the recipient may see it.
 * Pay figures go in only when the recipient may see the owner's earnings.
 */
export async function buildSnapshot(source: SnapshotSource, includesEarnings: boolean): Promise<ShiftSnapshot> {
  const { shift, owner } = source;
  const row = shift.shift;
  return {
    schema_version: 1,
    owner_user_id: await normalizedUuid([owner.id], `owner:${owner.id}`),
    owner_display_name: owner.displayName.trim() || "User",
    owner_avatar_url: owner.avatarUrl,
    shift_id: await normalizedUuid([row.id, row.recurring_id], `shift:${owner.id}:${row.id}:${row.shift_date}:${row.start_time}:${row.end_time}`),
    job_name: blankToNull(source.jobName),
    job_color_hex: blankToNull(source.jobColorHex),
    shift_date: row.shift_date,
    start_time: wireTime(row.start_time),
    end_time: wireTime(row.end_time),
    paid_hours: shift.computed.paidHours,
    currency: source.currency,
    includes_earnings: includesEarnings,
    gross_pay: includesEarnings ? shiftGrossPay(shift) : null,
    net_pay: includesEarnings ? shiftNetPay(shift) : null,
    tax_enabled: shift.taxEnabled,
    source: "shift_details_sheet",
  };
}

/**
 * ForwardedShiftSnapshotBuilder: the earnings stay only when the viewer owns the shift and the
 * recipient may see the viewer's earnings.
 */
export function forwardedSnapshot(snapshot: ShiftSnapshot, viewerId: string, recipientSeesEarnings: boolean): ShiftSnapshot {
  if (snapshot.owner_user_id === viewerId && recipientSeesEarnings) return snapshot;
  return { ...snapshot, includes_earnings: false, gross_pay: null, net_pay: null, tax_enabled: false };
}
