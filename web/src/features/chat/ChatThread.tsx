import { Link, useNavigate } from "@tanstack/react-router";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import { ChevronLeft, MessageCircleOff, MoreHorizontal } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { useCallback, useMemo, useState } from "react";
import { errorCode } from "@/data/errors";
import { useViewer } from "@/data/viewer";
import { useBackToList } from "@/features/friends/backToList";
import { useFriendsBootstrap } from "@/features/friends/data";
import { seesMyEarnings } from "@/features/friends/model";
import { CompactShiftPreview, useCounterpartPreview } from "@/features/friends/preview";
import { useNow } from "@/features/friends/useNow";
import { sharedMonth } from "@/features/month/store";
import { currentLanguage, type MessageKey, t } from "@/i18n";
import { Avatar } from "@/ui/Avatar";
import { cn } from "@/ui/cn";
import { Collapse } from "@/ui/Collapse";
import { confirm } from "@/ui/Confirm";
import { scrollBehavior } from "@/ui/scrollBehavior";
import { EmptyState } from "@/ui/EmptyState";
import { ListRow, ListSection } from "@/ui/List";
import { Sheet } from "@/ui/Sheet";
import { Skeleton } from "@/ui/Skeleton";
import { toast } from "@/ui/Toast";
import { Composer } from "./Composer";
import { chatInitials, firstName } from "./format";
import { Gallery } from "./Gallery";
import { MessageList } from "./MessageList";
import { SendToChatSheet } from "./SendToChatSheet";
import { forwardedSnapshot, type ShiftSnapshot } from "./snapshot";
import { stagedSnapshots } from "./staged";
import { type MessageAction, MessageMenuProvider, type MenuTarget } from "./MessageMenu";
import { useThreadPresence } from "./presence";
import { useCounterpartTyping, useTypingSender } from "./typing";
import { type ChatAttachment, type ChatMessage, useChatThread } from "./useChatThread";
import { useOwnShiftSnapshot } from "./useSendShiftToChat";
import { popupPanel } from "@/ui/popup";

type ReportReason =
  | "harassment_or_bullying"
  | "sexual_content"
  | "hate_or_discriminatory_content"
  | "violence_or_threats"
  | "spam"
  | "inappropriate_profile_or_conduct"
  | "other";

const USER_REASONS: [ReportReason, MessageKey][] = [
  ["harassment_or_bullying", "friends.chat.reason.harassment"],
  ["spam", "friends.chat.reason.spam"],
  ["inappropriate_profile_or_conduct", "friends.chat.reason.inappropriateProfile"],
  ["other", "friends.chat.reason.other"],
];
const MESSAGE_REASONS: [ReportReason, MessageKey][] = [
  ["harassment_or_bullying", "friends.chat.reason.harassment"],
  ["sexual_content", "friends.chat.reason.sexual"],
  ["hate_or_discriminatory_content", "friends.chat.reason.hate"],
  ["violence_or_threats", "friends.chat.reason.violence"],
  ["spam", "friends.chat.reason.spam"],
  ["other", "friends.chat.reason.other"],
];

/** Localized.urlLanguageCode: Norwegian variants use "no", others their language code. */
function siteLanguage(): string {
  const base = currentLanguage().split("-")[0].toLowerCase();
  return ["nb", "nn", "no"].includes(base) ? "no" : base || "en";
}

const HIGHLIGHT_MS = 1200;
/** One side inset for the header, the shift card, the messages and the composer, so their edges and button columns share lines. */
const CHAT_INSET = "[--chat-inset:--spacing(3)] md:[--chat-inset:--spacing(4)]";

export type ChatThreadProps = {
  threadId: string;
  /** "page" fills the screen with a back link on phones; "pane" sits beside a list on wide screens. */
  variant?: "page" | "pane";
};

/**
 * A direct chat, like FriendsThreadView: header with the other person and a menu, the live
 * message list, and the composer. Works as a full page or as the right pane of a two-pane layout.
 */
