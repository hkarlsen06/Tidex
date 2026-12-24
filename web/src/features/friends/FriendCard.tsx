import { Link, useNavigate } from "@tanstack/react-router";
import { Calendar, Globe, MessageCircle, Send, X } from "lucide-react";
import { AnimatePresence, type HTMLMotionProps, motion } from "motion/react";
import { type PointerEvent, useEffect, useId, useRef, useState } from "react";
import { relativeTime } from "@/features/chat/format";
import { TypingDots } from "@/features/chat/TypingDots";
import { t } from "@/i18n";
import { errorMessage } from "@/data/errors";
import { Avatar } from "@/ui/Avatar";
import { cn } from "@/ui/cn";
import { Collapse } from "@/ui/Collapse";
import { fade, spring } from "@/ui/motion";
import { Spinner } from "@/ui/Spinner";
import { Swap } from "@/ui/Swap";
import { toast } from "@/ui/Toast";
import { openedFromList } from "./backToList";
import { compactCountdown } from "./countdown";
import { useFriendWrites } from "./data";
import type { CardMessage, FriendEntry } from "./list";
import { useOpenChat } from "./openChat";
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

const CLOCK = "tabular text-subheadline font-medium";
const NEXT_DAY = "tabular text-caption2 font-medium";

/**
 * The right-hand tile: the friend's current, next or last shift in the viewer's clock (FriendCard
 * shift tile). Every card's tile has one width, so the hairline runs down the list on one line.
 */
function ShiftTile({ entry, now }: { entry: FriendEntry; now: number }) {
  return (
    <span className="flex min-w-20 flex-col">
      <TileWidth />
      <TileContent entry={entry} now={now} />
    </span>
  );
}

/**
 * Sets the tile's width, as iOS shiftTileWidth does: at least 80px, and wide enough for the widest
 * clock row, a globe beside a next-day end time. The clocks are centred and the "+1" hangs past the
 * end time, so the row leaves room for it on both sides. Drawn as generated content, so it adds no text.
 */
function TileWidth() {
  return (
    <span className="invisible flex h-0 overflow-hidden">
      <span className={cn(NEXT_DAY, "before:content-['+1']")} />
      <Globe className="size-3.5 shrink-0" />
      <span className={cn(CLOCK, "ms-0.5 before:content-['00:00']")} />
      <span className={cn(NEXT_DAY, "before:content-['+1']")} />
    </span>
  );
}

/** Each state is contained, so its text wraps inside the shared width instead of widening the tile. */
function TileContent({ entry, now }: { entry: FriendEntry; now: number }) {
  const zone = viewerZone();
  const interval = entry.preview?.interval;
  if (interval) {
    const status = statusAt(interval, now);
    const statusText = status === "active" ? t("sharing.statusActive") : compactCountdown(now > interval.end ? interval.end : interval.start, interval.start, now);
    const end = endClock(interval, zone);
    const nextDay = endsNextDay(interval, zone);
    const clock = cn(CLOCK, status === "past" ? "text-text-2" : "text-text");
    // Rows as tall as the name and the avatar beside it, so the status sits on the name's baseline
    // and the times centre on the avatar. One globe beside both clocks marks the pair.
    return (
      <span className="flex flex-1 flex-col items-center justify-end gap-2 text-center contain-inline-size">
        <span className="block text-headline">
          <span
            className={cn(
              "text-caption font-semibold tabular",
              status === "active" ? "text-success" : status === "upcoming" ? "text-link" : "text-text-3",
            )}
          >
            {statusText}
          </span>
        </span>
        <span className="flex min-h-[52px] items-center gap-0.5">
          {differs(interval, zone) && <Globe className="size-3.5 shrink-0 text-text-3" aria-label={t("sharing.time.yourTime")} />}
          <span className="flex flex-col items-center">
            <span className={clock}>{clockIn(interval.start, zone)}</span>
            <span className={clock}>
              {nextDay ? (
                <span className="relative" aria-label={t("friends.card.endsNextDay", end)}>
                  {end}
                  {/* Hangs off the end time's top corner, so the two clocks stay aligned. */}
                  <span className={cn(NEXT_DAY, "absolute start-full top-0")} aria-hidden>
                    +1
                  </span>
                </span>
              ) : (
                end
              )}
            </span>
          </span>
        </span>
      </span>
    );
  }
  const empty =
    entry.connection === "userSharesOnly" ? t("sharing.card.notSharingYet") : entry.calendarAvailable ? null : t("sharing.card.noShiftsYet");
  // Wrapped text fills the tile, so it keeps its own gap from the hairline.
  if (empty)
    return (
      <span className="flex flex-1 items-center justify-center ps-2 text-center text-caption font-semibold text-text-3 contain-inline-size">
        <span className="line-clamp-3">{empty}</span>
      </span>
    );
  if (!entry.calendarAvailable) return null;
  return (
    <span className="flex flex-1 flex-col items-center justify-center gap-1 text-center text-caption font-semibold text-link contain-inline-size">
      <Calendar className="size-5" aria-hidden />
      {t("tabs.shifts")}
    </span>
  );
}

