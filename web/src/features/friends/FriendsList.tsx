import { Menu, MenuContent, MenuItem, MenuItemIcon, MenuTrigger } from "@ui-sdk/react/menu";
import { AtSign, Copy, Link2, UserPlus, Users, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import { t } from "@/i18n";
import { useViewer } from "@/data/viewer";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { PageHeader } from "@/ui/PageHeader";
import { Spinner } from "@/ui/Spinner";
import { AddFriendSheet } from "./AddFriendSheet";
import { FriendCard } from "./FriendCard";
import { copyInvite, shareInvite } from "./invite";
import { useFriendEntries, visibleEntries } from "./list";
import type { Bootstrap } from "./model";

/** The current time, ticking every `ms`. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

const menuItem =
  "flex min-h-11 cursor-default items-center gap-3 rounded-md px-3 text-body text-text outline-none data-highlighted:bg-surface-2";

/** The toolbar's add menu: invite by link, or add by email or username. */
function AddMenu({ onAddByIdentifier }: { onAddByIdentifier: () => void }) {
  const viewer = useViewer();
  return (
    <Menu>
      <MenuTrigger
        aria-label={t("sharing.addFriend")}
        className="grid size-11 place-items-center rounded-full text-link hover:bg-surface-2 data-open:bg-surface-2"
      >
        <UserPlus className="size-6" aria-hidden />
      </MenuTrigger>
      <MenuContent align="end" className="z-50 min-w-64 rounded-lg bg-surface p-1.5 shadow-floating">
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

/**
 * Where the chat inbox goes once `@/features/chat` exports `ChatInboxList`. The friends
 * list renders it above the cards; until then it renders nothing.
 */
function ChatInboxSlot() {
  return null;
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
    <div className={cn("px-4 pb-8 md:px-6", className)}>
      <PageHeader title={t("tabs.sharing")} actions={<AddMenu onAddByIdentifier={() => setAdding(true)} />} />
      <ChatInboxSlot />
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
  const nobody = !entries || entries.length === 0;

  if (nobody && failed) {
    return (
      <div className="flex flex-col items-center px-6 py-12 text-center" role="alert">
        <WifiOff className="mb-4 size-10 text-text-3" strokeWidth={1.5} aria-hidden />
        <h2 className="text-title3 font-semibold text-text">{t("sharing.error.loadFriends")}</h2>
        <p className="mt-2 text-subheadline text-text-2">{t("common.error.loadFailed")}</p>
        <Button className="mt-6" onClick={onRetry}>
          {t("common.retry")}
        </Button>
      </div>
    );
  }
  if (!visible) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-subheadline text-text-2">
        <Spinner className="size-6" />
        {t("sharing.loading")}
      </div>
    );
  }
  if (visible.length === 0) {
    return (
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
    );
  }
  return (
    <ul className="flex flex-col gap-3" aria-label={t("tabs.sharing")}>
      {visible.map((entry) => (
        <FriendCard key={entry.friend.id} entry={entry} now={now} selected={entry.friend.id === selectedId} />
      ))}
    </ul>
  );
}
