import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

// Blocks between two users. A block is a user_blocks row, so it works for a pair with no
// share and outlives one. Blocks made before that table exist only as blocked_by_user_id on
// the pair's shift_shares rows, and blockUser still sets that flag on the rows it finds, so
// every check here counts both places.

type Share = Doc<"shift_shares">;

/** Who has blocked a pair, seen from one of the two. */
export type PairBlock = { byMe: boolean; byThem: boolean };

function blockRow(ctx: QueryCtx, blockerId: string, blockedId: string) {
  return ctx.db
    .query("user_blocks")
    .withIndex("by_blocker_blocked", (q) => q.eq("blocker_id", blockerId).eq("blocked_id", blockedId))
    .unique();
}

export function shareBetween(ctx: QueryCtx, ownerId: string, viewerId: string) {
  return ctx.db
    .query("shift_shares")
    .withIndex("by_owner_viewer", (q) => q.eq("owner_id", ownerId).eq("viewer_id", viewerId))
    .unique();
}

/** Who has blocked the pair, seen from `userId`. Pass both of the pair's share rows when they are already read. */
export async function pairBlock(
  ctx: QueryCtx,
  userId: string,
  otherId: string,
  shares?: (Share | null)[],
): Promise<PairBlock> {
  const [mine, theirs, rows] = await Promise.all([
    blockRow(ctx, userId, otherId),
    blockRow(ctx, otherId, userId),
    shares ?? Promise.all([shareBetween(ctx, userId, otherId), shareBetween(ctx, otherId, userId)]),
  ]);
  const flags = rows.flatMap((s) => (s?.blocked_by_user_id === undefined ? [] : [s.blocked_by_user_id]));
  return {
    byMe: mine !== null || flags.includes(userId),
    byThem: theirs !== null || flags.some((id) => id !== userId),
  };
}

/** True when either of the two has blocked the other. */
export async function pairBlocked(ctx: QueryCtx, userId: string, otherId: string, shares?: (Share | null)[]) {
  if (userId === otherId) return false;
  const block = await pairBlock(ctx, userId, otherId, shares);
  return block.byMe || block.byThem;
}

/** Everyone in a block with `userId`, in either direction. Pass the user's shares when they are already read. */
export async function blocksOf(
  ctx: QueryCtx,
  userId: string,
  shares?: { incoming: Share[]; outgoing: Share[] },
): Promise<Map<string, PairBlock>> {
  const [made, received, outgoing, incoming] = await Promise.all([
    ctx.db
      .query("user_blocks")
      .withIndex("by_blocker_blocked", (q) => q.eq("blocker_id", userId))
      .collect(),
    ctx.db
      .query("user_blocks")
      .withIndex("by_blocked", (q) => q.eq("blocked_id", userId))
      .collect(),
    shares?.outgoing ??
      ctx.db
        .query("shift_shares")
        .withIndex("by_owner_revision", (q) => q.eq("owner_id", userId))
        .collect(),
    shares?.incoming ??
      ctx.db
        .query("shift_shares")
        .withIndex("by_viewer_revision", (q) => q.eq("viewer_id", userId))
        .collect(),
  ]);
  const blocks = new Map<string, PairBlock>();
  const add = (otherId: string, byMe: boolean) => {
    const block = blocks.get(otherId) ?? { byMe: false, byThem: false };
    blocks.set(otherId, { byMe: block.byMe || byMe, byThem: block.byThem || !byMe });
  };
  for (const b of made) add(b.blocked_id, true);
  for (const b of received) add(b.blocker_id, false);
  for (const s of outgoing) if (s.blocked_by_user_id !== undefined) add(s.viewer_id, s.blocked_by_user_id === userId);
  for (const s of incoming) if (s.blocked_by_user_id !== undefined) add(s.owner_id, s.blocked_by_user_id === userId);
  return blocks;
}

/** For code that walks every share: tells whether a share's pair is blocked. */
export async function blockedShareCheck(ctx: QueryCtx): Promise<(share: Share) => boolean> {
  const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const pairs = new Set((await ctx.db.query("user_blocks").collect()).map((b) => key(b.blocker_id, b.blocked_id)));
  return (share) => share.blocked_by_user_id !== undefined || pairs.has(key(share.owner_id, share.viewer_id));
}

/** Records that `blockerId` blocked `blockedId`. One row per direction. */
export async function recordBlock(ctx: MutationCtx, blockerId: string, blockedId: string) {
  if ((await blockRow(ctx, blockerId, blockedId)) !== null) return;
  await ctx.db.insert("user_blocks", { blocker_id: blockerId, blocked_id: blockedId, created_at: new Date().toISOString() });
}

/**
 * Deletes a share. A block from before user_blocks lives on the row itself, so it moves to
 * the table first: removing a share must never lift a block.
 */
export async function deleteShareKeepingBlock(ctx: MutationCtx, share: Share) {
  const blocker = share.blocked_by_user_id;
  if (blocker === share.owner_id) await recordBlock(ctx, blocker, share.viewer_id);
  if (blocker === share.viewer_id) await recordBlock(ctx, blocker, share.owner_id);
  await ctx.db.delete(share._id);
}

/** Takes `blockerId`'s block of `blockedId` out of user_blocks. Whether there was one. */
export async function removeBlock(ctx: MutationCtx, blockerId: string, blockedId: string) {
  const row = await blockRow(ctx, blockerId, blockedId);
  if (row === null) return false;
  await ctx.db.delete(row._id);
  return true;
}