const BUBBLE = "rounded-bubble";

/** FriendCardMessageBubble's typing state: three dots in an incoming bubble. */
function TypingBubble({ name }: { name: string }) {
  return (
    <span
      role="status"
      aria-label={t("friends.accessibility.typing", name)}
      data-testid="card-typing"
      className={cn("inline-flex items-center bg-surface-2 px-3 py-2.5", BUBBLE, "rounded-ss-xxs")}
    >
      <TypingDots className="gap-1" dotClassName="size-1.5" />
    </span>
  );
}

/** The last message as a chat bubble: gray from the friend, blue from the viewer (FriendCardMessageBubble). */
function MessageBubble({ message, opened, id }: { message: CardMessage; opened: boolean; id: string }) {
  const outgoing = message.state.startsWith("outgoing");
  const failed = message.state === "outgoingFailed";
  return (
    <span className={cn("flex min-w-0 flex-1", outgoing ? "justify-end" : "justify-start")}>
      <span
        id={id}
        data-testid="card-bubble"
        data-state={message.state === "outgoingSent" && opened ? "outgoingOpened" : message.state}
        className={cn(
          "user-label line-clamp-2 min-w-0 px-3 py-1 text-subheadline break-words",
          BUBBLE,
          outgoing ? "rounded-se-xxs" : "rounded-ss-xxs",
          failed ? "bg-danger/14 text-danger" : outgoing ? "bg-brand text-on-brand" : "bg-surface-2 text-text",
          message.state === "incomingUnread" && "font-semibold",
        )}
      >
        {message.text}
      </span>
    </span>
  );
}

/** The paper plane or bubble and the time above the bubble (messageMeta). Filled means not opened yet. */
function MessageMeta({ message, opened, now }: { message: CardMessage; opened: boolean; now: number }) {
  const state = message.state === "outgoingSent" && opened ? "outgoingOpened" : message.state;
  const label = {
    outgoingSending: t("friends.chat.status.sending"),
    outgoingSent: t("friends.chat.preview_label.sent"),
    outgoingOpened: t("friends.chat.preview_label.opened"),
    outgoingFailed: t("friends.chat.status.failed"),
    incomingUnread: t("friends.chat.previewLabel.new"),
    incomingOpened: t("friends.chat.preview_label.received"),
  }[state];
  const Icon = state === "outgoingFailed" ? X : state.startsWith("outgoing") ? Send : MessageCircle;
  const filled = state === "outgoingSending" || state === "outgoingSent" || state === "incomingUnread";
  return (
    <span
      className={cn(
        "flex shrink-0 items-center gap-0.5 text-caption",
        state === "incomingUnread" ? "text-link" : state === "outgoingFailed" ? "text-danger" : "text-text-3",
      )}
    >
      <Icon className={cn("size-3", filled && "fill-current")} aria-label={label} role="img" />
      <span className="tabular">{relativeTime(new Date(message.at), new Date(now))}</span>
    </span>
  );
}

