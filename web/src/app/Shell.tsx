import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { CircleUserRound } from "lucide-react";
import { AnimatePresence, animate, motion, useReducedMotion } from "motion/react";
import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { t } from "@/i18n";
import { useUserSettings } from "@/data/settings";
import { useViewer } from "@/data/viewer";
import { CelebrationOverlay } from "@/features/celebration";
import { sharedMonth } from "@/features/month/store";
import { useInbox } from "@/features/chat/inbox";
import { ChatNotifications, useUnreadThreadCount } from "@/features/chat/shell";
import { FriendsShell } from "@/features/friends/shell";
import { useClockTitle } from "@/features/home/clock/useClockTitle";
import { PushHost, useAppBadge } from "@/features/push";
import { Avatar } from "@/ui/Avatar";
import { cn } from "@/ui/cn";
import { ImpersonationBanner } from "@/features/admin/ImpersonationBanner";
import { Logo } from "@/ui/Logo";
import { fade, spring } from "@/ui/motion";
import { scrollBehavior } from "@/ui/scrollBehavior";
import { ConnectionPill } from "./ConnectionPill";
import { tabReselect } from "./tabReselect";
import { TABS, type TabId } from "./tabs";

/** Unread or pending counts per tab. Features add theirs here (Friends: unread direct threads). */
export function useTabBadges(): Partial<Record<TabId, number>> {
  // No count until the inbox loads, so the one that arrives with it shows as already there.
  const loaded = useInbox() !== undefined;
  const unread = useUnreadThreadCount();
  return { sharing: loaded ? unread : undefined };
}

/** Give each phone tab a common base width before a long translation asks for more. */
function TabIcon({ id, phone = false }: { id: TabId; phone?: boolean }) {
  const slot = phone ? 26 : 32;
  const size = phone ? 24 : 22;
  const viewer = useViewer();
  const settings = useUserSettings();
  const photo = settings?.profile_picture_url ?? viewer.avatar_url;
  // Without a photo iOS draws person.crop.circle.fill in the tab's tint, not initials on a grey disc.
  const Icon = id === "profile" ? CircleUserRound : TABS.find((x) => x.id === id)!.icon!;
  return (
    <span className={cn("grid shrink-0 place-items-center", phone ? "h-[26px] w-[14cqw] max-w-full @max-[17rem]/tabs:h-[24px]" : "size-8")}>
      {id === "profile" && photo ? (
        <Avatar src={photo} name={viewer.displayName} size={slot} decorative />
      ) : (
        <Icon style={{ width: size, height: size }} strokeWidth={1.9} aria-hidden />
      )}
    </span>
  );
}

/** A count that pops in when it first appears and shrinks away when it clears. The count the app opens with doesn't pop. */
function Badge({ count }: { count?: number }) {
  const known = useRef(count !== undefined);
  const pop = known.current;
  useEffect(() => {
    if (count !== undefined) known.current = true;
  }, [count]);
  return (
    <AnimatePresence initial={false}>
      {!!count && (
        <motion.span
          key="badge"
          initial={pop ? { opacity: 0, scale: 0.6 } : false}
          animate={{ opacity: 1, scale: 1, transition: { opacity: fade.in, scale: spring.emphasis } }}
          exit={{ opacity: 0, scale: 0.6, transition: fade.out }}
          className="tabular-nums absolute -top-1 start-[calc(50%+6px)] min-w-[18px] shrink-0 rounded-full bg-danger px-1 text-center text-caption2 leading-[18px] font-semibold text-on-danger md:static md:ms-auto"
        >
          <span aria-hidden>{count > 99 ? "99+" : count}</span>
          <span className="sr-only">{t("friends.accessibility.unreadCount", count)}</span>
        </motion.span>
      )}
    </AnimatePresence>
  );
}

const isOpen = (tab: (typeof TABS)[number], pathname: string) =>
  tab.to === "/" ? pathname === "/" : pathname === tab.to || pathname.startsWith(`${tab.to}/`);

/** The tab a path belongs to, or for a screen outside the tabs such as Add, its first segment. */
const tabOf = (pathname: string) => TABS.find((tab) => isOpen(tab, pathname))?.id ?? pathname.split("/")[1];

const viewTransitionRunning = () => {
  try {
    return document.documentElement.matches(":active-view-transition");
  } catch {
    return false;
  }
};

/** Everything under `parent` but the BottomDock, as few elements as that takes. */
function outsideDock(parent: Element): Element[] {
  return [...parent.children].flatMap((child) => {
    if (child.hasAttribute("data-dock")) return [];
    return child.querySelector("[data-dock]") ? outsideDock(child) : [child];
  });
}

/**
 * Another tab's screen fades in quickly, where it would otherwise cut. Tabs don't slide on iOS, the
 * screen is there from its first frame, and the old one doesn't wait to fade out. The controls that
 * float over the tab bar sit in the same place on every tab, so they stay solid. A phone push or pop
 * already slides (navTransition.ts), so it gets no fade on top.
 */
function useTabFade(main: RefObject<HTMLElement | null>) {
  // The rendered screen's path, which moves with the screen, not when the navigation starts.
  const tab = useRouterState({ select: (s) => tabOf(s.matches.at(-1)?.pathname ?? "/") });
  const reduce = useReducedMotion();
  const shown = useRef(tab);
  useLayoutEffect(() => {
    if (shown.current === tab) return;
    shown.current = tab;
    if (!main.current || reduce || viewTransitionRunning()) return;
    animate(outsideDock(main.current), { opacity: [0, 1] }, fade.in);
  }, [main, tab, reduce]);
}

