import { useNavigate } from "@tanstack/react-router";
import { MessageCircle, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { useViewer } from "@/data/viewer";
import { t } from "@/i18n";
import { Avatar } from "@/ui/Avatar";
import { cn } from "@/ui/cn";
import { SkeletonRows } from "@/ui/Skeleton";
import { chatInitials, type PreviewKind, previewText, relativeTime } from "./format";
import { type ThreadSummary, useInbox } from "./inbox";
import { useTypingThreadIds } from "./typing";

/** Re-renders every 30 s so relative times stay current. */
function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

function TypingDots() {
  return (
    <span className="inline-flex items-center gap-1" aria-label={t("friends.chat.typing.toast.body")}>
      {[0, 1, 2].map((i) => (
        <span key={i} className="size-1.5 animate-pulse rounded-full bg-text-3 motion-reduce:animate-none" style={{ animationDelay: `${i * 150}ms` }} />
      ))}
    </span>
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
    <li>
      <button
        type="button"
        onClick={() => onSelect(thread.thread_id)}
        aria-current={selected ? "true" : undefined}
        className={cn(
          "flex min-h-[72px] w-full items-center gap-3 rounded-lg px-3 py-2.5 text-start transition-colors hover:bg-surface-2/60",
          selected && "bg-surface-2",
        )}
      >
        <Avatar src={avatar} name={chatInitials(name)} size={48} decorative />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className={cn("min-w-0 flex-1 truncate text-body text-text", unread && "font-semibold")}>{name}</span>
            {hasMessage && !typing && (
              <span className={cn("flex shrink-0 items-center gap-1 text-caption", unread ? "text-link" : "text-text-3")}>
                <MetaIcon className={cn("size-3", unread && "fill-current")} aria-hidden />
                {relativeTime(new Date(thread.last_message_at), now)}
              </span>
            )}
          </span>
          <span className="mt-0.5 flex items-center gap-2">
            <span className={cn("min-w-0 flex-1 truncate text-subheadline", unread ? "font-semibold text-text" : "text-text-2")}>
              {typing ? <TypingDots /> : preview}
            </span>
            {unread && (
              <span
                className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-brand px-1.5 text-caption font-semibold text-on-brand tabular"
                aria-label={t("friends.accessibility.unreadCount", thread.unread_count)}
                data-testid="thread-unread"
              >
                {thread.unread_count > 9 ? "9+" : thread.unread_count}
              </span>
            )}
          </span>
        </span>
      </button>
    </li>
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

  if (inbox === undefined) return <SkeletonRows rows={4} />;
  const threads = inbox.threads.filter((thread) => thread.kind === "direct");
  if (threads.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
        <MessageCircle className="size-8 text-text-3" aria-hidden />
        <p className="text-subheadline text-text-2">{t("friends.chat.emptyTitle")}</p>
      </div>
    );
  }
  const select = onSelect ?? ((threadId: string) => void navigate({ to: "/friends/chat/$threadId", params: { threadId } }));
  return (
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
  );
}