export function ChatThread({ threadId, variant = "page" }: ChatThreadProps) {
  const viewer = useViewer();
  const model = useChatThread(threadId);
  const typingOut = useTypingSender(threadId);
  const counterpartId = model.counterpart?.user_id ?? null;
  const latestIncomingId = model.messages.findLast((m) => m.sender_user_id === counterpartId)?.id ?? null;
  const typingIn = useCounterpartTyping(threadId, counterpartId, latestIncomingId);
  useThreadPresence(threadId);

  const name = model.counterpart?.display_name ?? t("friends.chat.typing.toast.senderFallback");
  const avatar = model.counterpart?.profile_picture_url ?? model.counterpart?.oauth_avatar_url ?? null;

  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [focusToken, setFocusToken] = useState(0);
  const [readToken, setReadToken] = useState(0);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [gallery, setGallery] = useState<number | null>(null);
  const [report, setReport] = useState<{ messageId: string | null } | null>(null);
  const [safety, setSafety] = useState(false);
  const [forwarding, setForwarding] = useState<ShiftSnapshot | null>(null);
  const navigate = useNavigate();
  const bootstrap = useFriendsBootstrap();
  const now = useNow();
  const preview = useCounterpartPreview(counterpartId, now);
  const ownSnapshot = useOwnShiftSnapshot();
  const counterpartSeesEarnings = bootstrap ? seesMyEarnings(bootstrap.friends.find((f) => f.id === counterpartId)) : null;

  const resolveTarget = useCallback((target: MenuTarget) => model.messages.find((m) => m.key === target.key) ?? null, [model.messages]);

  const onAction = useCallback(
    async (action: MessageAction, message: ChatMessage) => {
      switch (action) {
        case "reply":
          setEditing(null);
          setReplyTo(message);
          setFocusToken((n) => n + 1);
          break;
        case "copy":
          try {
            await navigator.clipboard.writeText(message.body ?? "");
          } catch {
            toast.error(t("web.copy.failed"));
          }
          break;
        case "edit":
          typingOut.stop();
          setReplyTo(null);
          setEditing(message);
          setFocusToken((n) => n + 1);
          break;
        case "delete": {
          const ok = await confirm({
            title: t("friends.chat.deleteConfirm.title"),
            message: t("friends.chat.deleteConfirm.message", firstName(name)),
            confirmLabel: t("friends.chat.action.delete"),
            destructive: true,
          });
          if (!ok) return;
          if (replyTo?.key === message.key) setReplyTo(null);
          if (editing?.key === message.key) setEditing(null);
          await model.remove(message);
          break;
        }
        case "forward":
          if (message.snapshot) setForwarding(message.snapshot);
          break;
        case "report":
          if (message.id) setReport({ messageId: message.id });
          break;
      }
    },
    [editing?.key, model, name, replyTo?.key, typingOut],
  );

  // Like scrollToReplyTarget: load older pages until the message is on the page, then flash it.
  const jumpTo = useCallback(
    async (messageId: string) => {
      const selector = `[data-message-id="${CSS.escape(messageId)}"]`;
      for (let page = 0; !document.querySelector(selector) && page < 20; page++) {
        if (!(await model.loadOlder())) break;
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }
      const row = document.querySelector<HTMLElement>(selector);
      if (!row) return;
      row.scrollIntoView({ block: "center", behavior: scrollBehavior() });
      const target = row.dataset.messageKey ?? null;
      setHighlight(target);
      setTimeout(() => setHighlight((current) => (current === target ? null : current)), HIGHLIGHT_MS);
    },
    [model],
  );

  const openImage = useCallback(
    (attachment: ChatAttachment, messageKey: string) => {
      const index = model.gallery.findIndex(
        (item) => item.messageKey === messageKey && (item.attachment.id ?? item.attachment.localSrc) === (attachment.id ?? attachment.localSrc),
      );
      if (index >= 0) setGallery(index);
    },
    [model.gallery],
  );

  // FriendsThreadShiftSnapshotNavigationResolver: your own shift opens your schedule, a friend's
  // opens their calendar when they share with you. Anyone else's shift has nowhere to go.
  const openSnapshot = useCallback(
    (snapshot: ShiftSnapshot) => {
      if (snapshot.owner_user_id === viewer.id) {
        const [year, month] = snapshot.shift_date.split("-").map(Number);
        sharedMonth.goTo(year, month);
        void navigate({ to: "/schedule" });
        return;
      }
      const friend = bootstrap?.friends.find((f) => f.id === snapshot.owner_user_id);
      if (friend?.sharesWithMe) void navigate({ to: "/friends/$friendId", params: { friendId: friend.id }, search: { date: snapshot.shift_date } });
    },
    [bootstrap, navigate, viewer.id],
  );

  const submitReport = async (reason: ReportReason) => {
    const target = report;
    setReport(null);
    if (!target) return;
    try {
      await model.report(reason, target.messageId ?? undefined);
      toast.success(t("friends.chat.reportSubmitted"));
    } catch {
      toast.error(t("friends.chat.reportFailed"));
    }
  };

  const block = async () => {
    const ok = await confirm({
      title: t("friends.chat.blockConfirmTitle").replace("{name}", name),
      message: t("friends.chat.blockConfirmMessage"),
      confirmLabel: t("friends.chat.blockUser"),
      destructive: true,
    });
    if (!ok) return;
    try {
      await model.block();
      setReplyTo(null);
      setEditing(null);
    } catch {
      toast.error(t("friends.chat.blockUser"), { description: t("common.error.generic") });
    }
  };

  const readOnlyMessage = model.blockedHere ? t("friends.chat.blockedReadOnly") : t("web.chat.unavailable");
  const galleryItems = useMemo(() => model.gallery.map(({ messageKey, attachment }) => ({ messageKey, attachment })), [model.gallery]);

  // A thread that never loaded (no access, or no such thread) has nothing to show.
  if (model.status === "error" && !model.snapshot) {
    const denied = errorCode(model.error) === "thread_access_denied";
    return (
      <div className={cn(CHAT_INSET, "flex h-full flex-col")}>
        <ThreadHeader variant={variant} name="" avatar={null} />
        <EmptyState icon={MessageCircleOff} title={t("friends.chat.openFailed")} message={denied ? t("web.chat.unavailable") : undefined} className="my-auto" />
      </div>
    );
  }

  return (
    <MessageMenuProvider resolve={resolveTarget} viewerId={viewer.id} readOnly={model.readOnly} onAction={onAction} onReact={model.toggleReaction}>
      <div className={cn(CHAT_INSET, "flex h-full min-h-0 flex-col bg-background")}>
        <ThreadHeader
          variant={variant}
          name={name}
          avatar={avatar}
          counterpartId={counterpartId}
          loading={!model.snapshot}
          menu={
            model.snapshot && (
              <Menu>
                <MenuTrigger
                  aria-label={t("web.chat.moreActions")}
                  className={cn(
                    "relative grid size-10 animate-fade-in place-items-center rounded-full text-text-2 before:absolute before:-inset-0.5 before:content-[''] hover:bg-surface-2 data-[open]:bg-surface-2",
                    "press-control",
                  )}
                >
                  <MoreHorizontal className="size-5" aria-hidden />
                </MenuTrigger>
                <MenuContent align="end" className={cn(popupPanel, "min-w-56")}>
                  {counterpartId && (
                    <MenuItem
                      render={<Link to="/friends/$friendId" params={{ friendId: counterpartId }} search={{ profile: true }} />}
                      className="flex min-h-11 items-center rounded-lg px-3 text-body text-text outline-none data-highlighted:bg-text/6"
                    >
                      {t("profile.title")}
                    </MenuItem>
                  )}
                  <MenuItem onSelect={() => setReport({ messageId: null })} className="flex min-h-11 items-center rounded-lg px-3 text-body text-text outline-none data-highlighted:bg-text/6">
                    {t("friends.chat.reportUser")}
                  </MenuItem>
                  <MenuItem onSelect={() => setSafety(true)} className="flex min-h-11 items-center rounded-lg px-3 text-body text-text outline-none data-highlighted:bg-text/6">
                    {t("friends.chat.safetySupport")}
                  </MenuItem>
                  {!model.readOnly && (
                    <>
                      <MenuSeparator className="my-1 h-px bg-separator" />
                      <MenuItem onSelect={block} className="flex min-h-11 items-center rounded-lg px-3 text-body text-danger outline-none data-highlighted:bg-text/6">
                        {t("friends.chat.blockUser")}
                      </MenuItem>
                    </>
                  )}
                </MenuContent>
              </Menu>
            )
          }
        />

        {/* It opens as the thread loads, and closes when the friend stops sharing, so the messages glide instead of jumping. */}
        <Collapse open={preview !== null && counterpartId !== null} className="shrink-0">
          {preview && counterpartId && (
            <Link
              to="/friends/$friendId"
              params={{ friendId: counterpartId }}
              search={{ date: preview.shift.shiftDate }}
              data-testid="chat-shift-preview"
              className="pressable mx-(--chat-inset) mt-2 mb-1 block rounded-card focus-visible:outline-offset-2"
            >
              <CompactShiftPreview preview={preview} now={now} />
            </Link>
          )}
        </Collapse>

        <MessageList
          messages={model.messages}
          status={model.status}
          viewerId={viewer.id}
          viewerName={viewer.displayName}
          counterpartName={name}
          counterpartAvatar={avatar}
          typing={typingIn && !model.readOnly}
          readOnly={model.readOnly}
          hasMore={model.hasMore}
          loadingOlder={model.loadingOlder}
          highlightKey={highlight}
          statusOf={model.statusOf}
          resolve={model.findServerMessage}
          loadOlder={() => void model.loadOlder()}
          onRetry={model.retry}
          onOpenImage={openImage}
          onJump={(id) => void jumpTo(id)}
          onOpenSnapshot={openSnapshot}
          onReadThrough={model.markRead}
          readToken={readToken}
        />

        <Composer
          key={threadId}
          threadId={threadId}
          viewerId={viewer.id}
          viewerName={viewer.displayName}
          counterpartName={name}
          readOnly={model.readOnly}
          readOnlyMessage={readOnlyMessage}
          replyTo={replyTo}
          editing={editing}
          error={model.actionError}
          focusToken={focusToken}
          onCancelReply={() => setReplyTo(null)}
          onCancelEdit={() => {
            setEditing(null);
            setFocusToken((n) => n + 1);
          }}
          onSend={(input) => {
            model.send(input);
            typingOut.sent();
          }}
          onSaveEdit={model.edit}
          onDraftChange={typingOut.draftChanged}
          onFocus={() => setReadToken((n) => n + 1)}
          onClearError={model.clearActionError}
          onError={model.setActionError}
          prepareShift={counterpartSeesEarnings === null ? undefined : (shift) => ownSnapshot(shift, counterpartSeesEarnings)}
        />
      </div>

      <SendToChatSheet
        open={forwarding !== null}
        onOpenChange={(open) => !open && setForwarding(null)}
        stage={async (recipient, threadId) => stagedSnapshots.set(viewer.id, threadId, forwardedSnapshot(forwarding!, viewer.id, recipient.canSeeOwnerEarnings))}
      />

      <AnimatePresence>{gallery !== null && <Gallery key="gallery" items={galleryItems} start={gallery} onClose={() => setGallery(null)} />}</AnimatePresence>

      <Sheet
        open={report !== null}
        onOpenChange={(open) => !open && setReport(null)}
        title={report?.messageId ? t("friends.chat.reportMessage") : t("friends.chat.reportUser")}
        size="sm"
      >
        <ListSection className="mb-0">
          {(report?.messageId ? MESSAGE_REASONS : USER_REASONS).map(([reason, key]) => (
            <ListRow key={reason} title={t(key)} onClick={() => void submitReport(reason)} />
          ))}
        </ListSection>
      </Sheet>

      <Sheet open={safety} onOpenChange={setSafety} title={t("friends.chat.safetySupport")} size="sm">
        <ListSection className="mb-0">
          <ExternalRow href="https://tidex.no/support" label={t("friends.chat.supportOpenPage")} />
          <ExternalRow href="mailto:contact@tidex.no" label={t("friends.chat.supportEmail")} />
          <ExternalRow href={`https://tidex.no/${siteLanguage()}/privacy`} label={t("acceptTerms.viewPrivacy")} />
          <ExternalRow href={`https://tidex.no/${siteLanguage()}/terms`} label={t("acceptTerms.viewTerms")} />
        </ListSection>
      </Sheet>
    </MessageMenuProvider>
  );
}