/** Home and Stats jump to this month, Shifts scrolls to the top and then to today (handleTabReselection). */
function useReselect() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (tab: (typeof TABS)[number]) => {
    if (!isOpen(tab, pathname)) return;
    if (tab.id === "home") {
      sharedMonth.goToCurrent();
      window.scrollTo({ top: 0, behavior: scrollBehavior() });
    } else tabReselect.emit(tab.id);
  };
}

/** Signed-in layout: bottom tab bar under 768 px, sidebar from 768 px. */
export function Shell() {
  const viewer = useViewer();
  const badges = useTabBadges();
  useAppBadge(badges.sharing ?? 0);
  useClockTitle();
  const label = (id: TabId, key: (typeof TABS)[number]["label"]) => (id === "profile" ? viewer.firstName : t(key));
  // The tab shows the first name, so the accessible name also says what the tab is.
  const accessibleName = (id: TabId) => {
    if (id !== "profile") return undefined;
    return viewer.firstName === t("tabs.profile") ? undefined : `${viewer.firstName}, ${t("tabs.profile")}`;
  };
  const reselect = useReselect();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const main = useRef<HTMLElement>(null);
  useTabFade(main);

  return (
    <>
    <ImpersonationBanner />
    <div className="min-h-[calc(100dvh-var(--banner-h,0px))] md:grid md:grid-cols-[15rem_minmax(0,1fr)] lg:grid-cols-[16.5rem_minmax(0,1fr)]">
      <nav
        aria-label={t("web.a11y.mainNavigation")}
        className="sticky top-[var(--banner-h,0px)] hidden h-[calc(100dvh-var(--banner-h,0px))] flex-col gap-1 overflow-y-auto overscroll-contain border-e border-separator bg-surface/70 px-3 py-5 md:flex"
      >
        <Link to="/" className="press-control mb-6 flex w-fit items-center gap-3 rounded-lg px-2 hover:text-link">
          <Logo size={32} />
          <span className="text-title3 font-bold tracking-tight text-text">Tidex</span>
        </Link>
        {TABS.map((tab) => (
          <Link
            key={tab.id}
            to={tab.to}
            activeOptions={{ exact: tab.to === "/" }}
            aria-label={accessibleName(tab.id)}
            onClick={() => reselect(tab)}
            className={cn(
              "row-interactive relative isolate flex min-h-11 shrink-0 items-center gap-3 rounded-lg px-2 text-body font-medium text-text-2 hover:text-text",
              "data-[status=active]:font-semibold data-[status=active]:text-link",
              tab.id === "profile" && "mt-auto",
            )}
          >
            {/* One highlight that slides to the open tab, like the tab bar's. */}
            {isOpen(tab, pathname) && (
              <motion.span layoutId="sidebar-selection" aria-hidden className="absolute inset-0 -z-10 rounded-lg bg-brand/10" transition={spring.page} />
            )}
            <TabIcon id={tab.id} />
            <span dir="auto" className="truncate">{label(tab.id, tab.label)}</span>
            <Badge count={badges[tab.id]} />
          </Link>
        ))}
      </nav>

      <ConnectionPill />
      <PushHost />
      <ChatNotifications />
      <FriendsShell />
      <CelebrationOverlay />
      <main ref={main} id="main" className="min-w-0 pb-[var(--tab-bar-space)]">
        <Outlet />
      </main>

      {!pathname.startsWith("/friends/chat/") && (
        <div
          aria-hidden
          className="pointer-events-none fixed inset-0 z-20 bg-linear-to-t from-background via-background/95 via-82% to-transparent bg-bottom bg-no-repeat md:hidden"
          style={{ backgroundSize: "100% calc(var(--dock-bottom) + var(--dock-h, 0px) + 1rem)" }}
        />
      )}
      <nav
        aria-label={t("web.a11y.mainNavigation")}
        className="glass-floating fixed inset-x-[var(--tab-bar-inset)] [view-transition-name:tab-bar] bottom-[var(--tab-bar-bottom)] z-40 mx-auto h-[var(--tab-bar-h)] max-w-[var(--tab-bar-max-w)] rounded-full p-1 md:hidden"
      >
        <ul className="@container/tabs isolate flex h-full">
          {TABS.map((tab) => (
            <li key={tab.id} className="max-w-[30%] min-w-[44px] flex-auto last:basis-[calc(14cqw+0.25rem)]">
              <Link
                to={tab.to}
                activeOptions={{ exact: tab.to === "/" }}
                aria-label={accessibleName(tab.id)}
                onClick={() => reselect(tab)}
                // Switching tabs doesn't slide on iOS. Tapping the open tab pops back to its first screen.
                viewTransition={isOpen(tab, pathname) ? undefined : false}
                className="press-control relative flex h-full min-h-11 flex-col items-center justify-center gap-0.5 rounded-full px-px text-text-3 hover:bg-text/5 @min-[19rem]/tabs:px-0.5 @min-[21rem]/tabs:px-1 hover:text-text focus-visible:-outline-offset-2 data-[status=active]:text-link"
              >
                {/* One highlight that slides to the open tab, as on iOS. */}
                {isOpen(tab, pathname) && (
                  <motion.span
                    layoutId="tab-bar-selection"
                    aria-hidden
                    className="absolute inset-0 -z-10 rounded-full bg-surface-2 dark:bg-background"
                    transition={spring.page}
                  />
                )}
                <TabIcon id={tab.id} phone />
                <span dir="auto" className="tab-label">{label(tab.id, tab.label)}</span>
                <Badge count={badges[tab.id]} />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
    </>
  );
}
