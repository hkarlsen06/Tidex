import { useSyncExternalStore } from "react";
import type { Reaction } from "./useThreadMessages";

// FriendsChatReactionPaletteStore: recent picks first, then the defaults, five shown.
// Recents are per device, like the iOS UserDefaults key of the same name.

const KEY = "friends.chat.reaction.recents";
const DEFAULTS = ["❤️", "👍", "😂", "🔥", "😮", "😢"];
const MAX_VISIBLE = 5;
const MAX_RECENTS = 12;

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The first character of `raw` when it is an emoji, else null. */
export function normalizeEmoji(raw: string): string | null {
  const first = segmenter.segment(raw.trim())[Symbol.iterator]().next().value?.segment;
  if (!first) return null;
  return /\p{Extended_Pictographic}|\p{Emoji_Presentation}|\p{Regional_Indicator}/u.test(first) ? first : null;
}

function load(): string[] {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(stored) ? stored.flatMap((e) => (typeof e === "string" ? (normalizeEmoji(e) ?? []) : [])) : [];
  } catch {
    return [];
  }
}

let recents = typeof localStorage === "undefined" ? [] : load();
let palette = build();
const listeners = new Set<() => void>();

function build() {
  const recent = recents.slice(0, MAX_VISIBLE);
  return [...recent, ...DEFAULTS.filter((e) => !recent.includes(e))].slice(0, MAX_VISIBLE);
}

export function recordReaction(emoji: string) {
  const e = normalizeEmoji(emoji);
  if (!e) return;
  recents = [e, ...recents.filter((r) => r !== e)].slice(0, MAX_RECENTS);
  try {
    localStorage.setItem(KEY, JSON.stringify(recents));
  } catch {}
  palette = build();
  listeners.forEach((l) => l());
}

export function useReactionPalette(): string[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => palette,
  );
}

/** The bar's emoji: the viewer's own reactions not in the palette first, then the palette. */
export function barEmoji(palette: string[], reactions: readonly Reaction[]): { emoji: string; mine: boolean }[] {
  const mine = new Set(reactions.filter((r) => r.viewer_has_reacted).map((r) => r.emoji));
  const extra = [...mine].filter((e) => !palette.includes(e)).sort();
  return [...extra, ...palette].map((emoji) => ({ emoji, mine: mine.has(emoji) }));
}

/** FriendMessage.toggledReactions: the local guess shown until the server answers. */
export function toggled(reactions: readonly Reaction[], emoji: string): Reaction[] {
  const existing = reactions.find((r) => r.emoji === emoji);
  if (!existing) return [...reactions, { emoji, count: 1, viewer_has_reacted: true }];
  return reactions.flatMap((r) => {
    if (r.emoji !== emoji) return [r];
    if (r.viewer_has_reacted) return r.count - 1 <= 0 ? [] : [{ ...r, count: r.count - 1, viewer_has_reacted: false }];
    return [{ ...r, count: r.count + 1, viewer_has_reacted: true }];
  });
}

/** A short emoji set for the More emoji picker; the input there takes any emoji. */
export const MORE_EMOJI = [
  "😀", "😁", "😅", "🤣", "😊", "😍", "🥰", "😘", "😎", "🤩", "🥳", "😴",
  "🤔", "🙄", "😬", "😭", "😡", "🤯", "😱", "🥺", "🤗", "🙏", "👏", "🙌",
  "👌", "✌️", "🤞", "💪", "👀", "💯", "✨", "🎉", "☕️", "🍕", "🍻", "⏰",
  "💤", "💸", "🚀", "✅", "❌", "💔", "💙", "💚", "💛", "🧡", "💜", "🤍",
];
