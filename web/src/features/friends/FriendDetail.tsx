import { localDate } from "@/features/shifts/dates";
import { addDays } from "@payroll";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowDownToLine, ArrowUpToLine, ChevronLeft, CornerUpLeft, Eye, EyeOff, Hand, MessageCircle, UserMinus } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { currentLanguage, t } from "@/i18n";
import { useOffline } from "@/data/connection";
import { errorMessage } from "@/data/errors";
import { useViewer } from "@/data/viewer";
import { closeNotifications } from "@/features/push";
import { Avatar } from "@/ui/Avatar";
import { Collapse } from "@/ui/Collapse";
import { confirm } from "@/ui/Confirm";
import { ListRow, ListSection, ToggleRow } from "@/ui/List";
import { Sheet } from "@/ui/Sheet";
import { toast } from "@/ui/Toast";
import { useBackToList } from "./backToList";
import { useFriendWrites } from "./data";
import { useOpenChat } from "./openChat";
import { FriendSchedule, initialMonth } from "./FriendSchedule";
import { useDirectThreads } from "./list";
import { isBottomed, useHiddenOutgoing, usePlacements } from "./localPrefs";
import {
  avatarUrl,
  type Bootstrap,
  type Connection,
  connectionOf,
  contactInfo,
  displayName,
  firstNameOnly,
  type Friend,
  friendsSince,
  shareFailureMessage,
} from "./model";
import { selectPreview, shiftsInRange } from "./schedule";

/**
 * One friend. With a schedule to show, the page is that schedule (SharedShiftsListView), and a button
 * with their name opens the profile and every setting for the friendship in a sheet
 * (FriendProfileView). A friend who only sees my shifts has no schedule, so the profile is the page.
 */
