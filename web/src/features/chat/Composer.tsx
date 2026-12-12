import type { PricedShift } from "@payroll";
import { ArrowUp, Calendar, Camera, Hand, Images, Pencil, Plus, X } from "lucide-react";
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { cn } from "@/ui/cn";
import { Collapse } from "@/ui/Collapse";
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

/**
 * While the field glides taller, the browser scrolls the new line into view inside it, which throws
 * the text up and lets it slide back down. Text that fits the field's full height stays at the top
 * instead, and the growing field reveals the new line.
 */
function holdTop(el: HTMLTextAreaElement) {
  if (el.scrollTop !== 0 && el.scrollHeight <= parseFloat(getComputedStyle(el).maxHeight)) el.scrollTop = 0;
}

/** A restored draft and a draft reflowing after a resize take their new height before paint. */
function fitDraft(el: HTMLTextAreaElement, animate: boolean) {
  const shown = `${el.offsetHeight}px`;
  let to = el.scrollHeight;
  if (to <= el.clientHeight) {
    el.style.transition = "none";
    el.style.height = "auto";
    to = el.scrollHeight;
    el.style.height = shown;
    void el.offsetHeight;
    el.style.transition = "";
  }
  if (!animate) el.style.transition = "none";
  el.style.height = `${to}px`;
  if (!animate) {
    void el.offsetHeight;
    el.style.transition = "";
  }
  holdTop(el);
}

const tile =
  "pressable flex min-h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg bg-surface px-2 py-2 text-center text-footnote font-medium text-balance wrap-anywhere text-text shadow-subtle hover:bg-surface-2 disabled:opacity-40 sm:max-w-44";

