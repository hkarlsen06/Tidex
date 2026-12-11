import { useRouterState } from "@tanstack/react-router";
import { Menu, MenuContent, MenuItem, MenuItemIcon, MenuTrigger } from "@ui-sdk/react/menu";
import { AtSign, Copy, Link2, UserPlus, Users, WifiOff } from "lucide-react";
import { AnimatePresence, useReducedMotion } from "motion/react";
import { useState } from "react";
import { PRESS } from "@/features/chat/press";
import { t } from "@/i18n";
import { useViewer } from "@/data/viewer";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { fade, spring } from "@/ui/motion";
import { PageHeader } from "@/ui/PageHeader";
import { Skeleton } from "@/ui/Skeleton";
import { Swap } from "@/ui/Swap";
import { AddFriendSheet } from "./AddFriendSheet";
import { FriendCard } from "./FriendCard";
import { copyInvite, shareInvite } from "./invite";
import { useFriendEntries, visibleEntries } from "./list";
import type { Bootstrap } from "./model";
import { useNow } from "./useNow";
import { popupPanel } from "@/ui/popup";

const menuItem =
  "flex min-h-11 cursor-default items-center gap-3 rounded-md px-3 text-body text-text outline-none data-highlighted:bg-text/6";

/** The toolbar's add menu: invite by link, or add by email or username. */
function AddMenu({ onAddByIdentifier }: { onAddByIdentifier: () => void }) {
  const viewer = useViewer();
  return (
    <Menu>
      <MenuTrigger
        aria-label={t("sharing.addFriend")}
        className={cn("grid size-11 place-items-center rounded-full text-link hover:bg-surface-2 data-open:bg-surface-2", PRESS)}
      >
        <UserPlus className="size-6" aria-hidden />
      </MenuTrigger>
      <MenuContent align="end" className={cn(popupPanel, "min-w-64")}>
        <MenuItem className={menuItem} onSelect={() => void shareInvite(viewer.id)}>
          <MenuItemIcon>
            <Link2 className="size-5 text-link" aria-hidden />
          </MenuItemIcon>
          {t("sharing.invite.action")}
        </MenuItem>
        <MenuItem className={menuItem} onSelect={() => void copyInvite(viewer.id)}>
          <MenuItemIcon>
            <Copy className="size-5 text-link" aria-hidden />
          </MenuItemIcon>
          {t("web.friends.copyInviteLink")}
        </MenuItem>
        <MenuItem className={menuItem} onSelect={onAddByIdentifier}>
          <MenuItemIcon>
            <AtSign className="size-5 text-link" aria-hidden />
          </MenuItemIcon>
          {t("sharing.addByIdentifier")}
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

/** The friends list (FriendsListView): one card per friend, newest activity first. */
export function FriendsList({
  bootstrap,
  failed,
  onRetry,
  selectedId,
  className,
}: {
  bootstrap: Bootstrap | undefined;
  failed: boolean;
  onRetry: () => void;
  selectedId: string | null;
  className?: string;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <div className={cn("mx-auto w-full max-w-[500px] px-4 pb-8 md:px-6", className)}>
      <PageHeader title={t("tabs.sharing")} actions={<AddMenu onAddByIdentifier={() => setAdding(true)} />} />
      <Cards bootstrap={bootstrap} failed={failed} onRetry={onRetry} selectedId={selectedId} onAdd={() => setAdding(true)} />
      <AddFriendSheet open={adding} onOpenChange={setAdding} bootstrap={bootstrap} />
    </div>
  );
}

/** The cards and the list's states. Ticks every second for the shift tiles, apart from the sheet. */
function Cards({
  bootstrap,
  failed,
  onRetry,
  selectedId,
  onAdd,
}: {
  bootstrap: Bootstrap | undefined;
  failed: boolean;
  onRetry: () => void;
  selectedId: string | null;
  onAdd: () => void;
}) {
  const viewer = useViewer();
  const now = useNow();
  const entries = useFriendEntries(bootstrap, now);
  const visible = entries ? visibleEntries(entries, now) : undefined;
  const chatThreadId = useRouterState({ select: (s) => /^\/friends\/chat\/([^/]+)/.exec(s.location.pathname)?.[1] ?? null });
  const nobody = !entries || entries.length === 0;
  const cardMotion = useCardMotion();

  const state = nobody && failed ? "failed" : !visible ? "loading" : visible.length === 0 ? "empty" : "list";
  return (
    // No height glide: the page ends with the list, and a box gliding to a long list's height would
    // hold the page short and clip the cards below the fold while it moves.
    <Swap id={state} resize={false}>
      {state === "failed" ? (
        <div className="flex flex-col items-center px-6 py-12 text-center" role="alert">
          <WifiOff className="mb-4 size-10 text-text-3" strokeWidth={1.5} aria-hidden />
          <h2 className="text-title3 font-semibold text-text">{t("sharing.error.loadFriends")}</h2>
          <p className="mt-2 text-subheadline text-text-2">{t("common.error.loadFailed")}</p>
          <Button className="mt-6" onClick={onRetry}>
            {t("common.retry")}
          </Button>
        </div>
      ) : !visible ? (
        <LoadingCards />
      ) : visible.length === 0 ? (
        <div className="mx-auto flex max-w-sm flex-col items-center px-6 py-12 text-center">
          <Users className="mb-4 size-12 text-text-3" strokeWidth={1.5} aria-hidden />
          <h2 className="text-title3 font-semibold text-text">{t("sharing.empty.title")}</h2>
          <p className="mt-2 text-subheadline text-text-2">{t("sharing.empty.body")}</p>
          <Button className="mt-6" block onClick={() => void shareInvite(viewer.id)}>
            {t("sharing.invite.action")}
          </Button>
          <Button variant="plain" className="mt-2" onClick={onAdd}>
            {t("sharing.addByIdentifier")}
          </Button>
          <p className="mt-4 text-footnote text-text-3">{t("sharing.empty.gotLink")}</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-3" aria-label={t("tabs.sharing")}>
          <AnimatePresence initial={false}>
            {visible.map((entry, index) => (
              <FriendCard
                key={entry.friend.id}
                entry={entry}
                now={now}
                selected={entry.friend.id === selectedId || (chatThreadId !== null && entry.threadId === chatThreadId)}
                motion={{ ...cardMotion, layoutDependency: index }}
              />
            ))}
          </AnimatePresence>
        </ul>
      )}
    </Swap>
  );
}

/** The list's gap, which a card that comes or goes gives back along with its height. */
const GAP = 12;

/**
 * A friend added, hidden or removed grows or shrinks out of the list, and a card that moves up on a
 * new message slides there. Measured only when a card's place changes, not on every tick.
 */
function useCardMotion() {
  const reduce = useReducedMotion();
  const size = reduce ? { duration: 0 } : spring.size;
  const closed = { opacity: 0, height: 0, marginTop: -GAP };
  return {
    layout: "position",
    // With reduced motion a new card takes its full height on its first frame and only fades in.
    initial: reduce ? { opacity: 0 } : closed,
    animate: { opacity: 1, height: "auto", marginTop: 0, transition: { default: size, opacity: fade.in } },
    exit: { ...closed, transition: { default: size, opacity: fade.out } },
    transition: { layout: spring.page },
  } as const;
}

/** Cards shaped like the loaded ones, so the list keeps its height when they arrive. */
function LoadingCards() {
  return (
    <div role="status" aria-label={t("sharing.loading")} className="flex flex-col gap-3">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} aria-hidden className="flex items-end gap-4 rounded-card bg-surface p-3">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Skeleton className="my-1 h-4 w-28 rounded-full" />
            <div className="flex min-h-[52px] items-center gap-2">
              <Skeleton className="size-[52px] shrink-0 rounded-full" />
              <Skeleton className="h-8 w-32 rounded-bubble" />
            </div>
          </div>
          <div className="flex min-w-20 flex-col items-center gap-2 self-stretch border-s border-separator ps-2 pt-1">
            <Skeleton className="h-3 w-10 rounded-full" />
            <div className="flex min-h-[52px] flex-col items-center justify-center gap-1.5">
              <Skeleton className="h-3.5 w-11 rounded-full" />
              <Skeleton className="h-3.5 w-11 rounded-full" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
