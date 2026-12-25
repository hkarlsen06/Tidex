import { useNavigate, useRouterState } from "@tanstack/react-router";
import { X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { api } from "@convex/_generated/api";
import { useConvex, useMutation } from "convex/react";
import { useViewer } from "@/data/viewer";
import { useWorkerMessages } from "@/features/push";
import { t } from "@/i18n";
import { Avatar } from "@/ui/Avatar";
import { cn } from "@/ui/cn";
import { fade, RISE, spring } from "@/ui/motion";
import { noteNewest } from "./arrival";
import { chatInitials, type PreviewKind, previewText } from "./format";
import { type ThreadSummary, useInbox } from "./inbox";
import { isThreadOpen } from "./presence";
import { useTypingChanges } from "./typing";

const SHOW_MS = 6000;
const TYPING_COOLDOWN_MS = 12_000;

/** `threadId` is null for a notice with nowhere to go, such as a screenshot of the schedule. */
type ChatToast = { id: number; threadId: string | null; name: string; avatar: string | null; preview: string };

const nameOf = (thread: ThreadSummary) =>
  thread.counterpart_display_name?.trim() || thread.title?.trim() || t("friends.chat.typing.toast.senderFallback");
const avatarOf = (thread: ThreadSummary) =>
  thread.counterpart_profile_picture_url ?? thread.counterpart_oauth_avatar_url ?? thread.avatar_url;
const messageToast = (thread: ThreadSummary): Omit<ChatToast, "id"> => ({
  threadId: thread.thread_id,
  name: nameOf(thread),
  avatar: avatarOf(thread),
  preview: previewText(thread.last_message_body, thread.last_message_preview_kind as PreviewKind),
});
const chatThreadOf = (url: string) => /^\/friends\/chat\/([^/?#]+)/.exec(url)?.[1];

/**
 * InAppChatToast for the web: one toast at a time, for six seconds, when a message lands in
 * a thread that isn't on screen (and isn't muted), or when someone starts typing there. Those
 * come from threads:inbox and threads:typing. Reactions and screenshots have no live data, so
 * the service worker hands them over as pushes while the app is open. Tapping opens the chat.
 */
export function ChatNotifications() {
  const viewer = useViewer();
  const inbox = useInbox();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [toast, setToast] = useState<ChatToast | null>(null);
  // The time of each thread's newest message so far.
  const lastMessages = useRef<Map<string, string> | null>(null);
  // The last message of each thread that came in while the tab was hidden, so its push can still show the toast.
  const unseen = useRef(new Map<string, string>());
  const typingShownAt = useRef(new Map<string, number>());
  const counter = useRef(0);
  const markRead = useMutation(api.threads.markRead);
  const convex = useConvex();

  const show = (next: Omit<ChatToast, "id">) => setToast({ ...next, id: ++counter.current });

  useEffect(() => {
    if (!inbox) return;
    const previous = lastMessages.current;
    const current = new Map<string, string>();
    lastMessages.current = current;
    for (const thread of inbox.threads) {
      // A thread new to the list counts as one with nothing seen yet.
      const seenAt = previous === null ? null : (previous.get(thread.thread_id) ?? "");
      const { arrived, seen } = noteNewest(seenAt, thread.last_message_at);
      current.set(thread.thread_id, seen);
      // A message that is gone has no toast left to give.
      if (unseen.current.get(thread.thread_id) !== thread.last_message_id) unseen.current.delete(thread.thread_id);
      if (!arrived || thread.kind !== "direct" || thread.last_message_id === null) continue;
      if (thread.last_message_sender_id === viewer.id || thread.muted || thread.unread_count === 0) continue;
      if (isThreadOpen(thread.thread_id)) continue;
      if (document.visibilityState === "visible") show(messageToast(thread));
      else unseen.current.set(thread.thread_id, thread.last_message_id);
    }
  }, [inbox, viewer.id]);

  useWorkerMessages((message) => {
    if (message.type === "markRead") {
      void markRead({ thread_id: message.threadId, through_message_id: message.messageId }).catch(() => {});
      return true;
    }
    const { type, title, body, url, messageId } = message.push;
    const threadId = chatThreadOf(url);
    if (type === "thread_message" || type === "thread_typing") {
      // The inbox and the typing feed bring these live, once the first inbox is in and only while the
      // socket is up. Until then the worker shows the push.
      if (lastMessages.current === null || !navigator.onLine || !convex.connectionState().isWebSocketConnected) return false;
      // A message the inbox brought while the tab was hidden has had no toast yet.
      if (type === "thread_message" && threadId !== undefined && messageId !== null && unseen.current.get(threadId) === messageId) {
        unseen.current.delete(threadId);
        const thread = inbox?.threads.find((x) => x.thread_id === threadId);
        if (thread && !isThreadOpen(threadId)) show(messageToast(thread));
      }
      return true;
    }
    if (type === "shifts_screenshotted") {
      show({ threadId: null, name: title, avatar: null, preview: body });
      return true;
    }
    if ((type !== "thread_reaction" && type !== "thread_screenshot") || threadId === undefined) return false;
    // A reaction in the chat on screen is already in view.
    if (type === "thread_screenshot" || !isThreadOpen(threadId)) show({ threadId, name: title, avatar: null, preview: body });
    return true;
  });

  useTypingChanges((threadId, userId, typing) => {
    if (!typing || userId === viewer.id || pathname === "/friends" || isThreadOpen(threadId)) return;
    const thread = inbox?.threads.find((x) => x.thread_id === threadId);
    if (!thread || thread.kind !== "direct" || thread.counterpart_user_id !== userId) return;
    const now = Date.now();
    if (now - (typingShownAt.current.get(threadId) ?? 0) < TYPING_COOLDOWN_MS) return;
    typingShownAt.current.set(threadId, now);
    show({ threadId, name: nameOf(thread), avatar: avatarOf(thread), preview: t("friends.chat.typing.toast.body") });
  });

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast((current) => (current?.id === toast.id ? null : current)), SHOW_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  // A toast for the thread the person just opened has nothing left to say.
  useEffect(() => {
    if (toast?.threadId && isThreadOpen(toast.threadId)) setToast(null);
  }, [pathname, toast]);

  // The toast that brought the banner in. A newer one only changes what the banner says, with a fade, so
  // there is never a second banner on screen, even for a moment.
  const opener = useRef<number | null>(null);
  if (!toast) opener.current = null;
  else opener.current ??= toast.id;
  const replaced = toast !== null && toast.id !== opener.current;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-[max(0.5rem,env(safe-area-inset-top))] z-[60] [view-transition-name:chat-banner] flex justify-center px-4 md:ps-[calc(15rem+1rem)] lg:ps-[calc(16.5rem+1rem)]">
      <AnimatePresence>
        {toast && (
          <motion.div
            key="chat-toast"
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: -RISE }}
            animate={{ opacity: 1, y: 0, transition: { default: spring.page, opacity: fade.in } }}
            exit={{ opacity: 0, y: -RISE, transition: fade.out }}
            className="pointer-events-auto flex w-full max-w-[500px] items-center gap-3 rounded-card border border-separator bg-surface/98 py-2 ps-3 pe-1 shadow-floating"
            data-testid="chat-toast"
          >
            <button
              type="button"
              onClick={() => {
                const threadId = toast.threadId;
                setToast(null);
                if (threadId) void navigate({ to: "/friends/chat/$threadId", params: { threadId } });
              }}
              className="pressable flex min-w-0 flex-1 items-center gap-3 rounded-lg py-1 text-start"
            >
              <span key={toast.id} className={cn("flex min-w-0 flex-1 items-center gap-3", replaced && "animate-fade-in")}>
                <Avatar src={toast.avatar} fallback={chatInitials(toast.name)} size={44} decorative />
                <span className="min-w-0 flex-1">
                  <span className="user-label block truncate text-body font-medium text-text">{toast.name}</span>
                  <span className="user-label line-clamp-2 text-subheadline text-text-2">{toast.preview}</span>
                </span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label={t("common.dismiss")}
              className="press-control grid size-11 shrink-0 place-items-center rounded-full text-text-3 hover:bg-surface-2 hover:text-text-2"
            >
              <X className="size-4" aria-hidden />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
