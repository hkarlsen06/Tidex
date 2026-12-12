import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { Check, CircleAlert, CircleCheck } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { memo } from "react";
import { t } from "@/i18n";
import { Avatar } from "@/ui/Avatar";
import { cn } from "@/ui/cn";
import { Collapse } from "@/ui/Collapse";
import { fade, spring } from "@/ui/motion";
import { Spinner } from "@/ui/Spinner";
import { AttachmentImage } from "./AttachmentImage";
import { chatInitials, firstName, menuTime, type PreviewKind, previewText } from "./format";
import { type GroupPosition, groupPosition, joinsNext, joinsPrevious } from "./grouping";
import { Linkified } from "./Linkified";
import type { ShiftSnapshot } from "./snapshot";
import { SnapshotCard } from "./SnapshotCard";
import { MenuArea, type MenuTarget, MoreButton, useOpenMenu } from "./MessageMenu";
import { TypingDots } from "./TypingDots";
import type { ChatAttachment, ChatMessage } from "./useChatThread";
import type { Message, Reaction } from "./useThreadMessages";

export type RowStatus = "sending" | "failed" | "read" | "delivered" | null;

const IMAGE_MAX = 220;
const IMAGE_MIN = 120;

/** friendsChatImageFrameSize: 220 on the long side, the short side kept between 120 and 220. */
export function imageFrame(width: number | null, height: number | null): { width: number; height: number } {
  if (!width || !height || width <= 0 || height <= 0) return { width: 180, height: 180 };
  const ratio = width / height;
  if (ratio >= 1) return { width: IMAGE_MAX, height: Math.min(IMAGE_MAX, Math.max(IMAGE_MIN, IMAGE_MAX / ratio)) };
  return { width: Math.min(IMAGE_MAX, Math.max(IMAGE_MIN, IMAGE_MAX * ratio)), height: IMAGE_MAX };
}

/** Bubble corners: 18 px, with the corner toward a grouped neighbour at 4 px on the sender's side. */
function corners(position: GroupPosition, mine: boolean) {
  const prev = joinsPrevious(position);
  const next = joinsNext(position);
  return cn(
    "rounded-bubble",
    prev && (mine ? "rounded-se-xxs" : "rounded-ss-xxs"),
    next && (mine ? "rounded-ee-xxs" : "rounded-es-xxs"),
  );
}

/** A reaction pops in where it lands and shrinks away when it is taken back. */
const pop = {
  initial: { opacity: 0, scale: 0.4 },
  animate: { opacity: 1, scale: 1, transition: { default: spring.emphasis, opacity: fade.in } },
  exit: { opacity: 0, scale: 0.4, transition: fade.out },
} as const;

function ReactionStrip({ reactions, mine, onOpen }: { reactions: Reaction[]; mine: boolean; onOpen?: (anchor: HTMLElement) => void }) {
  const summary = reactions.map((r) => (r.count > 1 ? `${r.emoji} ${r.count}` : r.emoji)).join(", ");
  return (
    <AnimatePresence initial={false}>
      {reactions.length > 0 && (
        <motion.button
          key="reactions"
          {...pop}
          type="button"
          disabled={!onOpen}
          onClick={(event) => onOpen?.(event.currentTarget)}
          aria-label={t("friends.accessibility.reactions", summary)}
          className={cn(
            "absolute -top-3 z-[2] flex items-center gap-1.5 rounded-full px-0.5 whitespace-nowrap",
            mine ? "end-[calc(100%-12px)]" : "-end-3",
          )}
        >
          <AnimatePresence initial={false} mode="popLayout">
            {reactions.map((r) => (
              <motion.span key={r.emoji} {...pop} layout="position" className="flex items-center gap-1 px-0.5" data-testid="reaction">
                <span className="text-[22px] leading-none drop-shadow-sm">{r.emoji}</span>
                {r.count > 1 && <span className="text-caption text-text-2 tabular">{r.count}</span>}
              </motion.span>
            ))}
          </AnimatePresence>
        </motion.button>
      )}
    </AnimatePresence>
  );
}

