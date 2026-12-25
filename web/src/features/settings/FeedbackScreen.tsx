import { api } from "@convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { ChevronDown, CircleCheck, Clock, TriangleAlert } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useId, useState } from "react";
import { useOffline } from "@/data/connection";
import { currentLocale, t } from "@/i18n";
import { AutoHeight } from "@/ui/AutoHeight";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { Collapse } from "@/ui/Collapse";
import { ListSection } from "@/ui/List";
import { fade } from "@/ui/motion";
import { Swap } from "@/ui/Swap";
import { useRowMotion } from "@/ui/rowMotion";
import { SettingsError, SettingsPage } from "./SettingsPage";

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
  const rowMotion = useRowMotion();
  const reduce = useReducedMotion();
  const countId = useId();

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
      <SettingsError error={error} onDismiss={() => setError(null)} />

      {/* Sending swaps the form for the thanks in the same place. */}
      <Swap id={sent ? "sent" : "form"}>
        {sent ? (
          <section className="mb-6 flex flex-col items-center gap-3 rounded-2xl bg-surface px-4 py-6 text-center shadow-subtle" role="status">
            <CircleCheck className="size-10 animate-pop-in text-success" aria-hidden />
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
              readOnly={sending}
              onChange={(event) => setText(event.target.value)}
              placeholder={t("feedback.placeholder")}
              aria-label={t("feedback.title")}
              aria-describedby={countId}
              aria-invalid={over || undefined}
              rows={6}
              className="block max-h-[min(50dvh,26rem)] min-h-40 w-full resize-none field-sizing-content rounded-lg border border-border bg-surface px-4 py-3 text-body text-text outline-hidden transition-[border-color,box-shadow] placeholder:text-text-3 hover:not-focus:border-text-2 focus:border-focus focus:shadow-[inset_0_0_0_1px_var(--tx-focus)] aria-invalid:border-danger"
            />
            {/* The offline note can wrap to a second line, so the row glides to its height. */}
            <AutoHeight className="mt-1.5">
              <div className="flex flex-wrap items-start gap-x-3 gap-y-1 px-4 text-footnote">
                {offline && (
                  <p className="animate-fade-in text-text-2" role="status">
                    {t("feedback.offline.submitUnavailable")}
                  </p>
                )}
                <p
                  id={countId}
                  role="note"
                  className={cn("ms-auto flex shrink-0 items-center gap-1 whitespace-nowrap tabular-nums transition-colors", over ? "text-danger" : "text-text-3")}
                  aria-label={over ? t("settings.accessibility.feedbackOverLimit", `${count} / ${MAX_LENGTH}`) : undefined}
                >
                  {over && <TriangleAlert className="size-3.5 animate-pop-in" aria-hidden />}
                  {count} / {MAX_LENGTH}
                </p>
              </div>
            </AutoHeight>
            <Button type="submit" block className="mt-4" loading={sending} disabled={!canSend}>
              {sending ? t("feedback.sending") : t("feedback.submit")}
            </Button>
          </form>
        )}
      </Swap>

      {/* Mounted once the history loads, so a history that loads with the page shows at once and a first one slides in. */}
      {history !== undefined && (
        <Collapse open={history.length > 0}>
          <ListSection header={t("feedback.history.title")}>
            <AnimatePresence initial={false}>
              {history.map((item) => {
                const expanded = open === item.id;
                const answered = item.response !== undefined && item.response !== null;
                return (
                  <motion.div key={item.id} {...rowMotion}>
                    {/* The message's first line stays put while the rest of it opens under it. Closing, the rest
                        fades out as the row shrinks over it. The closing body is placed against this box, whose
                        whole-pixel height keeps popLayout from misplacing it. */}
                    <AutoHeight className="relative">
                      <button
                        type="button"
                        aria-expanded={expanded}
                        onClick={() => setOpen(expanded ? null : item.id)}
                        className="flex min-h-12 w-full flex-col items-start gap-1 px-4 py-2.5 text-start row-interactive"
                      >
                        <span className="flex w-full items-center gap-2 text-footnote tabular-nums wrap-anywhere text-text-2">
                          <span>
                            {t("feedback.history.submittedOn")} {dateFormat(item.created_at)}
                          </span>
                          <span className={cn("ms-auto flex items-center gap-1 text-end", answered ? "text-success" : "text-text-3")}>
                            {answered ? <CircleCheck className="size-3.5 shrink-0" aria-hidden /> : <Clock className="size-3.5 shrink-0" aria-hidden />}
                            {t(answered ? "feedback.history.respondedOn" : "feedback.history.noResponse")}
                          </span>
                          <ChevronDown
                            className={cn("size-4 shrink-0 text-text-3 transition-transform duration-250 ease-spring", expanded && "rotate-180")}
                            aria-hidden
                          />
                        </span>
                        <span className={cn("w-full text-body text-text", !expanded && "truncate")}>{expanded ? "" : firstLine(item.message)}</span>
                      </button>
                      <AnimatePresence initial={false} mode="popLayout">
                        {expanded && (
                          // flow-root keeps the body's pull-up inside this box, which popLayout lifts out as it is. Under
                          // reduced motion the row snaps shut, so the body goes with it.
                          <motion.div key="body" className="flow-root" exit={{ opacity: 0, transition: reduce ? { duration: 0 } : fade.out }}>
                            <div className="-mt-4 space-y-3 px-4 pb-3 wrap-anywhere">
                              <p className="text-body whitespace-pre-wrap text-text select-text">{item.message}</p>
                              {answered && (
                                <div className="animate-fade-in rounded-md bg-surface-2 px-3 py-2">
                                  <p className="text-footnote font-medium text-text-2">
                                    {t("feedback.history.response")}
                                    {item.responded_at ? ` · ${dateFormat(item.responded_at)}` : ""}
                                  </p>
                                  <p className="mt-1 text-body whitespace-pre-wrap text-text select-text">{item.response}</p>
                                </div>
                              )}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </AutoHeight>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </ListSection>
        </Collapse>
      )}
    </SettingsPage>
  );
}

const firstLine = (message: string) => message.split("\n", 1)[0];