export function FriendDetail({ friend, bootstrap, date, dates, profile = false }: { friend: Friend; bootstrap: Bootstrap; date?: string; dates?: string[]; profile?: boolean }) {
  const connection = connectionOf(friend);
  const sharer = bootstrap.sharers.find((s) => s.id === friend.id) ?? null;
  const preview = bootstrap.previewPayloads.find((p) => p.sharer_id === friend.id);
  const today = localDate();
  const previewShift = preview ? selectPreview(shiftsInRange(preview, addDays(today, -30), addDays(today, 30)), preview.owner_time_zone, Date.now()) : null;
  const navigate = useNavigate();
  // `profile` in the URL opens the sheet on arrival, from a card's avatar or the chat header, or when
  // it appears on this page. Closing drops it, so a reload shows the schedule.
  const [profileOpen, setProfileOpen] = useState(profile);
  useEffect(() => {
    if (profile) setProfileOpen(true);
  }, [profile]);
  const showProfile = (open: boolean) => {
    setProfileOpen(open);
    if (!open && profile) {
      void navigate({ to: "/friends/$friendId", params: { friendId: friend.id }, search: (s) => ({ ...s, profile: undefined }), replace: true, resetScroll: false, state: true });
    }
  };
  const { open: openChat, opening } = useOpenChat();
  // Opening the calendar clears the friend's delivered shared-shift notifications, as iOS does.
  useEffect(() => {
    void closeNotifications((url) => url.split("?")[0] === `/friends/${friend.id}`);
  }, [friend.id]);
  const start = initialMonth(dates?.[0] ?? date ?? previewShift?.shift.shiftDate ?? null, sharer?.latestSharedShiftDate ?? null, sharer?.hasRecurringSharedShifts ?? false);
  const message = (closeFirst: boolean) => ({
    opening: opening === friend.id,
    open: () => {
      if (closeFirst) showProfile(false);
      void openChat(friend.id);
    },
  });

  if (connection === "outgoing") {
    const contact = contactInfo(friend);
    return (
      <div className="mx-auto w-full max-w-[640px] px-4 pb-10 md:px-6 xl:px-8">
        <BackLink />
        <header className="flex items-center gap-4 pt-4 pb-6">
          <Avatar src={avatarUrl(friend)} name={avatarName(friend)} size={64} decorative />
          <div className="min-w-0 flex-1">
            <h1 className="text-title font-bold tracking-tight wrap-anywhere text-text">{displayName(friend)}</h1>
            {contact && <p className="text-subheadline wrap-anywhere text-text-3">{contact}</p>}
          </div>
        </header>
        <FriendSettings friend={friend} connection={connection} message={message(false)} />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[640px] px-4 pb-10 md:px-6 xl:px-8">
      <div className="mt-3 flex min-h-11 items-center gap-2">
        <BackLink />
        <h1 className="sr-only">{displayName(friend)}</h1>
        <ProfileButton friend={friend} onClick={() => showProfile(true)} />
      </div>
      <FriendSchedule key={friend.id} friend={friend} start={start} highlight={dates} />
      <Sheet open={profileOpen} onOpenChange={showProfile} title={<ProfileTitle friend={friend} />}>
        <FriendSettings friend={friend} connection={connection} message={message(true)} />
      </Sheet>
    </div>
  );
}

const avatarName = (friend: Friend) => friend.firstName ?? friend.username ?? friend.email;

function BackLink() {
  const back = useBackToList();
  return (
    <Link to="/friends" onClick={back} className="-ms-2 inline-flex min-h-11 items-center gap-0.5 rounded-full pe-3 text-body text-link underline-offset-2 transition-opacity hover:underline active:opacity-60 lg:hidden">
      <ChevronLeft className="size-6 rtl:-scale-x-100" aria-hidden />
      {t("tabs.sharing")}
    </Link>
  );
}

/** UserMenuButton: the friend's first name and picture, which open their profile. */
function ProfileButton({ friend, onClick }: { friend: Friend; onClick: () => void }) {
  const first = firstNameOnly(friend);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${first}, ${t("friends.accessibility.viewProfile")}`}
      className="press-control glass-floating ms-auto inline-flex min-h-11 max-w-[60%] items-center gap-2 rounded-full ps-4 pe-1.5 text-subheadline font-semibold text-text hover:bg-surface-2"
    >
      <span dir="auto" className="truncate">{first}</span>
      <Avatar src={avatarUrl(friend)} name={avatarName(friend)} size={32} decorative />
    </button>
  );
}

/** FriendProfileView's header: picture, name and how to reach them. */
function ProfileTitle({ friend }: { friend: Friend }) {
  const contact = contactInfo(friend);
  return (
    <span className="flex items-center gap-3">
      <Avatar src={avatarUrl(friend)} name={avatarName(friend)} size={48} decorative />
      <span className="min-w-0">
        <span className="block wrap-anywhere">{displayName(friend)}</span>
        {contact && <span className="block text-subheadline font-normal break-all text-text-3">{contact}</span>}
      </span>
    </span>
  );
}

/** FriendProfileView's sections: notifications, sharing, a message, order and visibility, removal. */
function FriendSettings({ friend, connection, message }: { friend: Friend; connection: Connection; message: { opening: boolean; open: () => void } }) {
  const viewer = useViewer();
  const writes = useFriendWrites();
  const navigate = useNavigate();
  const { hiddenIds, setHidden } = useHiddenOutgoing(viewer.id);
  const { placements, moveToBottom, restore } = usePlacements(viewer.id);
  const thread = useDirectThreads().get(friend.id);
  const [busy, setBusy] = useState(false);
  const offline = useOffline();
  const locked = busy || offline;
  const first = firstNameOnly(friend);
  const name = displayName(friend);
  const bottomed = isBottomed(placements[friend.id], thread?.lastMessageAt ?? null);
  const hidden = friend.sharesWithMe ? friend.sharesWithMe.hidden : hiddenIds.includes(friend.id);
  const since = friendsSince(friend);

  /** A setting write; Convex shows it at once and rolls it back if it fails. Switches don't wait on each other. */
  async function write(action: () => Promise<unknown>, fallback: Parameters<typeof errorMessage>[1]) {
    try {
      await action();
      return true;
    } catch (error) {
      toast.error(!navigator.onLine ? t("sharing.offline.actionFailed") : errorMessage(error, fallback));
      return false;
    }
  }

  /** An action that changes the connection itself, one at a time. */
  async function run(action: () => Promise<unknown>, fallback: Parameters<typeof errorMessage>[1]) {
    if (busy) return false;
    setBusy(true);
    try {
      return await write(action, fallback);
    } finally {
      setBusy(false);
    }
  }

  async function shareBack() {
    await run(async () => {
      const result = await writes.shareBack(friend.id);
      if (!result.success) toast.error(t("sharing.error.shareBack"), { description: shareFailureMessage(result.code) });
    }, "sharing.error.shareBack");
  }

  async function remove(action: "mine" | "theirs") {
    const mine = action === "mine";
    const title = mine ? t("sharing.confirm.stopSharingMyShifts.title", name) : t("sharing.confirm.stopSeeingTheirShifts.title", name);
    const message = mine
      ? connection === "mutual"
        ? t("sharing.confirm.stopSharingMyShifts.mutual", name)
        : t("sharing.confirm.stopSharingMyShifts.outgoingOnly", name)
      : connection === "mutual"
        ? t("sharing.confirm.stopSeeingTheirShifts.mutual", name)
        : t("sharing.confirm.stopSeeingTheirShifts.incomingOnly", name);
    const confirmLabel = mine ? t("sharing.action.stopSharingMyShifts") : t("sharing.action.stopSeeingTheirShifts");
    if (!(await confirm({ title, message, confirmLabel, destructive: true }))) return;
    const ok = await run(
      () => (mine ? writes.removeShare(friend.id) : writes.removeSharer(friend.id)),
      mine ? "sharing.error.removeShare" : "sharing.error.removePerson",
    );
    if (!ok) return;
    if (mine && connection === "outgoing") setHidden(friend.id, false);
    if (connection !== "mutual") await navigate({ to: "/friends", replace: true });
  }

  async function block() {
    const ok = await confirm({
      title: t("friends.chat.blockConfirmTitle").replace("{name}", name),
      message: t("friends.chat.blockConfirmMessage"),
      confirmLabel: t("friends.chat.blockUser"),
      destructive: true,
    });
    if (!ok) return;
    if (await run(() => writes.block(friend.id), "sharing.error.updateSettings")) await navigate({ to: "/friends", replace: true });
  }

  function toggleHidden() {
    if (friend.sharesWithMe) void write(() => writes.setHidden(friend.id, !hidden), "sharing.error.updateSettings");
    else setHidden(friend.id, !hidden);
  }

  return (
    <>
      <Collapse open={offline}>
        <p className="px-4 pb-4 text-footnote text-text-2" role="status">
          {t("sharing.offline.actionsUnavailable")}
        </p>
      </Collapse>
      <ListSection header={t("sharing.notifications.title")}>
        {connection !== "outgoing" && (
          <ToggleRow
            title={t("sharing.menu.notifyMeOfTheirShifts", first)}
            checked={friend.sharesWithMe?.notificationFrequency !== "muted"}
            disabled={offline}
            onCheckedChange={(on) => void write(() => writes.setMuted(friend.id, !on), "sharing.error.updateNotifications")}
          />
        )}
        {connection !== "incoming" && (
          <ToggleRow
            title={t("sharing.menu.notifyThemOfMyShifts", first)}
            checked={!friend.iShareWith?.ownerMuted}
            disabled={offline}
            onCheckedChange={(on) => void write(() => writes.setOwnerMuted(friend.id, !on), "sharing.error.updateNotifications")}
          />
        )}
      </ListSection>

      <ListSection>
        {connection === "incoming" ? (
          <ListRow icon={CornerUpLeft} title={t("sharing.shareBack")} onClick={() => void shareBack()} disabled={locked} />
        ) : (
          <ToggleRow
            title={t("sharing.menu.showThemMyEarnings", first)}
            checked={friend.iShareWith?.showEarningsToThem ?? false}
            disabled={offline}
            onCheckedChange={(on) => void write(() => writes.setShowEarnings(friend.id, on), "sharing.error.updateSettings")}
          />
        )}
      </ListSection>

      <ListSection>
        <ListRow icon={MessageCircle} title={t("friends.chat.messageFriend", name)} onClick={message.open} disabled={offline || message.opening} />
      </ListSection>

      <ListSection footer={t("sharing.profile.orderAndVisibilityFooter", first)}>
        <ListRow
          icon={bottomed ? ArrowUpToLine : ArrowDownToLine}
          title={bottomed ? t("sharing.profile.restoreNormalOrder") : t("sharing.profile.moveToBottom")}
          onClick={() => (bottomed ? restore(friend.id) : moveToBottom(friend.id, thread?.lastMessageAt ?? null))}
        />
        <ListRow
          icon={hidden ? Eye : EyeOff}
          title={hidden ? t("sharing.profile.showInList", first) : t("sharing.profile.hideFromList", first)}
          onClick={toggleHidden}
          disabled={busy || (offline && friend.sharesWithMe !== null)}
        />
      </ListSection>

      <ListSection>
        {connection !== "incoming" && (
          <ListRow icon={UserMinus} title={t("sharing.action.stopSharingMyShifts")} destructive onClick={() => void remove("mine")} disabled={locked} />
        )}
        {connection !== "outgoing" && (
          <ListRow icon={EyeOff} title={t("sharing.action.stopSeeingTheirShifts")} destructive onClick={() => void remove("theirs")} disabled={locked} />
        )}
        <ListRow icon={Hand} title={t("friends.chat.blockUser")} destructive onClick={() => void block()} disabled={locked} />
      </ListSection>

      {since && (
        <Footnote>
          {t(
            "sharing.profile.friendsSince",
            new Intl.DateTimeFormat(currentLanguage(), { day: "numeric", month: "long", year: "numeric" }).format(since),
          )}
        </Footnote>
      )}
    </>
  );
}

function Footnote({ children }: { children: ReactNode }) {
  return <p className="py-2 text-center text-footnote text-text-3">{children}</p>;
}
