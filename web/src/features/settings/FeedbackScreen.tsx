import { api } from "@convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { CircleCheck, Clock, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { useOffline } from "@/data/connection";
import { currentLocale, t } from "@/i18n";
import { ErrorBanner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { ListSection } from "@/ui/List";
import { SettingsPage } from "./SettingsPage";

/** FeedbackSettingsViewModel.maxFeedbackLength; the server counts code points, so the count here does too. */
const MAX_LENGTH = 2000;

const dateFormat = (iso: string) => new Intl.DateTimeFormat(currentLocale(), { dateStyle: "medium" }).format(new Date(iso));

export function FeedbackScreen() {
  const submit = useMutation(api.feedback.submit);
  const history = useQuery(api.feedback.mine, {});
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const offline = useOffline();

  const count = [...text].length;
  const over = count > MAX_LENGTH;
  const canSend = text.trim() !== "" && !over && !sending && !offline;

  const send = async () => {
    setSending(true);
    setError(null);
    try {
      await submit({ message: text.trim() });
      setText("");
      setSent(true);
    } catch {
      setError(t("feedback.error.sendFailed"));
    }
    setSending(false);
  };

  return (
    <SettingsPage title={t("feedback.title")}>
      {error && (
        <ErrorBanner onDismiss={() => setError(null)} className="mb-4">
          {error}
        </ErrorBanner>
      )}

      {sent ? (
        <section className="mb-6 flex flex-col items-center gap-3 rounded-lg bg-surface px-4 py-6 text-center" role="status">
          <CircleCheck className="size-10 text-success" aria-hidden />
          <p className="text-headline text-text">{t("feedback.success")}</p>
          <Button variant="secondary" onClick={() => setSent(false)}>
            {t("feedback.submitAnother")}
          </Button>
        </section>
      ) : (
        <form
          className="mb-6"
          onSubmit={(event) => {
            event.preventDefault();
            if (canSend) void send();
          }}
        >
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={t("feedback.placeholder")}
            aria-label={t("feedback.title")}
            aria-invalid={over || undefined}
            rows={6}
            className="block min-h-40 w-full resize-y rounded-lg bg-surface px-4 py-3 text-body text-text outline-none placeholder:text-text-3 focus-visible:outline-2 focus-visible:outline-brand"
          />
          <div className="mt-1.5 flex items-center gap-3 px-1 text-footnote">
            {offline && <p className="text-text-2" role="status">{t("feedback.offline.submitUnavailable")}</p>}
            <p
              className={cn("ms-auto flex items-center gap-1 tabular", over ? "text-danger" : "text-text-3")}
              aria-label={over ? t("settings.accessibility.feedbackOverLimit", `${count} / ${MAX_LENGTH}`) : undefined}
            >
              {over && <TriangleAlert className="size-3.5" aria-hidden />}
              {count} / {MAX_LENGTH}
            </p>
          </div>
          <Button type="submit" block className="mt-4" loading={sending} disabled={!canSend}>
            {sending ? t("feedback.sending") : t("feedback.submit")}
          </Button>
        </form>
      )}

      {history && history.length > 0 && (
        <ListSection header={t("feedback.history.title")}>
          {history.map((item) => {
            const expanded = open === item.id;
            const answered = item.response !== undefined && item.response !== null;
            return (
              <div key={item.id}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setOpen(expanded ? null : item.id)}
                  className="flex min-h-12 w-full flex-col items-start gap-1 px-4 py-2.5 text-start transition-colors hover:bg-surface-2/60"
                >
                  <span className="flex w-full items-center gap-2 text-footnote text-text-2">
                    <span>
                      {t("feedback.history.submittedOn")} {dateFormat(item.created_at)}
                    </span>
                    <span className={cn("ms-auto flex items-center gap-1", answered ? "text-success" : "text-text-3")}>
                      {answered ? <CircleCheck className="size-3.5" aria-hidden /> : <Clock className="size-3.5" aria-hidden />}
                      {t(answered ? "feedback.history.respondedOn" : "feedback.history.noResponse")}
                    </span>
                  </span>
                  <span className={cn("w-full text-body text-text", !expanded && "truncate")}>{expanded ? "" : firstLine(item.message)}</span>
                </button>
                {expanded && (
                  <div className="space-y-3 px-4 pb-3">
                    <p className="text-body whitespace-pre-wrap text-text select-text">{item.message}</p>
                    {answered && (
                      <div className="rounded-md bg-surface-2 px-3 py-2">
                        <p className="text-footnote font-medium text-text-2">
                          {t("feedback.history.response")}
                          {item.responded_at ? ` · ${dateFormat(item.responded_at)}` : ""}
                        </p>
                        <p className="mt-1 text-body whitespace-pre-wrap text-text select-text">{item.response}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </ListSection>
      )}
    </SettingsPage>
  );
}

const firstLine = (message: string) => message.split("\n", 1)[0];
