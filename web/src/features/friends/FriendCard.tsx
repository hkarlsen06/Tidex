import { Link } from "@tanstack/react-router";
import { Calendar, Globe } from "lucide-react";
import { useState } from "react";
import { t } from "@/i18n";
import { errorMessage } from "@/data/errors";
import { Avatar } from "@/ui/Avatar";
import { cn } from "@/ui/cn";
import { Spinner } from "@/ui/Spinner";
import { toast } from "@/ui/Toast";
import { compactCountdown } from "./countdown";
import { useFriendWrites } from "./data";
import type { FriendEntry } from "./list";
import { avatarUrl, displayName, firstNameOnly, shareFailureMessage } from "./model";
import { clockIn, differs, endClock, endsNextDay, statusAt, viewerZone } from "./schedule";

const RING = 3;
const GAP = 3;

/** The avatar, with a progress ring while the friend's shift is under way. */
function RingAvatar({ entry, now, size }: { entry: FriendEntry; now: number; size: number }) {
  const interval = entry.preview?.interval;
  const active = interval && statusAt(interval, now) === "active";
  const progress = active ? Math.min(1, Math.max(0, (now - interval.start) / (interval.end - interval.start))) : 0;
  const name = entry.friend.firstName ?? entry.friend.username ?? entry.friend.email;
  if (!active) return <Avatar src={avatarUrl(entry.friend)} name={name} size={size} decorative />;
  const r = (size - RING) / 2;
  const circumference = 2 * Math.PI * r;
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }} aria-hidden>
      <svg className="absolute inset-0 -rotate-90" width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={RING} className="stroke-success/20" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={RING}
          strokeLinecap="round"
          className="stroke-success transition-[stroke-dashoffset] duration-1000 ease-linear"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - progress)}
        />
      </svg>
      <Avatar src={avatarUrl(entry.friend)} name={name} size={size - 2 * (RING + GAP)} decorative />
    </span>
  );
}

/** The right-hand tile: the friend's current, next or last shift in the viewer's clock (FriendCard shift tile). */
function ShiftTile({ entry, now }: { entry: FriendEntry; now: number }) {
  const zone = viewerZone();
  const interval = entry.preview?.interval;
  if (interval) {
    const status = statusAt(interval, now);
    const statusText = status === "active" ? t("sharing.statusActive") : compactCountdown(now > interval.end ? interval.end : interval.start, interval.start, now);
    const end = endClock(interval, zone);
    const nextDay = endsNextDay(interval, zone);
    return (
      <div className="flex min-w-20 flex-col items-end justify-end text-end">
        <span
          className={cn(
            "text-caption font-semibold",
            status === "active" ? "text-success" : status === "upcoming" ? "text-link" : "text-text-3",
          )}
        >
          {statusText}
        </span>
        <span className={cn("tabular flex items-center gap-1 text-subheadline font-medium", status === "past" ? "text-text-2" : "text-text")}>
          {differs(interval, zone) && <Globe className="size-3.5 text-text-3" aria-label={t("sharing.time.yourTime")} />}
          <span>{clockIn(interval.start, zone)}</span>
        </span>
        <span className={cn("tabular text-subheadline font-medium", status === "past" ? "text-text-2" : "text-text")}>
          {nextDay ? (
            <span aria-label={t("friends.card.endsNextDay", end)}>
              {end}
              <sup className="ms-0.5 text-caption2" aria-hidden>
                +1
              </sup>
            </span>
          ) : (
            end
          )}
        </span>
      </div>
    );
  }
  const empty =
    entry.connection === "userSharesOnly" ? t("sharing.card.notSharingYet") : entry.calendarAvailable ? null : t("sharing.card.noShiftsYet");
  if (empty) return <span className="max-w-28 text-center text-caption font-semibold text-text-3">{empty}</span>;
  if (!entry.calendarAvailable) return null;
  return (
    <span className="flex min-w-20 flex-col items-center gap-1 text-caption font-semibold text-link">
      <Calendar className="size-5" aria-hidden />
      {t("tabs.shifts")}
    </span>
  );
}

/** One friend in the list (FriendCard): opens their profile and schedule. */
export function FriendCard({ entry, now, selected }: { entry: FriendEntry; now: number; selected: boolean }) {
  const { friend } = entry;
  const name = displayName(friend);
  return (
    <li
      className={cn(
        "overflow-hidden rounded-card border bg-surface transition-colors",
        selected ? "border-brand bg-brand/10" : "border-transparent",
      )}
    >
      <Link
        to="/friends/$friendId"
        params={{ friendId: friend.id }}
        aria-current={selected ? "page" : undefined}
        className="flex min-h-20 items-center gap-3 px-4 py-3 hover:bg-surface-2/50 focus-visible:-outline-offset-2"
      >
        <RingAvatar entry={entry} now={now} size={52} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-headline text-text">{name}</span>
          {entry.unread > 0 && (
            <span
              className="mt-1 inline-block min-w-5 rounded-full bg-danger px-1.5 text-center text-caption2 leading-5 font-semibold text-on-danger"
              aria-label={t("friends.accessibility.unreadCount", entry.unread)}
            >
              {entry.unread > 9 ? "9+" : entry.unread}
            </span>
          )}
        </span>
        <span className="flex shrink-0 self-stretch border-s border-separator ps-3" aria-label={t("friends.accessibility.shiftsFor", firstNameOnly(friend))}>
          <span className="flex flex-1 items-center">
            <ShiftTile entry={entry} now={now} />
          </span>
        </span>
      </Link>
      {entry.connection === "theyShareOnly" && <ShareBackRow entry={entry} />}
    </li>
  );
}

/** "Name can't see your shifts" with a Share back button, for friends who only share with the viewer. */
function ShareBackRow({ entry }: { entry: FriendEntry }) {
  const writes = useFriendWrites();
  const [busy, setBusy] = useState(false);
  const title = t("sharing.shareBack");

  async function shareBack() {
    setBusy(true);
    try {
      const result = await writes.shareBack(entry.friend.id, false);
      if (!result.success) toast.error(t("sharing.error.shareBack"), { description: shareFailureMessage(result.code) });
    } catch (error) {
      toast.error(t("sharing.error.shareBack"), { description: errorMessage(error, "sharing.error.shareBack") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-3 border-t border-separator px-4 py-2.5">
      <p className="min-w-0 flex-1 text-footnote text-text-2">{t("sharing.card.cannotSeeYours", firstNameOnly(entry.friend))}</p>
      <button
        type="button"
        onClick={shareBack}
        disabled={busy}
        aria-label={`${title}, ${displayName(entry.friend)}`}
        className="relative inline-flex min-h-9 shrink-0 items-center rounded-full bg-brand px-4 text-subheadline font-semibold text-on-brand disabled:opacity-70"
      >
        <span className={cn(busy && "invisible")}>{title}</span>
        {busy && <Spinner className="absolute inset-x-0 mx-auto" />}
      </button>
    </div>
  );
}
