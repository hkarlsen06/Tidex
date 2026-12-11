import { ChevronDown, MessageCircle } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { t } from "@/i18n";
import { cn } from "@/ui/cn";
import { ease, fade, RISE, spring } from "@/ui/motion";
import { scrollBehavior } from "@/ui/scrollBehavior";
import { Spinner } from "@/ui/Spinner";
import { Swap } from "@/ui/Swap";
import { dayKey, dayLabel, firstName, type PreviewKind, previewText } from "./format";
import { type GroupPosition, groupPosition, joinsNext, shouldGroup } from "./grouping";
import { MessageRow, type RowStatus, TypingRow } from "./MessageRow";
import type { ShiftSnapshot } from "./snapshot";
import type { ChatAttachment, ChatMessage } from "./useChatThread";
import type { Message } from "./useThreadMessages";

const OLDER_TRIGGER_PX = 1600;
const PINNED_PX = 2;
const READ_DEBOUNCE_MS = 200;
const PILL_CAP = 99;

/** A row that arrives while the thread is open grows into place as it fades in, and one that goes shrinks away. */
function useRowMotion() {
  const reduce = useReducedMotion();
  const size = reduce ? { duration: 0 } : spring.size;
  return {
    // With reduced motion a new row takes its full height on its first frame and only fades in.
    initial: reduce ? { opacity: 0 } : { opacity: 0, height: 0, overflow: "hidden" },
    animate: { opacity: 1, height: "auto", transition: { default: size, opacity: fade.in }, transitionEnd: { overflow: "visible" } },
    exit: { opacity: 0, height: 0, overflow: "hidden", transition: { default: size, opacity: fade.out } },
  } as const;
}

const groupable = (m: ChatMessage) => ({
  sender_user_id: m.sender_user_id,
  message_type: m.message_type,
  created_at: m.created_at,
  deleted_at: null,
  reply_to_message_id: m.reply_to_message_id,
  body: m.body,
  attachmentCount: m.attachments.length,
  isShiftSnapshot: m.isShiftSnapshot,
});

export type MessageListProps = {
  messages: ChatMessage[];
  status: "pending" | "success" | "error";
  viewerId: string;
  viewerName: string;
  counterpartName: string;
  counterpartAvatar: string | null;
  typing: boolean;
  readOnly: boolean;
  hasMore: boolean;
  loadingOlder: boolean;
  highlightKey: string | null;
  statusOf: (m: ChatMessage) => RowStatus;
  resolve: (id: string) => Message | null;
  loadOlder: () => void;
  onRetry: (clientId: string) => void;
  onOpenImage: (attachment: ChatAttachment, messageKey: string) => void;
  onJump: (messageId: string) => void;
  onOpenSnapshot: (snapshot: ShiftSnapshot) => void;
  /** The newest message on screen, debounced, while the page is visible. */
  onReadThrough: (messageId: string) => void;
  /** Bumped by the composer's focus, which also marks the newest visible message read. */
  readToken: number;
};

/**
 * The scrolling message list: day separators, grouped rows, the typing row, older pages
 * near the top, and the "New messages" button when something arrives while scrolled up.
 */
