import { api } from "@convex/_generated/api";
import { useMutation } from "convex/react";
import { Check, UsersRound, WifiOff } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { errorCode, errorMessage } from "@/data/errors";
import { useViewer } from "@/data/viewer";
import { useFriendsBootstrap } from "@/features/friends/data";
import { contactInfo, displayName, avatarUrl, type Friend, seesMyEarnings } from "@/features/friends/model";
import { type MessageKey, t } from "@/i18n";
import { Avatar } from "@/ui/Avatar";
import { cn } from "@/ui/cn";
import { Collapse } from "@/ui/Collapse";
import { ListSection } from "@/ui/List";
import { Sheet } from "@/ui/Sheet";
import { Spinner } from "@/ui/Spinner";
import { Swap } from "@/ui/Swap";
import { useInbox } from "./inbox";

/** A `stage` failure with its own message, such as an image that could not be made. */
export class StagingFailed extends Error {
  constructor(readonly key: MessageKey) {
    super(key);
  }
}

/** A friend the shift can go to, and whether they may see the sender's earnings (ShareRecipient). */
export type Recipient = { id: string; canSeeOwnerEarnings: boolean };

/** Friends with a share in either direction, the last conversation first (SendAttachmentRecipientOrdering). */
function useRecipients() {
  const bootstrap = useFriendsBootstrap();
  const inbox = useInbox();
  return useMemo(() => {
    if (!bootstrap) return undefined;
    const lastTalked = new Map<string, string>();
    for (const thread of inbox?.threads ?? []) {
      if (thread.kind === "direct" && thread.counterpart_user_id && thread.last_message_at) lastTalked.set(thread.counterpart_user_id, thread.last_message_at);
    }
    const collator = new Intl.Collator(undefined, { sensitivity: "base" });
    return bootstrap.friends
      .filter((f) => f.sharesWithMe || f.iShareWith)
      .sort((a, b) => {
        const at = lastTalked.get(a.id);
        const bt = lastTalked.get(b.id);
        if (at && bt && at !== bt) return at > bt ? -1 : 1;
        if (at && !bt) return -1;
        if (!at && bt) return 1;
        return collator.compare(displayName(a), displayName(b));
      });
  }, [bootstrap, inbox]);
}

/**
 * SendShiftToChatSheet and SendAttachmentToChatSheet: pick a friend, and the attachment waits in
 * that chat's composer for the person to send (iOS stages it the same way). `stage` puts it there
 * once the thread exists; a rejection shows as the sheet's error.
 */
export function SendToChatSheet({
  open,
  onOpenChange,
  stage,
  onStaged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  stage: (recipient: Recipient, threadId: string) => Promise<void>;
  onStaged?: () => void;
}) {
  const viewer = useViewer();
  const recipients = useRecipients();
  const getOrCreate = useMutation(api.threads.getOrCreateDirect);
  const navigate = useNavigate();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function choose(friend: Friend) {
    if (busyId) return;
    setBusyId(friend.id);
    setError(null);
    try {
      const thread = await getOrCreate({ other_user_id: friend.id });
      if (!thread) throw new Error("direct_thread_not_allowed");
      await stage({ id: friend.id, canSeeOwnerEarnings: seesMyEarnings(friend) }, thread.thread_id);
      onOpenChange(false);
      onStaged?.();
      await navigate({ to: "/friends/chat/$threadId", params: { threadId: thread.thread_id } });
    } catch (cause) {
      const blocked = errorCode(cause) === "direct_thread_not_allowed" || (cause instanceof Error && cause.message === "direct_thread_not_allowed");
      setError(cause instanceof StagingFailed ? t(cause.key) : blocked ? t("friends.chat.openFailed") : errorMessage(cause, "friends.chat.openFailed"));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t("friends.chat.send_to_chat")} size="sm">
      <Swap id={recipients === undefined ? "loading" : recipients.length === 0 ? "empty" : "list"} resize={false}>
        {recipients === undefined ? (
          <div className="flex flex-col items-center gap-3 py-12 text-footnote text-text-2">
            <Spinner className="size-6" />
            {t("friends.chat.send_to_chat.loading")}
          </div>
        ) : recipients.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
            <UsersRound className="size-8 text-text-3" aria-hidden />
            <p className="text-headline text-text">{t("friends.chat.send_to_chat.empty_title")}</p>
            <p className="text-footnote text-text-2">{t("friends.chat.send_to_chat.empty_message")}</p>
          </div>
        ) : (
          <>
            <p className="mb-3 px-1 text-footnote text-text-2">{t("friends.chat.send_to_chat.prompt")}</p>
            <Collapse open={error !== null}>
              <p className="flex items-center gap-2 px-1 pb-3 text-footnote text-danger" role="alert">
                <WifiOff className="size-4 shrink-0" aria-hidden />
                {error}
              </p>
            </Collapse>
            <ListSection className="mb-0">
              {recipients.map((friend) => (
                <button
                  key={friend.id}
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => void choose(friend)}
                  className={cn(
                    "flex min-h-14 w-full items-center gap-3 px-4 py-2 text-start transition-[background-color,opacity] hover:bg-surface-2/60 active:bg-surface-2 disabled:opacity-60",
                  )}
                >
                  <Avatar src={avatarUrl(friend)} name={friend.firstName ?? friend.username ?? friend.email} size={40} decorative />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body text-text">{displayName(friend)}</span>
                    {contactInfo(friend) && <span className="block truncate text-footnote text-text-3">{contactInfo(friend)}</span>}
                  </span>
                  {busyId === friend.id ? (
                    <span className="grid animate-fade-in">
                      <Spinner className="size-5" />
                    </span>
                  ) : (
                    <Check className="size-5 opacity-0" aria-hidden />
                  )}
                </button>
              ))}
            </ListSection>
          </>
        )}
      </Swap>
    </Sheet>
  );
}