function Banner({ icon, children, closeLabel, onClose }: { icon: ReactNode; children: ReactNode; closeLabel: string; onClose: () => void }) {
  return (
    <div className="mb-2 flex min-w-0 items-center gap-2 rounded-xl bg-surface px-3 py-2 shadow-subtle">
      {icon}
      <div className="min-w-0 flex-1">{children}</div>
      <button type="button" onClick={onClose} aria-label={closeLabel} className="press-control relative -me-1.5 grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-text-2 before:absolute before:-inset-1.5 hover:text-text">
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
  const feedbackId = useId();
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

  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    let width = el.clientWidth;
    fitDraft(el, false);
    const observer = new ResizeObserver(() => {
      if (width === el.clientWidth) return;
      width = el.clientWidth;
      fitDraft(el, false);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [readOnly]);
  useLayoutEffect(() => {
    if (field.current) fitDraft(field.current, true);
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
    <div className="shrink-0 border-t border-separator bg-background px-(--chat-inset) pt-2 pb-2 md:pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto w-full max-w-[760px]">
        {readOnly ? (
          <div className="flex animate-fade-in items-center gap-2 px-1 py-3 text-footnote text-text-2">
            <Hand className="size-4 shrink-0 fill-warning text-warning" aria-hidden />
            {props.readOnlyMessage}
          </div>
        ) : (
          // A column, so each block's margin stays inside its Collapse while it opens and closes.
          <div className="flex flex-col">
            <Collapse open={editing !== null}>
              <Banner icon={<Pencil className="size-4 text-link" aria-hidden />} closeLabel={t("friends.chat.composer.cancel_edit")} onClose={props.onCancelEdit}>
                <span className="text-subheadline text-text">{t("friends.chat.composer.editing_message")}</span>
              </Banner>
            </Collapse>
            <Collapse open={replyTo !== null && !editing}>
              {replyTo && (
                <Banner icon={<span className="h-8 w-[3px] rounded-sm bg-link" aria-hidden />} closeLabel={t("friends.accessibility.cancelReply")} onClose={props.onCancelReply}>
                  <span className="block truncate text-caption font-semibold text-link">
                    {t("friends.chat.replyTo")} <bdi>{replySender}</bdi>
                  </span>
                  <span className="user-label block truncate text-footnote text-text-2">{previewText(replyTo.body, replyKind ?? "unknown")}</span>
                </Banner>
              )}
            </Collapse>
            <Collapse open={snapshot !== null}>
              {snapshot && (
                <div className="mb-2 flex items-start gap-2" data-testid="staged-snapshot">
                  <SnapshotCard snapshot={snapshot} mine showsOwner={false} className="items-start" />
                  <button
                    type="button"
                    aria-label={t("friends.chat.composer.removeAttachment")}
                    onClick={() => stagedSnapshots.clear(viewerId, threadId)}
                    className="press-control relative grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-text-2 before:absolute before:-inset-1.5 hover:text-text"
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                </div>
              )}
            </Collapse>
            <Collapse open={images.length > 0}>
              {images.length > 0 && (
                <ul className="mb-2 flex snap-x gap-2 overflow-x-auto overscroll-x-contain" aria-label={t("friends.chat.preview.image")}>
                  {images.map((img, i) => (
                    <li key={img.preview} className="relative aspect-square w-[72px] min-w-14 snap-start animate-pop-in overflow-hidden rounded-lg bg-surface-2 ring-1 ring-separator ring-inset">
                      <img src={img.preview} alt="" className="absolute inset-0 size-full object-cover" />
                      <button
                        type="button"
                        aria-label={t("friends.chat.composer.removeAttachment")}
                        onClick={() => stagedImages.set(viewerId, threadId, images.filter((_, j) => j !== i))}
                        className="press-control absolute end-1 top-1 grid size-7 place-items-center rounded-full bg-black/70 text-white before:absolute before:-inset-2 hover:bg-black/90 focus-visible:outline-white"
                      >
                        <X className="size-3.5" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Collapse>
            <Collapse open={message !== null || showCounter}>
              <div className="mb-1.5 flex items-start gap-2 px-1 text-footnote">
                <p id={feedbackId} className="min-w-0 flex-1 text-danger" role={message ? "alert" : undefined}>
                  {message}
                </p>
                {showCounter && (
                  <span className={cn("tabular transition-colors", tooLong ? "text-danger" : "text-text-3")}>
                    {length}/{MAX_BODY}
                  </span>
                )}
              </div>
            </Collapse>
            <div className="flex items-end gap-2">
              <button
                type="button"
                disabled={processing || editing !== null || snapshot !== null || images.length >= MAX_IMAGES_PER_MESSAGE}
                onClick={() => setDrawer((open) => !open)}
                aria-label={drawer ? t("friends.chat.composer.close_attachments") : t("friends.chat.composer.open_attachments")}
                aria-expanded={drawer}
                className="press-control relative mb-0.5 grid size-10 shrink-0 place-items-center rounded-full bg-surface-2 text-text-2 before:absolute before:-inset-0.5 hover:text-text disabled:opacity-40 aria-expanded:bg-brand/12 aria-expanded:text-link"
              >
                {processing ? <Spinner className="size-4" /> : <Plus className={cn("size-5 transition-transform duration-200 ease-spring", drawer && "rotate-45")} aria-hidden />}
              </button>
              <textarea
                ref={field}
                dir={draft ? "auto" : undefined}
                rows={1}
                value={draft}
                disabled={processing}
                placeholder={t("friends.chat.placeholder")}
                aria-label={t("friends.chat.placeholder")}
                aria-invalid={validation ? true : undefined}
                aria-describedby={message ? feedbackId : undefined}
                onChange={(event) => changeDraft(event.target.value)}
                onScroll={(event) => holdTop(event.currentTarget)}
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
                className="max-h-[min(35dvh,calc(7lh+1.25rem))] min-h-11 min-w-0 flex-1 resize-none rounded-[22px] bg-surface px-4 py-2.5 text-body text-text ring-1 ring-separator transition-[height,box-shadow] duration-200 outline-hidden ring-inset placeholder:text-text-3 hover:ring-border focus:ring-2 focus:ring-focus disabled:opacity-60 aria-invalid:ring-danger motion-reduce:transition-none"
              />
              <button
                type="button"
                disabled={!canSend}
                onClick={() => void submit()}
                aria-label={editing ? t("friends.chat.composer.save_edit") : t("common.sendMessage")}
                aria-busy={saving || undefined}
                className={cn(
                  "press-control relative mb-0.5 grid size-10 shrink-0 place-items-center rounded-full bg-brand text-on-brand before:absolute before:-inset-0.5 hover:bg-[color-mix(in_srgb,var(--tx-brand)_93%,var(--tx-text))] aria-busy:cursor-progress",
                  !canSend && !saving && "opacity-40",
                )}
              >
                {/* One cell: the spinner fades in over the arrow while an edit saves. */}
                <ArrowUp className={cn("size-5 transition-opacity [grid-area:1/1]", saving && "opacity-0")} strokeWidth={2.5} aria-hidden />
                {saving && (
                  <span className="grid animate-fade-in [grid-area:1/1]">
                    <Spinner className="size-4 text-on-brand" />
                  </span>
                )}
              </button>
            </div>
            <Collapse open={drawer}>
              <div className="flex gap-2 pt-2">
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
            </Collapse>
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
          </div>
        )}
      </div>
    </div>
  );
}