export function MessageList(props: MessageListProps) {
  const { messages, viewerId, typing } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  const [pinned, setPinned] = useState(true);
  const [unread, setUnread] = useState(0);
  const [pill, setPill] = useState(false);
  const visible = useRef(new Set<string>());
  const readTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // A message that arrives in the open thread is read out. The list is no live region, so older
  // pages loading at the top stay quiet. null until the first page is in.
  const [arrival, setArrival] = useState("");
  const newestKey = useRef<string | null>(null);
  const newest = messages.at(-1);
  useEffect(() => {
    if (props.status !== "success") return;
    const key = newest?.key ?? "";
    if (newestKey.current !== null && newest && key !== newestKey.current && newest.sender_user_id !== viewerId) {
      const kind: PreviewKind = (newest.body ?? "").trim() ? "text" : newest.isShiftSnapshot ? "shift_snapshot" : newest.attachments.length ? "image" : "unknown";
      setArrival(`${firstName(props.counterpartName)}: ${previewText(newest.body, kind)}`);
    }
    newestKey.current = key;
  }, [props.status, newest, viewerId, props.counterpartName]);

  const rows = useMemo(() => {
    const now = Date.now();
    const last = messages.at(-1);
    const typingJoins =
      typing &&
      last !== undefined &&
      last.sender_user_id !== viewerId &&
      last.message_type === "user" &&
      now - Date.parse(last.created_at) <= 5 * 60_000;
    return messages.map((m, i) => {
      const prev = messages[i - 1];
      const next = messages[i + 1];
      const joinsPrev = prev ? shouldGroup(groupable(prev), groupable(m)) : false;
      let joinsNext = next ? shouldGroup(groupable(m), groupable(next)) : false;
      if (i === messages.length - 1 && typingJoins) joinsNext = true;
      return { message: m, position: groupPosition(joinsPrev, joinsNext) as GroupPosition, day: dayKey(new Date(m.created_at)) };
    });
  }, [messages, typing, viewerId]);

  // The last row only joins its next neighbour here when the typing row continues its group.
  const typingJoins = typing && rows.length > 0 && joinsNext(rows.at(-1)!.position);

  // The rows of the first page appear in place, as do older pages loading above. Only a row that
  // lands below every row already shown, a new message, arrives animated.
  const shownKeys = useRef<Set<string> | null>(null);
  const lastShown = shownKeys.current ? rows.findLastIndex((row) => shownKeys.current!.has(row.message.key)) : Number.POSITIVE_INFINITY;
  useEffect(() => {
    if (props.status !== "pending" || messages.length > 0) shownKeys.current = new Set(messages.map((m) => m.key));
  }, [messages, props.status]);
  const rowMotion = useRowMotion();

  const scrollToBottom = useCallback(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  const reportNewestVisible = useCallback(() => {
    clearTimeout(readTimer.current);
    readTimer.current = setTimeout(() => {
      if (document.visibilityState !== "visible") return;
      for (let i = messages.length - 1; i >= 0; i--) {
        const id = messages[i].id;
        if (id && visible.current.has(id)) {
          props.onReadThrough(id);
          return;
        }
      }
    }, READ_DEBOUNCE_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, props.onReadThrough]);

  // Which messages are on screen, for read marking.
  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.messageId;
          if (!id) continue;
          if (entry.isIntersecting) visible.current.add(id);
          else visible.current.delete(id);
        }
        reportNewestVisible();
      },
      { root },
    );
    root.querySelectorAll<HTMLElement>("[data-message-id]").forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [messages, reportNewestVisible]);

  useEffect(() => {
    if (props.readToken > 0) reportNewestVisible();
  }, [props.readToken, reportNewestVisible]);

  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && reportNewestVisible();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [reportNewestVisible]);

  // Keep the newest message in view while pinned, and the reading position when older pages load.
  const previous = useRef<{ first?: string; last?: string; height: number; top: number; count: number }>({ height: 0, top: 0, count: 0 });
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const before = previous.current;
    const first = messages[0]?.key;
    const last = messages.at(-1)?.key;
    if (before.count === 0 && messages.length > 0) {
      scrollToBottom();
    } else if (first !== before.first && last === before.last && messages.length > before.count) {
      el.scrollTop = before.top + (el.scrollHeight - before.height);
    } else if (last !== before.last && messages.length > 0) {
      const newest = messages.at(-1)!;
      if (newest.sender_user_id === viewerId) {
        setUnread(0);
        setPill(false);
        pinnedRef.current = true;
        setPinned(true);
        scrollToBottom();
      } else if (pinnedRef.current) {
        scrollToBottom();
      } else {
        setUnread((n) => n + 1);
        setPill(true);
      }
    } else if (pinnedRef.current) {
      scrollToBottom();
    }
    previous.current = { first, last, height: el.scrollHeight, top: el.scrollTop, count: messages.length };
  }, [messages, scrollToBottom, viewerId]);

  useLayoutEffect(() => {
    if (typing && pinnedRef.current) scrollToBottom();
  }, [typing, scrollToBottom]);

  // Images and fonts change the content's height after render, and a growing composer or a
  // resizing keyboard or window change the list's own; stay at the bottom while pinned. The list
  // mounts once the first message or the typing row is in, after the loading state.
  const listShown = messages.length > 0 || typing;
  useEffect(() => {
    const el = content.current;
    const list = scroller.current;
    if (!el || !list) return;
    const observer = new ResizeObserver(() => {
      if (pinnedRef.current) scrollToBottom();
      // Read together: the browser may have moved the scroll to keep rows in place, and the
      // scroll event that reports it can come after the next page lands.
      previous.current.height = list.scrollHeight;
      previous.current.top = list.scrollTop;
    });
    observer.observe(el);
    observer.observe(list);
    return () => observer.disconnect();
  }, [scrollToBottom, listShown]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    // The list getting shorter (a growing composer, a keyboard) also fires a scroll, before the
    // resize observer scrolls back down; only scrolling up leaves the bottom.
    const movedUp = el.scrollTop < previous.current.top;
    previous.current.top = el.scrollTop;
    previous.current.height = el.scrollHeight;
    const isPinned = el.scrollHeight - el.scrollTop - el.clientHeight <= PINNED_PX || (pinnedRef.current && !movedUp);
    if (isPinned !== pinnedRef.current) {
      pinnedRef.current = isPinned;
      setPinned(isPinned);
      if (isPinned) {
        setUnread(0);
        setPill(false);
        reportNewestVisible();
      }
    }
    if (el.scrollTop < OLDER_TRIGGER_PX && props.hasMore && !props.loadingOlder) props.loadOlder();
  };

  // The first screenful may not reach the trigger by scrolling; load until it fills or runs out.
  useEffect(() => {
    const el = scroller.current;
    if (el && props.hasMore && !props.loadingOlder && el.scrollTop < OLDER_TRIGGER_PX && messages.length > 0) props.loadOlder();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.hasMore, props.loadingOlder, messages.length]);

  const view = messages.length === 0 && !typing ? (props.status === "pending" ? "loading" : "empty") : "list";
  const pillShown = !pinned || pill;

  return (
    // The children fill the list's height, so the loading and empty states centre in it.
    <Swap id={view} resize={false} className="min-h-0 flex-1 *:h-full">
      {view === "loading" ? (
        <div className="flex h-full items-center justify-center overflow-y-auto px-6">
          <div className="flex flex-col items-center gap-3 text-subheadline text-text-3">
            <Spinner />
            {t("friends.chat.loading")}
          </div>
        </div>
      ) : view === "empty" ? (
        <div className="flex h-full items-center justify-center overflow-y-auto px-6">
          <div className="flex max-w-xs flex-col items-center gap-3 text-center">
            <span className="grid size-[54px] place-items-center rounded-full bg-brand/12 text-link">
              <MessageCircle className="size-[26px]" strokeWidth={2.2} aria-hidden />
            </span>
            <h2 className="text-headline text-text">{t("friends.chat.emptyTitle")}</h2>
            <p className="text-subheadline text-text-2">{t("friends.chat.emptyDescription", props.counterpartName)}</p>
          </div>
        </div>
      ) : (
        <div className="relative h-full">
          <p role="status" className="sr-only">
            {arrival}
          </p>
          <div ref={scroller} onScroll={onScroll} className="h-full overflow-y-auto overscroll-contain" data-testid="chat-scroller">
            <div ref={content} className="mx-auto flex min-h-full w-full max-w-[760px] flex-col justify-end pt-4 pb-3">
              {props.loadingOlder && (
                <div className="flex animate-fade-in justify-center gap-2 py-3 text-footnote text-text-3">
                  <Spinner className="size-4" />
                  {t("friends.chat.loading")}
                </div>
              )}
              <AnimatePresence initial={false}>
                {rows.map(({ message, position, day }, i) => (
                  <motion.div key={message.key} {...rowMotion} initial={i > lastShown ? rowMotion.initial : false}>
                    {(i === 0 || rows[i - 1].day !== day) && (
                      <div className="flex items-center gap-3 px-(--chat-inset) py-2" role="heading" aria-level={2}>
                        <span className="h-px flex-1 bg-separator" />
                        <span className="text-caption2 font-medium text-text-3">{dayLabel(new Date(message.created_at))}</span>
                        <span className="h-px flex-1 bg-separator" />
                      </div>
                    )}
                    <MessageRow
                      message={message}
                      position={position}
                      mine={message.sender_user_id === viewerId}
                      status={props.statusOf(message)}
                      viewerId={viewerId}
                      viewerName={props.viewerName}
                      counterpartName={props.counterpartName}
                      counterpartAvatar={props.counterpartAvatar}
                      highlighted={props.highlightKey === message.key}
                      readOnly={props.readOnly}
                      resolve={props.resolve}
                      onRetry={props.onRetry}
                      onOpenImage={props.onOpenImage}
                      onJump={props.onJump}
                      onOpenSnapshot={props.onOpenSnapshot}
                    />
                  </motion.div>
                ))}
              </AnimatePresence>
              <AnimatePresence initial={false}>
                {typing && (
                  <motion.div key="typing" {...rowMotion}>
                    <TypingRow joins={typingJoins} name={props.counterpartName} avatar={props.counterpartAvatar} />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
          {/* Scroll to the newest message, or, once something new came in below, a pill that says so. */}
          <AnimatePresence initial={false}>
            {pillShown && (
              <motion.button
                key={pill ? "pill" : "latest"}
                type="button"
                onClick={() => {
                  setUnread(0);
                  setPill(false);
                  pinnedRef.current = true;
                  setPinned(true);
                  const el = scroller.current;
                  el?.scrollTo({ top: el.scrollHeight, behavior: scrollBehavior() });
                }}
                aria-label={pill ? undefined : t("friends.chat.scrollToLatest")}
                initial={{ opacity: 0, scale: 0.9, y: RISE }}
                animate={{ opacity: 1, scale: 1, y: 0, transition: { default: spring.page, opacity: fade.in } }}
                exit={{ opacity: 0, scale: 0.9, transition: fade.out }}
                whileTap={{ scale: 0.97, transition: { duration: 0.1, ease: ease.out } }}
                className={cn(
                  "glass-floating absolute bottom-2 left-1/2 flex min-h-11 -translate-x-1/2 items-center gap-2 rounded-full text-text",
                  pill ? "px-4 py-2" : "w-11 justify-center",
                )}
              >
                <ChevronDown className="size-[18px]" strokeWidth={2.5} aria-hidden />
                {pill && <span className="text-footnote font-medium">{t("friends.chat.newMessages")}</span>}
                {pill && unread > 0 && (
                  <span className="rounded-full bg-brand px-1.5 py-0.5 text-caption2 font-semibold text-on-brand tabular">{Math.min(unread, PILL_CAP)}</span>
                )}
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      )}
    </Swap>
  );
}