function QuotedPreview({
  replyToId,
  resolve,
  mine,
  position,
  viewerId,
  viewerName,
  counterpartName,
  onJump,
}: {
  replyToId: string;
  resolve: (id: string) => Message | null;
  mine: boolean;
  position: GroupPosition;
  viewerId: string;
  viewerName: string;
  counterpartName: string;
  onJump: (id: string) => void;
}) {
  const local = resolve(replyToId);
  const fetched = useQuery(api.messages.get, local ? "skip" : { message_id: replyToId });
  const quoted = local ?? fetched ?? null;
  if (!quoted || quoted.deleted_at !== null) return null;
  const images = [...quoted.attachments].sort((a, b) => a.attachment_index - b.attachment_index);
  const kind: PreviewKind = (quoted.body ?? "").trim() ? "text" : images.length ? "image" : "unknown";
  const sender = quoted.sender_user_id === viewerId ? firstName(viewerName) : firstName(counterpartName);
  return (
    <div
      className={cn(
        "relative flex min-w-0 max-w-[min(296px,100%)] items-stretch gap-2 border border-separator px-3 py-2 text-start text-text-2",
        corners(position, mine),
        mine ? "bg-surface" : "bg-surface-2",
      )}
    >
      <button
        type="button"
        onClick={() => onJump(quoted.id)}
        aria-label={`${t("friends.chat.replyTo")} ${sender}`}
        className="absolute inset-0 z-[1] rounded-[inherit] transition-colors hover:bg-text/5 focus-visible:-outline-offset-2 active:bg-text/10"
      />
      <span className="w-[3px] shrink-0 rounded-sm bg-link" aria-hidden />
      <span className="min-w-0">
        <span className="user-label block truncate text-caption font-semibold text-link">{sender}</span>
        {images.length > 0 && (
          <span className="mt-1 flex gap-1.5">
            {images.slice(0, 3).map((a, i) => (
              <span key={a.id} className="relative">
                <AttachmentImage attachmentId={a.id} className={cn("rounded-md", images.length === 1 ? "size-14" : "size-[34px]")} />
                {i === 2 && images.length > 3 && (
                  <span className="absolute inset-0 grid place-items-center rounded-md bg-black/65 text-caption font-semibold text-white tabular">
                    +{images.length - 3}
                  </span>
                )}
              </span>
            ))}
          </span>
        )}
        {kind !== "image" && (
          <span className="user-label mt-0.5 line-clamp-2 text-footnote wrap-anywhere">{previewText(quoted.body, kind)}</span>
        )}
      </span>
    </div>
  );
}

/** Status and "Edited" under the last block. It opens and closes, so the rows below glide as "Sent" moves to the newest message. */
function StatusLine({ status, edited, mine, joins, onRetry }: { status: RowStatus; edited: boolean; mine: boolean; joins: boolean; onRetry: () => void }) {
  const editedLabel = edited ? <span>{t("friends.chat.edited")}</span> : null;
  return (
    <Collapse open={status !== null || edited} gap={3}>
      {/* The space under the line belongs to it, so it closes with the line. */}
      <div className={cn("flex flex-wrap items-center gap-1 px-1 text-caption2 text-text-3", mine ? "justify-end" : "justify-start", joins ? "pb-1" : "pb-0.5")}>
        {!mine && editedLabel}
        {status === "sending" && (
          <span className="flex animate-fade-in items-center gap-[3px]">
            <Spinner className="size-3" />
            {t("friends.chat.status.sending")}
            {!navigator.onLine && <span> · {t("friends.chat.waitingForNetwork")}</span>}
          </span>
        )}
        {status === "delivered" && (
          <span className="flex animate-fade-in items-center gap-[3px]">
            <Check className="size-3" strokeWidth={2.5} aria-hidden />
            {t("friends.chat.status.delivered")}
          </span>
        )}
        {status === "read" && (
          <span className="flex animate-fade-in items-center gap-[3px]">
            <CircleCheck className="size-3 fill-link text-surface" aria-hidden />
            {t("friends.chat.status.read")}
          </span>
        )}
        {status === "failed" && (
          <span className="flex animate-fade-in items-center gap-1 text-danger">
            <CircleAlert className="size-3" aria-hidden />
            {t("friends.chat.status.failed")}
            <button type="button" onClick={onRetry} className="press-control min-h-9 rounded-full px-2 font-semibold text-link underline-offset-2 hover:underline">
              {t("common.retry")}
            </button>
          </span>
        )}
        {mine && editedLabel}
      </div>
    </Collapse>
  );
}

