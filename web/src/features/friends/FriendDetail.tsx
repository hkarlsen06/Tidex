import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowDownToLine, ArrowUpToLine, ChevronLeft, CornerUpLeft, Eye, EyeOff, Hand, MessageCircle, UserMinus } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { currentLanguage, t } from "@/i18n";
import { useOffline } from "@/data/connection";
import { errorMessage } from "@/data/errors";
import { useViewer } from "@/data/viewer";
import { closeNotifications } from "@/features/push";
import { Avatar } from "@/ui/Avatar";
import { Button } from "@/ui/Button";
import { confirm } from "@/ui/Confirm";
import { ListRow, ListSection, ToggleRow } from "@/ui/List";
import { toast } from "@/ui/Toast";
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
import { addDays, localToday, selectPreview, shiftsInRange } from "./schedule";

/**
 * One friend: who they are, their shared schedule, and every setting for the friendship
 * (FriendProfileView plus SharedShiftsListView, side by side in one screen on the web).
 */
export function FriendDetail({ friend, bootstrap, date, dates }: { friend: Friend; bootstrap: Bootstrap; date?: string; dates?: string[] }) {
  const connection = connectionOf(friend);
  const sharer = bootstrap.sharers.find((s) => s.id === friend.id) ?? null;
  const preview = bootstrap.previewPayloads.find((p) => p.sharer_id === friend.id);
  const today = localToday();
  const previewShift = preview ? selectPreview(shiftsInRange(preview, addDays(today, -30), addDays(today, 30)), preview.owner_time_zone, Date.now()) : null;
  // Opening the calendar clears the friend's delivered shared-shift notifications, as iOS does.
  useEffect(() => {
    void closeNotifications((url) => url.split("?")[0] === `/friends/${friend.id}`);
  }, [friend.id]);
  const start = initialMonth(dates?.[0] ?? date ?? previewShift?.shift.shiftDate ?? null, sharer?.latestSharedShiftDate ?? null, sharer?.hasRecurringSharedShifts ?? false);

  return (
    <div className="mx-auto w-full max-w-[640px] px-4 pb-10 md:px-8">
      <Link
        to="/friends"
        className="-ms-2 mt-3 inline-flex min-h-11 items-center gap-0.5 rounded-full pe-3 text-body text-link md:hidden"
      >
        <ChevronLeft className="size-6 rtl:-scale-x-100" aria-hidden />
        {t("tabs.sharing")}
      </Link>
      <Header friend={friend} />
      {connection !== "outgoing" && <FriendSchedule key={friend.id} friend={friend} start={start} highlight={dates} />}
      <div className="mt-8">
        <FriendSettings friend={friend} connection={connection} />
      </div>
    </div>
  );
}

function Header({ friend }: { friend: Friend }) {
  const { open, opening } = useOpenChat();
  const offline = useOffline();
  const contact = contactInfo(friend);

  return (
    <header className="flex flex-wrap items-center gap-4 pt-4 pb-6">
      <Avatar src={avatarUrl(friend)} name={friend.firstName ?? friend.username ?? friend.email} size={64} decorative />
      <div className="min-w-0 flex-1 basis-48">
        <h1 className="truncate text-title font-bold text-text">{displayName(friend)}</h1>
        {contact && <p className="truncate text-subheadline text-text-3">{contact}</p>}
      </div>
      <Button variant="secondary" loading={opening === friend.id} disabled={offline} onClick={() => void open(friend.id)} className="min-h-11 px-5">
        <MessageCircle className="size-5" aria-hidden />
        {t("friends.chat.messageAction")}
      </Button>
    </header>
  );
}

/** FriendProfileView's sections: notifications, sharing, order and visibility, removal. */
function FriendSettings({ friend, connection }: { friend: Friend; connection: Connection }) {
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
      const result = await writes.shareBack(friend.id, false);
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
      {offline && (
        <p className="mb-4 px-4 text-footnote text-text-2" role="status">
          {t("sharing.offline.actionsUnavailable")}
        </p>
      )}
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