function ExternalRow({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target={href.startsWith("mailto:") ? undefined : "_blank"}
      rel="noopener noreferrer"
      className="row-interactive flex min-h-12 w-full items-center px-4 py-2.5 text-body wrap-anywhere text-link"
    >
      {label}
    </a>
  );
}

function ThreadHeader({
  variant,
  name,
  avatar,
  counterpartId,
  loading,
  menu,
}: {
  variant: "page" | "pane";
  name: string;
  avatar: string | null;
  counterpartId?: string | null;
  loading?: boolean;
  menu?: React.ReactNode;
}) {
  // The thread's name heads the screen; beside the Friends list it sits under that page's h1.
  const Heading = variant === "page" ? "h1" : "h2";
  const person = (
    <>
      <Avatar src={avatar} name={chatInitials(name)} size={36} decorative />
      <Heading dir="auto" className="min-w-0 truncate text-headline text-text">{firstName(name)}</Heading>
    </>
  );
  const back = useBackToList();
  // The back and menu buttons are as wide as the composer's 40 px discs, with 44 px targets, so each pair shares a column.
  return (
    <header className="glass sticky top-0 z-10 flex min-h-14 shrink-0 items-center gap-1 border-b border-separator px-(--chat-inset) pt-[env(safe-area-inset-top)]">
      <Link
        to="/friends"
        onClick={back}
        aria-label={t("common.back")}
        className={cn(
          "relative grid size-10 shrink-0 place-items-center rounded-full text-link before:absolute before:-inset-0.5 before:content-[''] hover:bg-surface-2",
          "press-control",
          variant === "pane" && "md:hidden",
        )}
      >
        <ChevronLeft className="size-6 rtl:-scale-x-100" aria-hidden />
      </Link>
      {/* The person's place, held at their size while the thread loads, so they fade in without moving anything. */}
      {loading ? (
        <span className="flex min-h-11 items-center gap-2.5" role="status" aria-label={t("friends.chat.loading")}>
          <Skeleton className="size-9 rounded-full" />
          <Skeleton className="h-4 w-20 rounded-full" />
        </span>
      ) : counterpartId ? (
        <Link
          to="/friends/$friendId"
          params={{ friendId: counterpartId }}
          search={{ profile: true }}
          aria-label={`${firstName(name)}, ${t("friends.accessibility.viewProfile")}`}
          className="press-control flex min-h-11 min-w-0 animate-fade-in items-center gap-2.5 rounded-full pe-3 hover:bg-surface-2"
        >
          {person}
        </Link>
      ) : (
        name && <div className="flex min-w-0 animate-fade-in items-center gap-2.5">{person}</div>
      )}
      <div className="ms-auto flex items-center">{menu}</div>
    </header>
  );
}
