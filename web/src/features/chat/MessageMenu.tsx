import { createMenuController, Menu, MenuContent, MenuContextTrigger, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import type { LucideIcon } from "lucide-react";
import { Copy, Flag, Forward, MoreHorizontal, Pencil, Reply, SmilePlus, Trash2 } from "lucide-react";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";
import { type MessageKey, t } from "@/i18n";
import { cn } from "@/ui/cn";
import { Sheet } from "@/ui/Sheet";
import { useMediaQuery } from "@/ui/useMediaQuery";
import { menuTime } from "./format";
import { barEmoji, MORE_EMOJI, normalizeEmoji, recordReaction, useReactionPalette } from "./reactions";
import type { ChatMessage } from "./useChatThread";
import type { Reaction } from "./useThreadMessages";
import { popupPanel } from "@/ui/popup";

export type MenuTarget = { key: string; attachmentId: string | null };
export type MessageAction = "reply" | "copy" | "edit" | "forward" | "delete" | "report";

const ACTIONS: Record<MessageAction, { label: MessageKey; icon: LucideIcon; destructive?: boolean }> = {
  reply: { label: "friends.chat.action.reply", icon: Reply },
  copy: { label: "common.copy", icon: Copy },
  edit: { label: "friends.chat.action.edit", icon: Pencil },
  forward: { label: "friends.chat.action.forward", icon: Forward },
  delete: { label: "friends.chat.action.delete", icon: Trash2, destructive: true },
  report: { label: "friends.chat.reportMessage", icon: Flag },
};

const hasText = (m: ChatMessage) => (m.body ?? "").trim().length > 0;

/** FriendsThreadMessageMenuAction.menuItems: what the menu offers for a message, in order. */
export function menuActions(m: ChatMessage, viewerId: string, readOnly: boolean): MessageAction[] {
  const sent = m.message_type === "user" && m.sendState === "sent";
  const items: MessageAction[] = [];
  if (sent && !readOnly) items.push("reply");
  if (hasText(m)) items.push("copy");
  if (m.sender_user_id === viewerId) {
    if (hasText(m) && sent && !readOnly) items.push("edit");
    if (m.snapshot) items.push("forward");
    items.push("delete");
  } else {
    if (m.snapshot) items.push("forward");
    items.push("report");
  }
  return items;
}

/** The reactions a menu shows: the image's own, else the message's (FriendsThreadView.menuReactions). */
export function targetReactions(m: ChatMessage, attachmentId: string | null): Reaction[] {
  if (attachmentId) return m.attachments.find((a) => a.id === attachmentId)?.reactions ?? m.reactions;
  return m.reactions;
}

type MenuHost = {
  coarse: boolean;
  controller: ReturnType<typeof createMenuController<MenuTarget>>;
  openSheet: (target: MenuTarget) => void;
};
const MenuHostContext = createContext<MenuHost | null>(null);
const useMenuHost = () => useContext(MenuHostContext)!;

const LONG_PRESS_MS = 350;

/**
 * The area a message's menu opens from: right-click (and Shift+F10) with a mouse, a long press
 * on a touch screen, where the menu comes up as a sheet.
 */
export function MenuArea({ target, disabled, className, children }: { target: MenuTarget; disabled?: boolean; className?: string; children: ReactNode }) {
  const { coarse, controller, openSheet } = useMenuHost();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  useEffect(() => () => clearTimeout(timer.current), []);

  if (!coarse) {
    return (
      <MenuContextTrigger controller={controller} payload={target} disabled={disabled} className={className}>
        {children}
      </MenuContextTrigger>
    );
  }
  const cancel = () => {
    clearTimeout(timer.current);
    start.current = null;
  };
  return (
    <div
      className={cn("select-none [-webkit-touch-callout:none]", className)}
      onContextMenu={(event) => {
        if (disabled) return;
        event.preventDefault();
        cancel();
        if (!fired.current) openSheet(target);
        fired.current = false;
      }}
      onPointerDown={(event) => {
        if (disabled || !event.isPrimary || event.pointerType === "mouse") return;
        cancel();
        fired.current = false;
        start.current = { x: event.clientX, y: event.clientY };
        timer.current = setTimeout(() => {
          fired.current = true;
          openSheet(target);
        }, LONG_PRESS_MS);
      }}
      onPointerMove={(event) => {
        if (start.current && Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > 10) cancel();
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onClickCapture={(event) => {
        // The tap that ends a long press doesn't also open an image.
        if (fired.current) {
          event.preventDefault();
          event.stopPropagation();
          fired.current = false;
        }
      }}
    >
      {children}
    </div>
  );
}

/** The visible "more" button next to a message, for mouse and keyboard users. */
export function MoreButton({ target, className }: { target: MenuTarget; className?: string }) {
  const { coarse, controller } = useMenuHost();
  if (coarse) return null;
  return (
    <MenuTrigger
      controller={controller}
      payload={target}
      aria-label={t("web.chat.moreActions")}
      className={cn(
        "press-control grid size-8 shrink-0 place-items-center rounded-full text-text-3 hover:bg-surface-2 hover:text-text-2 focus-visible:opacity-100 data-[open]:bg-surface-2 data-[open]:opacity-100",
        className,
      )}
    >
      <MoreHorizontal className="size-5" aria-hidden />
    </MenuTrigger>
  );
}

function ReactionBar({
  reactions,
  onPick,
  onMore,
  inMenu,
}: {
  reactions: readonly Reaction[];
  onPick: (emoji: string) => void;
  onMore: () => void;
  inMenu: boolean;
}) {
  const palette = useReactionPalette();
  const items = barEmoji(palette, reactions);
  // Grows under a hovering pointer and sinks under a press, like the iOS reaction bar.
  const button =
    "grid size-11 shrink-0 place-items-center rounded-full text-title3 leading-none transition-[scale] duration-200 ease-spring hover:scale-110 active:scale-90 active:duration-100 active:ease-out motion-reduce:hover:scale-100 motion-reduce:active:scale-100";
  const content = (
    <>
      {items.map(({ emoji, mine }) => {
        const label = mine ? t("friends.accessibility.removeReaction", emoji) : t("friends.accessibility.reactWith", emoji);
        const inner = <span className={cn("grid size-9 place-items-center rounded-full transition-colors", mine && "bg-brand")}>{emoji}</span>;
        return inMenu ? (
          <MenuItem key={emoji} value={`react:${emoji}`} label={label} aria-label={label} aria-pressed={mine} className={cn(button, "outline-none data-highlighted:bg-text/6")}>
            {inner}
          </MenuItem>
        ) : (
          <button key={emoji} type="button" aria-label={label} aria-pressed={mine} className={button} onClick={() => onPick(emoji)}>
            {inner}
          </button>
        );
      })}
      {inMenu ? (
        <MenuItem value="more-emoji" aria-label={t("friends.chat.menu.moreEmoji")} className={cn(button, "text-text-3 outline-none data-highlighted:bg-text/6")}>
          <SmilePlus className="size-6" aria-hidden />
        </MenuItem>
      ) : (
        <button type="button" aria-label={t("friends.chat.menu.moreEmoji")} className={cn(button, "text-text-3")} onClick={onMore}>
          <SmilePlus className="size-6" aria-hidden />
        </button>
      )}
    </>
  );
  return <div className="flex items-center gap-0.5 overflow-x-auto rounded-full bg-surface px-1.5 py-1">{content}</div>;
}

/** The emoji picker behind "More emoji": a set to tap, and a field that takes any emoji. */
export function EmojiPicker({ open, onOpenChange, onPick }: { open: boolean; onOpenChange: (open: boolean) => void; onPick: (emoji: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t("friends.chat.menu.moreEmoji")} size="sm">
      <input
        value={value}
        autoFocus
        aria-label={t("friends.chat.menu.moreEmoji")}
        onChange={(event) => {
          const chars = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(event.target.value)];
          const emoji = normalizeEmoji(chars.at(-1)?.segment ?? "");
          setValue("");
          if (emoji) onPick(emoji);
        }}
        placeholder="😀"
        className="mb-3 min-h-12 w-full rounded-lg border border-border bg-surface-2 px-4 text-body text-text transition-[border-color,box-shadow] outline-hidden focus:border-focus focus:shadow-[inset_0_0_0_1px_var(--tx-focus)]"
      />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1">
        {MORE_EMOJI.map((emoji) => (
          <button
            key={emoji}
            type="button"
            aria-label={t("friends.accessibility.reactWith", emoji)}
            onClick={() => onPick(emoji)}
            className="press-control grid size-11 place-items-center rounded-lg text-title3 hover:bg-surface-2 active:bg-surface-2"
          >
            {emoji}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

type MenuProviderProps = {
  children: ReactNode;
  resolve: (target: MenuTarget) => ChatMessage | null;
  viewerId: string;
  readOnly: boolean;
  onAction: (action: MessageAction, message: ChatMessage, target: MenuTarget) => void;
  onReact: (message: ChatMessage, emoji: string, attachmentId: string | null) => void;
};

/**
 * Hosts the thread's one message menu. With a mouse it is a context menu at the pointer or
 * the "more" button; on touch screens a long press shows it as a sheet. Both carry the
 * reaction bar above the actions, like the iOS long-press menu.
 */
export function MessageMenuProvider({ children, resolve, viewerId, readOnly, onAction, onReact }: MenuProviderProps) {
  const coarse = useMediaQuery("(pointer: coarse)");
  const controller = useMemo(() => createMenuController<MenuTarget>(), []);
  const [sheetTarget, setSheetTarget] = useState<MenuTarget | null>(null);
  const [emojiTarget, setEmojiTarget] = useState<MenuTarget | null>(null);
  const host = useMemo(() => ({ coarse, controller, openSheet: setSheetTarget }), [coarse, controller]);

  const react = (target: MenuTarget, emoji: string) => {
    const message = resolve(target);
    if (!message) return;
    recordReaction(emoji);
    onReact(message, emoji, target.attachmentId);
  };

  const sheetMessage = sheetTarget ? resolve(sheetTarget) : null;
  const canReact = (m: ChatMessage) => !readOnly && m.message_type === "user" && m.sendState === "sent";

  return (
    <MenuHostContext.Provider value={host}>
      {children}
      <Menu
        controller={controller}
        onAction={(value) => {
          const target = controller.getPayload();
          if (!target) return;
          const message = resolve(target);
          if (!message) return;
          if (value.startsWith("react:")) react(target, value.slice(6));
          else if (value === "more-emoji") setEmojiTarget(target);
          else onAction(value as MessageAction, message, target);
        }}
      >
        <MenuContent
          side="bottom"
          align="start"
          className={cn(popupPanel, "min-w-56")}
        >
          {(state) => {
            const target = state.payload as MenuTarget | undefined;
            const message = target ? resolve(target) : null;
            if (!target || !message) return null;
            return (
              <>
                {canReact(message) && (
                  <div className="mb-1.5">
                    <ReactionBar reactions={targetReactions(message, target.attachmentId)} onPick={() => {}} onMore={() => {}} inMenu />
                  </div>
                )}
                <p className="px-3 pt-1 pb-1.5 text-caption text-text-3">{menuTime(new Date(message.created_at))}</p>
                <MenuSeparator className="my-1 h-px bg-separator" />
                {menuActions(message, viewerId, readOnly).map((action) => {
                  const { label, icon: Icon, destructive } = ACTIONS[action];
                  return (
                    <MenuItem
                      key={action}
                      value={action}
                      className={cn(
                        "flex min-h-11 cursor-default items-center gap-3 rounded-lg px-3 text-body outline-none data-highlighted:bg-text/6",
                        destructive ? "text-danger" : "text-text",
                      )}
                    >
                      <span className="flex-1">{t(label)}</span>
                      <Icon className="size-[18px]" aria-hidden />
                    </MenuItem>
                  );
                })}
              </>
            );
          }}
        </MenuContent>
      </Menu>

      <Sheet open={sheetTarget !== null && sheetMessage !== null} onOpenChange={(open) => !open && setSheetTarget(null)} title={sheetMessage ? menuTime(new Date(sheetMessage.created_at)) : ""} size="sm">
        {sheetTarget && sheetMessage && (
          <div className="flex flex-col gap-3">
            {canReact(sheetMessage) && (
              <ReactionBar
                reactions={targetReactions(sheetMessage, sheetTarget.attachmentId)}
                inMenu={false}
                onPick={(emoji) => {
                  setSheetTarget(null);
                  react(sheetTarget, emoji);
                }}
                onMore={() => {
                  setSheetTarget(null);
                  setEmojiTarget(sheetTarget);
                }}
              />
            )}
            <div className="grouped-separators overflow-hidden rounded-lg bg-surface">
              {menuActions(sheetMessage, viewerId, readOnly).map((action) => {
                const { label, icon: Icon, destructive } = ACTIONS[action];
                return (
                  <button
                    key={action}
                    type="button"
                    onClick={() => {
                      setSheetTarget(null);
                      onAction(action, sheetMessage, sheetTarget);
                    }}
                    className={cn("row-interactive flex min-h-12 w-full items-center gap-3 px-4 py-2 text-start text-body wrap-anywhere", destructive ? "text-danger" : "text-text")}
                  >
                    <span className="flex-1">{t(label)}</span>
                    <Icon className="size-5" aria-hidden />
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </Sheet>

      <EmojiPicker
        open={emojiTarget !== null}
        onOpenChange={(open) => !open && setEmojiTarget(null)}
        onPick={(emoji) => {
          const target = emojiTarget;
          setEmojiTarget(null);
          if (target) react(target, emoji);
        }}
      />
    </MenuHostContext.Provider>
  );
}

/** Opens the menu for a target from code, e.g. a tap on a reaction chip. */
export function useOpenMenu() {
  const { coarse, controller, openSheet } = useMenuHost();
  return (target: MenuTarget, anchor: HTMLElement) => {
    if (coarse) openSheet(target);
    else void controller.open({ payload: target, anchor });
  };
}
