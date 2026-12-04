import { Outlet, useRouterState } from "@tanstack/react-router";
import { Component, createContext, type ReactNode, useContext, useState } from "react";
import { t } from "@/i18n";
import { pendingInvite } from "@/app/storage";
import { useViewer } from "@/data/viewer";
import { Spinner } from "@/ui/Spinner";
import { useIsSplit } from "@/ui/useMediaQuery";
import { useFriendsBootstrap } from "./data";
import { FriendDetail } from "./FriendDetail";
import { FriendsList } from "./FriendsList";
import { InviteSheet } from "./InviteSheet";
import type { Bootstrap } from "./model";

type FriendsState = { bootstrap: Bootstrap | undefined; failed: boolean; retry: () => void };
const FriendsContext = createContext<FriendsState | null>(null);

function useFriendsState(): FriendsState {
  const value = useContext(FriendsContext);
  if (!value) throw new Error("useFriendsState() outside FriendsLayout");
  return value;
}

/** Catches a failed friendsBootstrap subscription, which useQuery throws while rendering. */
class LoadBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function BootstrapProvider({ retry, children }: { retry: () => void; children: ReactNode }) {
  const bootstrap = useFriendsBootstrap();
  return <FriendsContext.Provider value={{ bootstrap, failed: false, retry }}>{children}</FriendsContext.Provider>;
}

const selectedFriendId = (pathname: string) => /^\/friends\/(?!chat\/)([^/]+)/.exec(pathname)?.[1] ?? null;

/** The friends screens: list and detail side by side from 1024 px, one at a time below. */
function Panes() {
  const { bootstrap, failed, retry } = useFriendsState();
  const wide = useIsSplit();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const atList = pathname.replace(/\/$/, "") === "/friends";
  const list = <FriendsList bootstrap={bootstrap} failed={failed} onRetry={retry} selectedId={selectedFriendId(pathname)} />;

  if (!wide) return atList ? list : <Outlet />;
  return (
    <div className="grid grid-cols-[minmax(20rem,26rem)_minmax(0,1fr)]">
      <div className="h-[calc(100dvh-var(--banner-h,0px))] overflow-y-auto border-e border-separator">{list}</div>
      <div className="h-[calc(100dvh-var(--banner-h,0px))] min-w-0 overflow-y-auto">
        <Outlet />
      </div>
    </div>
  );
}

/** Shows the invite a link left behind, once per invite (MainTabView.presentPendingInvite). */
function PendingInvite() {
  const viewer = useViewer();
  const [inviterId, setInviterId] = useState(() => (viewer.is_impersonating ? null : (pendingInvite.for(viewer.id)?.inviterId ?? null)));
  if (!inviterId) return null;
  return (
    <InviteSheet
      key={inviterId}
      inviterId={inviterId}
      viewerId={viewer.id}
      onShared={() => {}}
      onClose={() => {
        // A newer link opened while this one was up stays for next time.
        if (pendingInvite.for(viewer.id)?.inviterId === inviterId) pendingInvite.clear();
        setInviterId(pendingInvite.for(viewer.id)?.inviterId ?? null);
      }}
    />
  );
}

export function FriendsLayout() {
  const [attempt, setAttempt] = useState(0);
  const retry = () => setAttempt((n) => n + 1);
  const failedState: FriendsState = { bootstrap: undefined, failed: true, retry };
  return (
    <>
      <LoadBoundary
        key={attempt}
        fallback={
          <FriendsContext.Provider value={failedState}>
            <Panes />
          </FriendsContext.Provider>
        }
      >
        <BootstrapProvider retry={retry}>
          <Panes />
        </BootstrapProvider>
      </LoadBoundary>
      <PendingInvite />
    </>
  );
}

/** /friends: the list on phones; on wide screens the list is beside this, so ask for a pick. */
export function FriendsIndex() {
  const wide = useIsSplit();
  if (!wide) return null;
  return (
    <div className="grid h-full place-items-center px-8 text-center">
      <p className="max-w-xs text-subheadline text-text-2">{t("web.friends.selectFriend")}</p>
    </div>
  );
}

/** /friends/$friendId: the friend's profile and schedule. */
export function FriendRoute({ friendId }: { friendId: string }) {
  const { bootstrap } = useFriendsState();
  if (!bootstrap) {
    return (
      <div className="grid place-items-center py-24">
        <Spinner className="size-6" label={t("sharing.loading")} />
      </div>
    );
  }
  const friend = bootstrap.friends.find((f) => f.id === friendId);
  if (!friend) {
    return (
      <div className="grid place-items-center px-8 py-24 text-center">
        <p className="max-w-xs text-subheadline text-text-2">{t("web.friends.selectFriend")}</p>
      </div>
    );
  }
  return <FriendDetail key={friend.id} friend={friend} bootstrap={bootstrap} />;
}
