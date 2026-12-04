import type { PricedShift } from "@payroll";
import { ArrowUp, Calendar, Camera, Hand, Images, Pencil, Plus, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { cn } from "@/ui/cn";
import { Spinner } from "@/ui/Spinner";
import { useMediaQuery } from "@/ui/useMediaQuery";
import { firstName, type PreviewKind, previewText } from "./format";
import { encodeImage, MAX_IMAGES_PER_MESSAGE } from "./images";
import type { PendingImage } from "./outbox";
import { bodyLength, containsBlockedText, MAX_BODY } from "./safety";
import type { ShiftSnapshot } from "./snapshot";
import { SnapshotCard } from "./SnapshotCard";
import { ShiftPickerSheet } from "./ShiftPickerSheet";
import { clearSent, stagedImages, stagedSnapshots, useStagedImages, useStagedSnapshot } from "./staged";
import type { ChatMessage } from "./useChatThread";

// FriendsComposerDraftStore: the unsent text per viewer and thread, kept for seven days.
const DRAFTS_KEY = "friends.chat.composerDrafts";
const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
type Drafts = Record<string, { text: string; savedAt: number }>;

function readDrafts(): Drafts {
  try {
    const all = JSON.parse(localStorage.getItem(DRAFTS_KEY) ?? "{}") as Drafts;
    const now = Date.now();
    return Object.fromEntries(Object.entries(all).filter(([, d]) => now - d.savedAt < DRAFT_TTL_MS));
  } catch {
    return {};
  }
}
function writeDraft(key: string, text: string) {
  const drafts = readDrafts();
  if (text.trim()) drafts[key] = { text, savedAt: Date.now() };
  else delete drafts[key];
  try {
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
  } catch {}
}

const tile = "flex min-h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg bg-surface px-2 py-2 text-center text-footnote font-medium text-text disabled:opacity-40";

function Banner({ icon, children, closeLabel, onClose }: { icon: ReactNode; children: ReactNode; closeLabel: string; onClose: () => void }) {
  return (
    <div className="mb-2 flex items-center gap-2 rounded-lg bg-surface px-3 py-2">
      {icon}
      <div className="min-w-0 flex-1">{children}</div>
      <button type="button" onClick={onClose} aria-label={closeLabel} className="-me-1.5 grid size-8 shrink-0 place-items-center rounded-full text-text-3 hover:bg-surface-2">
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}

export type ComposerProps = {
  threadId: string;
  viewerId: string;
  viewerName: string;
  counterpartName: string;
  readOnly: boolean;
  readOnlyMessage: string;
  replyTo: ChatMessage | null;
  editing: ChatMessage | null;
  error: string | null;
  onCancelReply: () => void;
  onCancelEdit: () => void;
  onSend: (input: { body: string; images: PendingImage[]; replyTo: string | null; snapshot?: ShiftSnapshot }) => void;
  onSaveEdit: (message: ChatMessage, body: string) => Promise<boolean>;
  onDraftChange: (draft: string) => void;
  onFocus: () => void;
  onClearError: () => void;
  onError: (message: string | null) => void;
  /** Bumped to move focus into the field, e.g. after choosing Reply or Edit. */
  focusToken: number;
  /** The viewer's shift as this chat's counterpart may see it; without it the drawer has no shift calendar. */
  prepareShift?: (shift: PricedShift) => Promise<ShiftSnapshot>;
};

/** FriendsThreadComposerView: banners, staged images, the field, and the attachment drawer. */
export function Composer(props: ComposerProps) {
  const { threadId, viewerId, readOnly, replyTo, editing, error, prepareShift } = props;
  const draftKey = `${viewerId}:${threadId}`;
  const [draft, setDraft] = useState(() => readDrafts()[draftKey]?.text ?? "");
  const [processing, setProcessing] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [pickingShift, setPickingShift] = useState(false);
  const [saving, setSaving] = useState(false);
  const suspended = useRef<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const coarse = useMediaQuery("(pointer: coarse)");
  // Attachments wait in the staged store, so they outlive this screen; an edit hides them until it ends.
  const stagedSnapshot = useStagedSnapshot(viewerId, threadId);
  const stagedPictures = useStagedImages(viewerId, threadId);
  const snapshot = editing ? null : stagedSnapshot;
  const images = editing ? [] : stagedPictures;

  // Entering edit keeps the draft aside and loads the message; leaving puts the draft back.
  useEffect(() => {
    if (editing) {
      if (suspended.current === null) suspended.current = draft;
      setDraft(editing.body?.trim() ?? "");
      setDrawer(false);
    } else if (suspended.current !== null) {
      setDraft(suspended.current);
      suspended.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing?.key]);

  useEffect(() => {
    if (props.focusToken > 0) field.current?.focus();
  }, [props.focusToken]);

  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [draft]);

  const length = bodyLength(draft);
  const tooLong = length > MAX_BODY;
  const blocked = containsBlockedText(draft);
  const validation = tooLong
    ? t("friends.chat.composer.message_too_long").replace("{limit}", String(MAX_BODY))
    : blocked
      ? t("friends.chat.composer.safetyFilter")
      : null;
  const showCounter = length > 0 && (tooLong || length >= MAX_BODY * 0.8);
  const canSend = (draft.trim() !== "" || images.length > 0 || snapshot !== null) && !readOnly && !tooLong && !processing && !saving;

  const changeDraft = (value: string) => {
    setDraft(value);
    if (error) props.onClearError();
    if (!editing) {
      writeDraft(draftKey, value);
      props.onDraftChange(value);
    }
  };

  const submit = async () => {
    if (!canSend) return;
    if (blocked) {
      props.onError(t("friends.chat.composer.safetyFilter"));
      return;
    }
    if (editing) {
      setSaving(true);
      const ok = await props.onSaveEdit(editing, draft);
      setSaving(false);
      if (ok) props.onCancelEdit();
      return;
    }
    props.onSend({ body: draft, images, replyTo: replyTo?.id ?? null, ...(snapshot ? { snapshot } : {}) });
    clearSent(viewerId, threadId);
    setDraft("");
    setDrawer(false);
    writeDraft(draftKey, "");
    props.onDraftChange("");
    props.onCancelReply();
  };

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    // The input clears its FileList right after this call starts, so copy it before any await.
    const picked = [...files];
    setProcessing(true);
    try {
      const room = Math.max(0, MAX_IMAGES_PER_MESSAGE - images.length);
      const added: PendingImage[] = [];
      let failed = false;
      for (const file of picked.slice(0, room)) {
        const encoded = await encodeImage(file);
        if (!encoded) {
          failed = true;
          continue;
        }
        added.push({ preview: URL.createObjectURL(encoded.blob), width: encoded.width, height: encoded.height, blob: encoded.blob });
      }
      stagedImages.set(viewerId, threadId, [...stagedImages.get(viewerId, threadId), ...added]);
      setDrawer(false);
      // iOS's picker stops at the limit and its loader drops what it can't decode; a file input does neither, so say what was left out.
      if (failed) props.onError(t("friends.chat.send_to_chat.prepare_image_failed"));
      else if (picked.length > room) props.onError(t("web.chat.tooManyPhotos", MAX_IMAGES_PER_MESSAGE));
    } finally {
      setProcessing(false);
    }
  };

  const replyKind: PreviewKind | null = replyTo
    ? (replyTo.body ?? "").trim()
      ? "text"
      : replyTo.attachments.length
        ? "image"
        : "unknown"
    : null;
  const replySender = replyTo ? (replyTo.sender_user_id === viewerId ? firstName(props.viewerName) : firstName(props.counterpartName)) : "";
  const message = error ?? validation;

  return (
    <div className="border-t border-separator bg-background/95 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur md:px-4">
      <div className="mx-auto w-full max-w-[760px]">
        {readOnly ? (
          <div className="flex items-center gap-2 px-1 py-3 text-footnote text-text-2">
            <Hand className="size-4 shrink-0 fill-warning text-warning" aria-hidden />
            {props.readOnlyMessage}
          </div>
        ) : (
          <>
            {editing && (
              <Banner icon={<Pencil className="size-4 text-link" aria-hidden />} closeLabel={t("friends.chat.composer.cancel_edit")} onClose={props.onCancelEdit}>
                <span className="text-subheadline text-text">{t("friends.chat.composer.editing_message")}</span>
              </Banner>
            )}
            {replyTo && !editing && (
              <Banner icon={<span className="h-8 w-[3px] rounded-sm bg-link" aria-hidden />} closeLabel={t("friends.accessibility.cancelReply")} onClose={props.onCancelReply}>
                <span className="block text-caption font-semibold text-link">
                  {t("friends.chat.replyTo")} {replySender}
                </span>
                <span className="block truncate text-footnote text-text-2">{previewText(replyTo.body, replyKind ?? "unknown")}</span>
              </Banner>
            )}
            {snapshot && (
              <div className="mb-2 flex items-start gap-2" data-testid="staged-snapshot">
                <SnapshotCard snapshot={snapshot} mine showsOwner={false} className="items-start" />
                <button
                  type="button"
                  aria-label={t("friends.chat.composer.removeAttachment")}
                  onClick={() => stagedSnapshots.clear(viewerId, threadId)}
                  className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-text-2"
                >
                  <X className="size-4" aria-hidden />
                </button>
              </div>
            )}
            {images.length > 0 && (
              <ul className="mb-2 flex gap-2" aria-label={t("friends.chat.preview.image")}>
                {images.map((img, i) => (
                  <li key={img.preview} className="relative size-[72px] shrink-0 overflow-hidden rounded-lg bg-surface-2">
                    <img src={img.preview} alt="" className="size-full object-cover" />
                    <button
                      type="button"
                      aria-label={t("friends.chat.composer.removeAttachment")}
                      onClick={() => stagedImages.set(viewerId, threadId, images.filter((_, j) => j !== i))}
                      className="absolute end-1 top-1 grid size-6 place-items-center rounded-full bg-black/60 text-white"
                    >
                      <X className="size-3.5" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {(message || showCounter) && (
              <div className="mb-1.5 flex items-start gap-2 px-1 text-footnote">
                <p className="flex-1 text-danger" role={message ? "alert" : undefined}>
                  {message}
                </p>
                {showCounter && (
                  <span className={cn("tabular", tooLong ? "text-danger" : "text-text-3")}>
                    {length}/{MAX_BODY}
                  </span>
                )}
              </div>
            )}
            <div className="flex items-end gap-2">
              <button
                type="button"
                disabled={processing || editing !== null || snapshot !== null || images.length >= MAX_IMAGES_PER_MESSAGE}
                onClick={() => setDrawer((open) => !open)}
                aria-label={drawer ? t("friends.chat.composer.close_attachments") : t("friends.chat.composer.open_attachments")}
                aria-expanded={drawer}
                className="mb-0.5 grid size-10 shrink-0 place-items-center rounded-full bg-surface-2 text-text-2 transition-transform disabled:opacity-40"
              >
                {processing ? <Spinner className="size-4" /> : <Plus className={cn("size-5 transition-transform", drawer && "rotate-45")} aria-hidden />}
              </button>
              <textarea
                ref={field}
                rows={1}
                value={draft}
                disabled={processing}
                placeholder={t("friends.chat.placeholder")}
                aria-label={t("friends.chat.placeholder")}
                onChange={(event) => changeDraft(event.target.value)}
                onFocus={() => {
                  setDrawer(false);
                  props.onFocus();
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && editing) props.onCancelEdit();
                  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                  // With a keyboard, Enter sends and Shift+Enter breaks the line; on touch, Return breaks the line.
                  if (event.metaKey || event.ctrlKey || (!coarse && !event.shiftKey)) {
                    event.preventDefault();
                    void submit();
                  }
                }}
                className="max-h-[calc(7lh+1.25rem)] min-h-11 flex-1 resize-none rounded-[22px] bg-surface px-4 py-2.5 text-body text-text outline-none placeholder:text-text-3 focus-visible:ring-2 focus-visible:ring-brand/40"
              />
              <button
                type="button"
                disabled={!canSend}
                onClick={() => void submit()}
                aria-label={editing ? t("friends.chat.composer.save_edit") : t("common.sendMessage")}
                className="grid size-11 shrink-0 place-items-center rounded-full"
              >
                <span className={cn("grid size-9 place-items-center rounded-full bg-brand text-on-brand transition-opacity", !canSend && "opacity-40")}>
                  {saving ? <Spinner className="size-4 text-on-brand" /> : <ArrowUp className="size-4" strokeWidth={3} aria-hidden />}
                </span>
              </button>
            </div>
            {drawer && (
              <div className="mt-2 flex gap-2">
                <button type="button" onClick={() => library.current?.click()} className={tile}>
                  <Images className="size-5 text-link" aria-hidden />
                  {t("friends.chat.composer.photo_library")}
                </button>
                {coarse && (
                  <button type="button" onClick={() => camera.current?.click()} className={tile}>
                    <Camera className="size-5 text-link" aria-hidden />
                    {t("friends.chat.composer.camera")}
                  </button>
                )}
                {prepareShift && (
                  // A shift goes alone, as on iOS, so it waits until the pictures are removed.
                  <button type="button" disabled={images.length > 0} onClick={() => setPickingShift(true)} className={tile}>
                    <Calendar className="size-5 text-link" aria-hidden />
                    {t("friends.chat.composer.shift_calendar")}
                  </button>
                )}
              </div>
            )}
            {prepareShift && (
              <ShiftPickerSheet
                open={pickingShift}
                onOpenChange={setPickingShift}
                onSelect={async (shift) => {
                  stagedSnapshots.set(viewerId, threadId, await prepareShift(shift));
                  setDrawer(false);
                }}
              />
            )}
            <input
              ref={library}
              type="file"
              accept="image/*"
              multiple
              hidden
              data-testid="chat-image-input"
              onChange={(event) => {
                void addFiles(event.target.files);
                event.target.value = "";
              }}
            />
            <input
              ref={camera}
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              onChange={(event) => {
                void addFiles(event.target.files);
                event.target.value = "";
              }}
            />
          </>
        )}
      </div>
    </div>
  );
}