const LONG_PRESS_MS = 500;

/**
 * One friend in the list (FriendCard). Tapping the card opens the chat; the avatar, a long
 * press or a right click opens the profile; the shift tile opens their calendar. With
 * `calendarOnly` (Home's next shifts) the card shows no message, typing or unread count, has no
 * way to the profile, and a tap anywhere opens the calendar.
 */
export function FriendCard({
  entry: listed,
  now,
  selected,
  calendarOnly = false,
  motion: rowMotion,
}: {
  entry: FriendEntry;
  now: number;
  selected: boolean;
  calendarOnly?: boolean;
  /** How the card arrives, leaves and moves in a list that animates its rows. */
  motion?: HTMLMotionProps<"li">;
}) {
  const entry = calendarOnly ? { ...listed, message: null, typing: false, unread: 0 } : listed;
  const { friend } = entry;
  const name = displayName(friend);
  const navigate = useNavigate();
  const { open, opening } = useOpenChat();
  const opened = entry.message?.opened === true;
  const bubbleId = useId();
  const press = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pressed = useRef(false);
  useEffect(() => () => clearTimeout(press.current), []);

  // Home lists cards too; only the Friends list's cards open screens whose Back returns to it.
  const state = calendarOnly ? undefined : openedFromList;
  const profile = () => void navigate({ to: "/friends/$friendId", params: { friendId: friend.id }, search: { profile: true }, state });
  const calendar = () => void navigate({ to: "/friends/$friendId", params: { friendId: friend.id }, state });
  const cancelPress = () => clearTimeout(press.current);
  const startPress = (event: PointerEvent) => {
    if (calendarOnly || event.pointerType !== "touch") return;
    pressed.current = false;
    press.current = setTimeout(() => {
      pressed.current = true;
      profile();
    }, LONG_PRESS_MS);
  };

  return (
    <motion.li
      {...rowMotion}
      className={cn(
        // Pressing anywhere on the card sinks it, as iOS's card buttons do; the main button's area tints under a pointer.
        "pressable overflow-hidden rounded-card border shadow-subtle",
        // Muted text falls below 4.5:1 on the blue tint, so the selected card uses the secondary grey for it.
        selected ? "border-brand bg-brand/10 [--tx-text-3:var(--tx-text-2)]" : "border-transparent bg-surface [@media(hover:hover)]:has-[[data-card-main]:hover]:bg-surface-2",
      )}
    >
      <div
        className="relative flex items-end gap-4 p-3 select-none [-webkit-touch-callout:none]"
        onContextMenu={(event) => {
          if (calendarOnly) return;
          event.preventDefault();
          profile();
        }}
        onPointerDown={startPress}
        onPointerUp={cancelPress}
        onPointerCancel={cancelPress}
        onPointerLeave={cancelPress}
        onPointerMove={cancelPress}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex min-w-0 items-center gap-1">
            <button
              type="button"
              disabled={opening === friend.id}
              aria-describedby={entry.message ? bubbleId : undefined}
              onClick={() => {
                if (pressed.current) {
                  pressed.current = false;
                  return;
                }
                if (calendarOnly) calendar();
                else void open(friend.id, entry.threadId, state);
              }}
              data-card-main
              className="flex min-w-0 items-center gap-1 text-start after:absolute after:inset-0 after:content-[''] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus"
            >
              <span className="user-label min-w-12 truncate text-headline text-text">{name}</span>
              <AnimatePresence initial={false}>
                {entry.unread > 0 && (
                  <motion.span
                    key="unread"
                    initial={{ opacity: 0, scale: 0.6 }}
                    animate={{ opacity: 1, scale: 1, transition: { default: spring.emphasis, opacity: fade.in } }}
                    exit={{ opacity: 0, scale: 0.6, transition: fade.out }}
                    className="min-w-5 shrink-0 rounded-full bg-brand px-1.5 text-center text-caption leading-5 font-semibold text-on-brand tabular"
                    aria-label={t("friends.accessibility.unreadCount", entry.unread)}
                  >
                    {entry.unread > 9 ? "9+" : entry.unread}
                  </motion.span>
                )}
              </AnimatePresence>
            </button>
            <span className="min-w-1 flex-1" />
            {/* Kept in place while they type, so the name doesn't widen and narrow. */}
            {entry.message && (
              <span aria-hidden={entry.typing || undefined} className={cn("flex transition-[opacity,visibility]", entry.typing && "invisible opacity-0")}>
                <MessageMeta message={entry.message} opened={opened} now={now} />
              </span>
            )}
          </div>
          <div className="flex min-h-[52px] items-center gap-2">
            {calendarOnly ? (
              <span className="shrink-0">
                <RingAvatar entry={entry} now={now} size={52} />
              </span>
            ) : (
              <Link
                to="/friends/$friendId"
                params={{ friendId: friend.id }}
                search={{ profile: true }}
                state={state}
                aria-label={t("friends.accessibility.viewProfile")}
                aria-current={selected ? "page" : undefined}
                className="relative z-10 shrink-0 rounded-full"
              >
                <RingAvatar entry={entry} now={now} size={52} />
              </Link>
            )}
            {/* The last message and the typing dots crossfade in one place. */}
            <Swap id={entry.typing ? "typing" : entry.message ? "message" : "none"} resize={false} className="flex min-w-0 flex-1 *:flex *:min-w-0 *:flex-1">
              {entry.typing ? (
                <span className="flex flex-1 justify-start">
                  <TypingBubble name={firstNameOnly(friend)} />
                </span>
              ) : (
                entry.message && <MessageBubble message={entry.message} opened={opened} id={bubbleId} />
              )}
            </Swap>
          </div>
        </div>
        {entry.calendarAvailable ? (
          <Link
            to="/friends/$friendId"
            params={{ friendId: friend.id }}
            state={state}
            className="relative z-10 flex shrink-0 self-stretch rounded-e-md border-s border-separator transition-colors hover:bg-text/5 focus-visible:outline-offset-1"
          >
            {/* A prefix, not an aria-label, so the name keeps the times the tile shows (2.5.3). */}
            <span className="sr-only">{t("friends.accessibility.shiftsFor", firstNameOnly(friend))}, </span>
            <ShiftTile entry={entry} now={now} />
          </Link>
        ) : (
          <span role="group" aria-label={t("friends.accessibility.shiftsFor", firstNameOnly(friend))} className="flex shrink-0 self-stretch border-s border-separator">
            <ShiftTile entry={entry} now={now} />
          </span>
        )}
      </div>
      <Collapse open={entry.connection === "theyShareOnly"}>
        <ShareBackRow entry={entry} />
      </Collapse>
    </motion.li>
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
    <div className="mx-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-separator py-3">
      <p className="min-w-0 flex-[1_1_8rem] text-footnote text-text-2">{t("sharing.card.cannotSeeYours", firstNameOnly(entry.friend))}</p>
      <button
        type="button"
        onClick={shareBack}
        disabled={busy}
        aria-label={`${title}, ${displayName(entry.friend)}`}
        aria-busy={busy || undefined}
        className="press-control relative ms-auto inline-flex min-h-11 max-w-full items-center rounded-full bg-brand px-4 py-2 text-subheadline font-semibold wrap-anywhere text-on-brand hover:bg-[color-mix(in_srgb,var(--tx-brand)_93%,var(--tx-text))] aria-busy:cursor-progress"
      >
        <span className={cn("transition-opacity", busy && "opacity-0")}>{title}</span>
        {busy && (
          <span className="absolute inset-0 grid animate-fade-in place-items-center">
            <Spinner />
          </span>
        )}
      </button>
    </div>
  );
}
