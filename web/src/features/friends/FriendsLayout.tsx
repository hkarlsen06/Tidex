import { Link, Outlet, useMatches, useRouterState } from "@tanstack/react-router";
import { Users, WifiOff } from "lucide-react";
import { Component, createContext, type ReactNode, useContext, useRef, useState } from "react";
import { t } from "@/i18n";
import { Button, buttonClass } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { EmptyState } from "@/ui/EmptyState";
import { Spinner } from "@/ui/Spinner";
import { useIsSplit } from "@/ui/useMediaQuery";
import { useFriendsBootstrap } from "./data";
import { FriendDetail } from "./FriendDetail";
import { FriendsList } from "./FriendsList";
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
  // Matches change with the screen they render, so a view transition snapshots the screen being left.
  const atList = useMatches({ select: (matches) => matches.some((match) => match.routeId === "/_app/friends/") });
  const list = <FriendsList bootstrap={bootstrap} failed={failed} onRetry={retry} selectedId={selectedFriendId(pathname)} />;

  // The pane's screen fades in when the person picks another friend or chat; the one they leave goes at once,
  // so the pane never holds two copies of a screen. The first screen is just there.
  const firstPath = useRef<string | null>(pathname);
  if (pathname !== firstPath.current) firstPath.current = null;
  const arrived = firstPath.current === null;

  if (!wide) return atList ? list : <Outlet />;
  return (
    <div className="grid grid-cols-[clamp(20rem,34%,26rem)_minmax(0,1fr)]">
      {/* A stable gutter, so a list that grows past the screen doesn't narrow its cards. */}
      <div
        className={cn(
          "peer h-[calc(100dvh-var(--banner-h,0px))] scroll-py-3 overflow-y-auto overscroll-contain border-e border-separator [scrollbar-gutter:stable]",
          atList && "has-[[data-friends-empty]]:col-span-full has-[[data-friends-empty]]:border-e-0",
        )}
      >
        {list}
      </div>
      <div
        className={cn(
          "h-[calc(100dvh-var(--banner-h,0px))] min-w-0 scroll-py-3 overflow-y-auto overscroll-contain [scrollbar-gutter:stable]",
          atList && "peer-has-[[data-friends-empty]]:hidden",
        )}
      >
        <div key={pathname} className={cn(arrived && "animate-fade-in")}>
          <Outlet />
        </div>
      </div>
    </div>
  );
}

export function FriendsLayout() {
  const [attempt, setAttempt] = useState(0);
  const retry = () => setAttempt((n) => n + 1);
  const failedState: FriendsState = { bootstrap: undefined, failed: true, retry };
  return (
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
  );
}

/** /friends: the list on phones; on wide screens the list is beside this, so ask for a pick. */
export function FriendsIndex() {
  const wide = useIsSplit();
  const { bootstrap, failed } = useFriendsState();
  if (!wide || !bootstrap || failed) return null;
  return (
    <div className="grid h-[calc(100dvh-var(--banner-h,0px))] place-items-center px-8 text-center">
      <EmptyState icon={Users} title={t("web.friends.selectFriend")} />
    </div>
  );
}

/** /friends/$friendId: the friend's profile and schedule. */
export function FriendRoute({ friendId, date, dates, profile }: { friendId: string; date?: string; dates?: string[]; profile?: true }) {
  const { bootstrap, failed, retry } = useFriendsState();
  if (failed) {
    return (
      <div role="alert" className="lg:hidden">
        <EmptyState icon={WifiOff} title={t("sharing.error.loadFriends")} message={t("common.error.loadFailed")} action={<Button onClick={retry}>{t("common.retry")}</Button>} />
      </div>
    );
  }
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
      <EmptyState
        icon={Users}
        title={t("sharing.error.noShareAccess")}
        action={<Link to="/friends" className={buttonClass("secondary")}>{t("tabs.sharing")}</Link>}
      />
    );
  }
  return <FriendDetail key={`${friend.id}:${date ?? ""}:${dates?.join() ?? ""}`} friend={friend} bootstrap={bootstrap} date={date} dates={dates} profile={profile === true} />;
}