export type MessageRowProps = {
  message: ChatMessage;
  position: GroupPosition;
  mine: boolean;
  status: RowStatus;
  viewerId: string;
  viewerName: string;
  counterpartName: string;
  counterpartAvatar: string | null;
  highlighted: boolean;
  readOnly: boolean;
  resolve: (id: string) => Message | null;
  onRetry: (clientId: string) => void;
  onOpenImage: (attachment: ChatAttachment, messageKey: string) => void;
  onJump: (messageId: string) => void;
  onOpenSnapshot: (snapshot: ShiftSnapshot) => void;
};

/**
 * One message, laid out like FriendsChatMessageRowContent: reply box, images stacked one per
 * block, then the text bubble, each a step in the bubble group; reactions hang off the top
 * corner; status and "Edited" sit under the last block.
 */
export const MessageRow = memo(function MessageRow({
  message,
  position,
  mine,
  status,
  viewerId,
  viewerName,
  counterpartName,
  counterpartAvatar,
  highlighted,
  readOnly,
  resolve,
  onRetry,
  onOpenImage,
  onJump,
  onOpenSnapshot,
}: MessageRowProps) {
  const openMenu = useOpenMenu();
  const text = (message.body ?? "").trim();
  const images = message.attachments;
  const snapshot = message.snapshot;
  const fallback = !text && images.length === 0 && !snapshot ? previewText(null, message.isShiftSnapshot ? "shift_snapshot" : "unknown") : null;
  const hasBubble = Boolean(text || fallback);
  const hasReply = message.reply_to_message_id !== null;
  const canReact = !readOnly && message.message_type === "user" && message.sendState === "sent";
  const usesPayloadGroups = hasReply || images.length > 0 || snapshot !== null;
  const count = (hasReply ? 1 : 0) + images.length + (snapshot ? 1 : 0) + (hasBubble ? 1 : 0);
  const payloadPosition = (i: number): GroupPosition =>
    usesPayloadGroups ? groupPosition(joinsPrevious(position) || i > 0, i < count - 1 || joinsNext(position)) : position;
  const showsAvatar = !mine && !joinsPrevious(position);
  const messageTarget: MenuTarget = { key: message.key, attachmentId: null };
  const time = menuTime(new Date(message.created_at));

  // Image-only messages put reactions on each image: its own, else the message's on the last image.
  const imageReactions = (a: ChatAttachment, index: number): { reactions: Reaction[]; target: string | null } => {
    if (hasBubble || snapshot) return { reactions: [], target: null };
    if (a.reactions.length) return { reactions: a.reactions, target: a.id };
    if (index === images.length - 1) return { reactions: message.reactions, target: null };
    return { reactions: [], target: null };
  };

  return (
    <div
      data-message-key={message.key}
      data-message-id={message.id ?? undefined}
      className={cn(
        "group/row flex w-full gap-2 px-(--chat-inset) transition-colors",
        mine ? "flex-row-reverse" : "flex-row",
        joinsPrevious(position) ? "pt-0.5" : "pt-1",
        joinsNext(position) ? "pb-0.5" : "pb-1",
        // The tint comes up at once and fades out slowly, so the eye finds the row and then lets go.
        highlighted ? "bg-brand/12 duration-150" : "duration-700",
      )}
    >
      {!mine && (
        <div className="w-7 shrink-0 pt-0.5">
          {showsAvatar && (
            <Avatar src={counterpartAvatar} name={chatInitials(counterpartName)} size={28} decorative className="text-[11px]" />
          )}
        </div>
      )}
      <div className={cn("flex min-w-0 max-w-[min(360px,calc(100%-3rem))] flex-col gap-[3px]", mine ? "items-end" : "items-start")}>
        <div className={cn("flex min-w-0 max-w-full items-center gap-1", mine ? "flex-row-reverse" : "flex-row")}>
          <MenuArea target={messageTarget} className={cn("flex min-w-0 flex-col gap-1", mine ? "items-end" : "items-start")}>
            {hasReply && (
              <QuotedPreview
                replyToId={message.reply_to_message_id!}
                resolve={resolve}
                mine={mine}
                position={payloadPosition(0)}
                viewerId={viewerId}
                viewerName={viewerName}
                counterpartName={counterpartName}
                onJump={onJump}
              />
            )}
            {images.map((a, i) => {
              const frame = imageFrame(a.width, a.height);
              const index = (hasReply ? 1 : 0) + i;
              const { reactions, target } = imageReactions(a, i);
              const imageTarget: MenuTarget = { key: message.key, attachmentId: a.id };
              return (
                <div key={a.id ?? `local-${i}`} className="relative max-w-full" style={{ width: frame.width, aspectRatio: `${frame.width} / ${frame.height}` }}>
                  <MenuArea target={imageTarget} className="size-full">
                    <AttachmentImage
                      attachmentId={a.id}
                      src={a.localSrc}
                      open={{
                        onClick: () => onOpenImage(a, message.key),
                        label: mine ? t("friends.accessibility.yourPhoto") : t("friends.accessibility.photoFrom", counterpartName),
                      }}
                      className={cn("size-full border border-separator", corners(payloadPosition(index), mine))}
                    />
                  </MenuArea>
                  <ReactionStrip
                    reactions={reactions}
                    mine={mine}
                    onOpen={canReact ? (anchor) => openMenu({ key: message.key, attachmentId: target }, anchor) : undefined}
                  />
                </div>
              );
            })}
            {snapshot && (
              <div className="relative max-w-full">
                <SnapshotCard
                  snapshot={snapshot}
                  mine={mine}
                  showsOwner={snapshot.owner_user_id !== message.sender_user_id}
                  onOpen={() => onOpenSnapshot(snapshot)}
                />
                {!hasBubble && (
                  <ReactionStrip
                    reactions={message.reactions}
                    mine={mine}
                    onOpen={canReact ? (anchor) => openMenu(messageTarget, anchor) : undefined}
                  />
                )}
              </div>
            )}
            {hasBubble && (
              <div
                title={time}
                className={cn(
                  "relative min-w-0 max-w-full px-4 py-3 text-body whitespace-pre-wrap wrap-anywhere transition-[border-radius] duration-200",
                  corners(payloadPosition(count - 1), mine),
                  mine ? "bg-brand text-on-brand" : "bg-surface text-text",
                  fallback && "italic opacity-80",
                )}
              >
                <span className="block [unicode-bidi:plaintext]">
                  {text ? <Linkified text={text} linkClassName={cn("underline", mine ? "text-on-brand" : "text-link")} /> : fallback}
                </span>
                <ReactionStrip
                  reactions={message.reactions}
                  mine={mine}
                  onOpen={canReact ? (anchor) => openMenu(messageTarget, anchor) : undefined}
                />
              </div>
            )}
          </MenuArea>
          <MoreButton
            target={messageTarget}
            className="opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100"
          />
        </div>
        <StatusLine
          status={status}
          edited={message.edited_at !== null}
          mine={mine}
          joins={joinsNext(position)}
          onRetry={() => message.client_id && onRetry(message.client_id)}
        />
      </div>
    </div>
  );
});

/** The other person typing: three dots in an incoming bubble (FriendsChatTypingRow). */
export function TypingRow({ joins, name, avatar }: { joins: boolean; name: string; avatar: string | null }) {
  return (
    <div className="flex w-full gap-2 px-(--chat-inset) pt-1 pb-2" role="status" aria-label={t("friends.accessibility.typing", firstName(name))}>
      <div className="w-7 shrink-0 pt-0.5">{!joins && <Avatar src={avatar} name={chatInitials(name)} size={28} decorative />}</div>
      <div className={cn("flex items-center bg-surface px-4 py-3.5", corners(joins ? "trailing" : "standalone", false))} data-testid="typing-indicator">
        <TypingDots className="gap-[5px]" dotClassName="size-[7px]" />
      </div>
    </div>
  );
}
