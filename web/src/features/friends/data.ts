import { api } from "@convex/_generated/api";
import type { OptimisticLocalStore } from "convex/browser";
import { useConvex, useMutation, useQuery } from "convex/react";
import { useMemo } from "react";
import { PAYROLL_REVISION } from "@/data/writes";
import type { Bootstrap, Friend } from "./model";

const DAY_MS = 86_400_000;
const PREVIEW_DAYS = 30;

const localDate = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** friendsBootstrap's arguments: a preview window 30 days either side of today. */
export function useBootstrapArgs() {
  const today = localDate(Date.now());
  return useMemo(() => {
    const now = Date.parse(`${today}T12:00:00`);
    return {
      preview_start_date: localDate(now - PREVIEW_DAYS * DAY_MS),
      preview_end_date: localDate(now + PREVIEW_DAYS * DAY_MS),
      payroll_revision: PAYROLL_REVISION,
    };
  }, [today]);
}

/** The friends tab's data, live. Undefined while loading. */
export function useFriendsBootstrap(): Bootstrap | undefined {
  return useQuery(api.sharing.friendsBootstrap, useBootstrapArgs());
}

/** Applies `change` to the friend in every friendsBootstrap result the client holds. */
function patchFriend(
  store: OptimisticLocalStore,
  friendId: string,
  change: (friend: Friend) => Friend | null,
) {
  for (const { args, value } of store.getAllQueries(api.sharing.friendsBootstrap)) {
    if (!value) continue;
    const friends = value.friends.flatMap((f) => {
      if (f.id !== friendId) return [f];
      const next = change(f);
      return next ? [next] : [];
    });
    const sharers =
      friends.find((f) => f.id === friendId)?.sharesWithMe === null
        ? value.sharers.filter((s) => s.id !== friendId)
        : value.sharers;
    store.setQuery(api.sharing.friendsBootstrap, args, { ...value, friends, sharers });
  }
}

/** Without the other direction, a friend with no share left leaves the list. */
const orNull = (friend: Friend) => (friend.sharesWithMe || friend.iShareWith ? friend : null);

/**
 * Every server write on a friendship, each shown at once and rolled back by Convex when the
 * call fails, like ManageSharingViewModel's optimistic updates.
 */
export function useFriendWrites() {
  const convex = useConvex();
  const updateMyShare = useMutation(api.sharing.updateMyShare).withOptimisticUpdate((store, args) =>
    patchFriend(store, args.viewer_id, (f) =>
      f.iShareWith
        ? {
            ...f,
            iShareWith: {
              ...f.iShareWith,
              ...(args.show_earnings === undefined ? {} : { showEarningsToThem: args.show_earnings }),
              ...(args.owner_muted === undefined ? {} : { ownerMuted: args.owner_muted }),
            },
          }
        : f,
    ),
  );
  const updateSharer = useMutation(api.sharing.updateSharer).withOptimisticUpdate((store, args) =>
    patchFriend(store, args.owner_id, (f) =>
      f.sharesWithMe
        ? {
            ...f,
            sharesWithMe: {
              ...f.sharesWithMe,
              ...(args.hidden === undefined ? {} : { hidden: args.hidden }),
              ...(args.muted === undefined ? {} : { notificationFrequency: args.muted ? ("muted" as const) : ("instant" as const) }),
            },
          }
        : f,
    ),
  );
  const removeShare = useMutation(api.sharing.removeShare).withOptimisticUpdate((store, args) =>
    patchFriend(store, args.viewer_id, (f) => orNull({ ...f, iShareWith: null })),
  );
  const removeSharer = useMutation(api.sharing.removeSharer).withOptimisticUpdate((store, args) =>
    patchFriend(store, args.owner_id, (f) => orNull({ ...f, sharesWithMe: null })),
  );
  const shareBack = useMutation(api.sharing.shareBack).withOptimisticUpdate((store, args) =>
    patchFriend(store, args.recipient_id, (f) =>
      f.iShareWith
        ? f
        : { ...f, iShareWith: { showEarningsToThem: args.show_earnings ?? false, sharedAt: new Date().toISOString(), ownerMuted: false } },
    ),
  );
  const blockUser = useMutation(api.sharing.blockUser);
  const unblockUser = useMutation(api.sharing.unblockUser);
  const getOrCreateDirect = useMutation(api.threads.getOrCreateDirect);

  return useMemo(
    () => ({
      convex,
      setShowEarnings: (friendId: string, show: boolean) => updateMyShare({ viewer_id: friendId, show_earnings: show }),
      setOwnerMuted: (friendId: string, muted: boolean) => updateMyShare({ viewer_id: friendId, owner_muted: muted }),
      setMuted: (friendId: string, muted: boolean) => updateSharer({ owner_id: friendId, muted }),
      setHidden: (friendId: string, hidden: boolean) => updateSharer({ owner_id: friendId, hidden }),
      removeShare: (friendId: string) => removeShare({ viewer_id: friendId }),
      removeSharer: (friendId: string) => removeSharer({ owner_id: friendId }),
      shareBack: (friendId: string, showEarnings = false) => shareBack({ recipient_id: friendId, show_earnings: showEarnings }),
      block: (friendId: string) => blockUser({ other_user_id: friendId }),
      unblock: (friendId: string) => unblockUser({ other_user_id: friendId }),
      /** The direct thread's id, made if need be. Throws when the pair may not message. */
      openDirectThread: async (friendId: string) => {
        const thread = await getOrCreateDirect({ other_user_id: friendId });
        if (!thread) throw new Error("direct_thread_not_allowed");
        return thread.thread_id;
      },
    }),
    [convex, updateMyShare, updateSharer, removeShare, removeSharer, shareBack, blockUser, unblockUser, getOrCreateDirect],
  );
}
