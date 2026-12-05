import { useAuth } from "@clerk/react";
import { api } from "@convex/_generated/api";
import { useMutation } from "convex/react";
import { Check, Circle } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { newId } from "@/data/ids";
import { errorMessage } from "@/data/errors";
import { useViewer } from "@/data/viewer";
import { encodeImage, useUploadImage } from "@/features/chat";
import { askForNotifications } from "@/features/push";
import { avatarUrl, contactInfo, displayName } from "@/features/friends/model";
import { t } from "@/i18n";
import { Avatar } from "@/ui/Avatar";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { Page } from "@/ui/Page";
import { PageHeader } from "@/ui/PageHeader";
import { Spinner } from "@/ui/Spinner";
import { useShareRecipients } from "./recipients";
import { discardSharedImage, readSharedImage } from "./sharedImage";

/**
 * ShareViewController: the image another app shared, a friend to send it to and an optional
 * message. It goes out as a chat message with one image, and the chat opens.
 */
export function ShareImage() {
  const viewer = useViewer();
  const { userId } = useAuth();
  const navigate = useNavigate();
  const recipients = useShareRecipients();
  const getOrCreate = useMutation(api.threads.getOrCreateDirect);
  const sendMessage = useMutation(api.messages.send);
  const upload = useUploadImage();
  const [image, setImage] = useState<Blob | null | undefined>(undefined);
  const [preview, setPreview] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (userId) void readSharedImage(userId).then(setImage);
  }, [userId]);
  useEffect(() => {
    if (!image) return;
    const url = URL.createObjectURL(image);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);

  const dismiss = async () => {
    await discardSharedImage();
    await navigate({ to: "/", replace: true });
  };

  const send = async () => {
    if (!image || !selected || sending) return;
    setSending(true);
    setError(null);
    try {
      const encoded = await encodeImage(image);
      if (!encoded) {
        setError(t("share.error.unable_to_encode_image"));
        return;
      }
      const thread = await getOrCreate({ other_user_id: selected });
      if (!thread) {
        setError(t("friends.chat.openFailed"));
        return;
      }
      const attachment = await upload(thread.thread_id, encoded);
      const body = message.trim();
      await sendMessage({
        expected_user_id: viewer.id,
        thread_id: thread.thread_id,
        client_id: newId(),
        ...(body ? { body } : {}),
        attachments: [attachment],
      });
      askForNotifications();
      await discardSharedImage();
      await navigate({ to: "/friends/chat/$threadId", params: { threadId: thread.thread_id }, replace: true });
    } catch (cause) {
      setError(errorMessage(cause, "share.error.requestFailed"));
    } finally {
      setSending(false);
    }
  };

  const loading = image === undefined || recipients === undefined;
  const missing = image === null;
  const problem = error ?? (missing ? t("share.error.no_supported_image") : recipients?.length === 0 ? t("share.error.no_recipients") : null);

  return (
    <Page width="card">
      <PageHeader
        title={t("share.title")}
        actions={
          <>
            <Button variant="plain" onClick={() => void dismiss()}>
              {t("share.action.dismiss")}
            </Button>
            <Button className="min-h-11 px-5 py-2" disabled={!image || !selected || loading} loading={sending} onClick={() => void send()}>
              {t("share.action.send")}
            </Button>
          </>
        }
      />
      {loading ? (
        <div className="flex justify-center py-16" role="status" aria-label={t("share.accessibility.loading")}>
          <Spinner className="size-6" />
        </div>
      ) : (
        <>
          {!missing && (
            <div className="flex flex-col gap-3 rounded-2xl bg-surface p-3 sm:flex-row">
              {preview && (
                <img src={preview} alt={t("share.accessibility.preview")} className="h-32 w-24 shrink-0 self-center rounded-2xl bg-surface-2 object-contain sm:self-start" />
              )}
              <textarea
                value={message}
                rows={4}
                disabled={sending}
                placeholder={t("share.placeholder.message")}
                aria-label={t("share.placeholder.message")}
                onChange={(event) => setMessage(event.target.value)}
                className="min-h-32 flex-1 resize-none rounded-2xl bg-background px-3.5 py-3 text-body text-text outline-none placeholder:text-text-3 focus-visible:ring-2 focus-visible:ring-brand/40"
              />
            </div>
          )}
          {problem && (
            <p className="mt-4 text-footnote text-danger" role="alert">
              {problem}
            </p>
          )}
          {!missing && (
            <ul className="mt-4 flex flex-col gap-2.5" aria-label={t("share.title")}>
              {(recipients ?? []).map((friend) => {
                const on = selected === friend.id;
                return (
                  <li key={friend.id}>
                    <button
                      type="button"
                      aria-pressed={on}
                      disabled={sending}
                      onClick={() => setSelected(on ? null : friend.id)}
                      className={cn(
                        "flex min-h-16 w-full items-center gap-3 rounded-[18px] border bg-surface px-3.5 py-3 text-start transition-colors disabled:opacity-60",
                        on ? "border-brand" : "border-separator",
                      )}
                    >
                      <Avatar src={avatarUrl(friend)} name={displayName(friend)} size={48} decorative />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-body font-medium text-text">{displayName(friend)}</span>
                        {contactInfo(friend) && <span className="block truncate text-footnote text-text-2">{contactInfo(friend)}</span>}
                      </span>
                      {on ? <Check className="size-6 shrink-0 text-brand" aria-hidden /> : <Circle className="size-6 shrink-0 text-text-3" aria-hidden />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </Page>
  );
}
