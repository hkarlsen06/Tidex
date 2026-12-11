import { useNavigate } from "@tanstack/react-router";
import { MessageCircle, Send } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { useViewer } from "@/data/viewer";
import { t } from "@/i18n";
import { Avatar } from "@/ui/Avatar";
import { cn } from "@/ui/cn";
import { fade, spring } from "@/ui/motion";
import { Skeleton } from "@/ui/Skeleton";
import { Swap } from "@/ui/Swap";
import { chatInitials, type PreviewKind, previewText, relativeTime } from "./format";
import { type ThreadSummary, useInbox } from "./inbox";
import { useTypingThreadIds } from "./typing";
import { TypingDots } from "./TypingDots";

/** Re-renders every 30 s so relative times stay current. */
function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** Rows shaped like the loaded ones, so the list keeps its height when they arrive. */
function LoadingRows() {
  return (
    <div role="status" aria-label={t("common.loading")} className="-mx-3 flex flex-col gap-0.5">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} aria-hidden className="flex min-h-[72px] items-center gap-3 px-3 py-2.5">
          <Skeleton className="size-12 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2.5">
            <Skeleton className="h-4 w-2/5 rounded-full" />
            <Skeleton className="h-3.5 w-3/5 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

function Row({
  thread,
  viewerId,
  typing,
  selected,
  now,
  onSelect,
}: {
  thread: ThreadSummary;
  viewerId: string;
  typing: boolean;
  selected: boolean;
  now: Date;
  onSelect: (threadId: string) => void;
}) {
  const name = thread.counterpart_display_name ?? thread.title ?? t("friends.chat.typing.toast.senderFallback");
  const avatar = thread.counterpart_profile_picture_url ?? thread.counterpart_oauth_avatar_url ?? thread.avatar_url;
  const hasMessage = thread.last_message_id !== null;
  const outgoing = hasMessage && thread.last_message_sender_id === viewerId;
  const unread = !outgoing && thread.unread_count > 0;
  const preview = hasMessage ? previewText(thread.last_message_body, thread.last_message_preview_kind as PreviewKind) : null;
  const MetaIcon = outgoing ? Send : MessageCircle;
  return (
    // A thread that moves to the top on a new message slides there.
    <motion.li layout="position" transition={{ layout: spring.page }}>
      <button
        type="button"
        onClick={() => onSelect(thread.thread_id)}
        aria-current={selected ? "true" : undefined}
        className={cn(
          "flex min-h-[72px] w-full items-center gap-3 rounded-lg px-3 py-2.5 text-start transition-colors hover:bg-surface-2/60 active:bg-surface-2",
          selected && "bg-surface-2",
        )}
      >
        <Avatar src={avatar} name={chatInitials(name)} size={48} decorative />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className={cn("min-w-0 flex-1 truncate text-body text-text", unread && "font-semibold")}>{name}</span>
            {/* Kept in place while they type, so the name doesn't widen and narrow. */}
            {hasMessage && (
              <span
                aria-hidden={typing || undefined}
                className={cn(
                  "flex shrink-0 items-center gap-1 text-caption transition-[opacity,visibility]",
                  unread ? "text-link" : "text-text-3",
                  typing && "invisible opacity-0",
                )}
              >
                <MetaIcon className={cn("size-3", unread && "fill-current")} aria-hidden />
                <span className="tabular">{relativeTime(new Date(thread.last_message_at), now)}</span>
              </span>
            )}
          </span>
          <span className="mt-0.5 flex items-center gap-2">
            <span className={cn("min-w-0 flex-1 truncate text-subheadline", unread ? "font-semibold text-text" : "text-text-2")}>
              {typing ? (
                <span className="inline-flex animate-fade-in" aria-label={t("friends.chat.typing.toast.body")}>
                  <TypingDots className="gap-1" dotClassName="size-1.5" />
                </span>
              ) : (
                preview
              )}
            </span>
            <AnimatePresence initial={false}>
              {unread && (
                <motion.span
                  key="unread"
                  initial={{ opacity: 0, scale: 0.6 }}
                  animate={{ opacity: 1, scale: 1, transition: { default: spring.emphasis, opacity: fade.in } }}
                  exit={{ opacity: 0, scale: 0.6, transition: fade.out }}
                  className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-brand px-1.5 text-caption font-semibold text-on-brand tabular"
                  aria-label={t("friends.accessibility.unreadCount", thread.unread_count)}
                  data-testid="thread-unread"
                >
                  {thread.unread_count > 9 ? "9+" : thread.unread_count}
                </motion.span>
              )}
            </AnimatePresence>
          </span>
        </span>
      </button>
    </motion.li>
  );
}

/**
 * The viewer's direct conversations, newest first, from threads:inbox: name, last message,
 * relative time, unread count (9+ above nine) and a typing indicator. Selecting a row opens
 * the thread, or calls `onSelect` when a two-pane layout shows it beside the list.
 */
export function ChatInboxList({ selectedThreadId, onSelect }: { selectedThreadId?: string; onSelect?: (threadId: string) => void }) {
  const viewer = useViewer();
  const inbox = useInbox();
  const typing = useTypingThreadIds();
  const navigate = useNavigate();
  const now = useNow();

  const threads = inbox?.threads.filter((thread) => thread.kind === "direct");
  const select = onSelect ?? ((threadId: string) => void navigate({ to: "/friends/chat/$threadId", params: { threadId } }));
  return (
    // No height glide: the page ends with the list, which a gliding box would clip below the fold while it moves.
    <Swap id={!threads ? "loading" : threads.length === 0 ? "empty" : "list"} resize={false}>
      {!threads ? (
        <LoadingRows />
      ) : threads.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
          <MessageCircle className="size-8 text-text-3" aria-hidden />
          <p className="text-subheadline text-text-2">{t("friends.chat.emptyTitle")}</p>
        </div>
      ) : (
        // The rows' hover box hangs out by their padding, so the avatar and the time sit on the title's edges.
        <ul aria-label={t("web.chat.messages")} className="-mx-3 flex flex-col gap-0.5">
          {threads.map((thread) => (
            <Row
              key={thread.thread_id}
              thread={thread}
              viewerId={viewer.id}
              typing={typing.has(thread.thread_id)}
              selected={thread.thread_id === selectedThreadId}
              now={now}
              onSelect={select}
            />
          ))}
        </ul>
      )}
    </Swap>
  );
}
