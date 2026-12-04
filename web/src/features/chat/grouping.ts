// FriendsChatMessageGrouping.swift: consecutive user messages from one sender within five
// minutes share a bubble group. Replies, deleted messages and shift snapshots stand alone;
// an image message joins the group before it only if nothing precedes it, and only a
// caption-less image message lets the next one join.

const MAX_GAP_MS = 5 * 60_000;

export type GroupPosition = "standalone" | "leading" | "middle" | "trailing";

export type Groupable = {
  sender_user_id: string;
  message_type: string;
  created_at: string;
  deleted_at: string | null;
  reply_to_message_id: string | null;
  body: string | null;
  attachmentCount: number;
  isShiftSnapshot: boolean;
};

const hasText = (m: Groupable) => (m.body ?? "").trim().length > 0;

export function shouldGroup(a: Groupable, b: Groupable): boolean {
  if (a.sender_user_id !== b.sender_user_id) return false;
  if (a.message_type !== "user" || b.message_type !== "user") return false;
  if (a.deleted_at !== null || b.deleted_at !== null) return false;
  if (a.isShiftSnapshot || b.isShiftSnapshot) return false;
  const aContinues = a.reply_to_message_id === null && (a.attachmentCount === 0 || !hasText(a));
  const bJoins = b.reply_to_message_id === null && b.attachmentCount === 0;
  if (!aContinues || !bJoins) return false;
  const gap = Date.parse(b.created_at) - Date.parse(a.created_at);
  return gap >= 0 && gap <= MAX_GAP_MS;
}

export function groupPosition(joinsPrevious: boolean, joinsNext: boolean): GroupPosition {
  if (joinsPrevious) return joinsNext ? "middle" : "trailing";
  return joinsNext ? "leading" : "standalone";
}

export const joinsPrevious = (p: GroupPosition) => p === "middle" || p === "trailing";
export const joinsNext = (p: GroupPosition) => p === "leading" || p === "middle";
