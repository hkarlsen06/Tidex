import type { FunctionArgs } from "convex/server";
import { api } from "@convex/_generated/api";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { Megaphone, Send, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { AutoHeight } from "@/ui/AutoHeight";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { Collapse } from "@/ui/Collapse";
import { confirm } from "@/ui/Confirm";
import { SegmentedControl } from "@/ui/SegmentedControl";
import { Sheet } from "@/ui/Sheet";
import { Spinner } from "@/ui/Spinner";
import { Swap } from "@/ui/Swap";
import { TextField } from "@/ui/Field";
import { toast } from "@/ui/Toast";
import { useRowMotion } from "@/ui/rowMotion";
import { type AdminBroadcast, type AdminUser, adminError, blank, dateTimeText, ensureSuccess, humanize, number, relativeTime, useRead } from "./api";
import { TrackFill } from "./charts";
import { Badge, type Column, DataTable, ErrorNote, Fact, FactGroup, fittedSegments, GroupHeader, InlineSwap, LoadingFacts, LoadingRows, oneLine, Present, RefreshButton, TextArea, type Tone, UserLabel } from "./components";
import { useLast } from "@/ui/useLast";
import { UserSearch } from "./UserSearch";

type Target = "all" | "active" | "new" | "specific";
const TARGETS: { value: Target; label: string; footer: string }[] = [
  { value: "all", label: "Everyone", footer: "Every user with a registered device, except you." },
  { value: "active", label: "Active", footer: "Users with a registered device who used the app in the last 7 days." },
  { value: "new", label: "New", footer: "Users with a registered device who signed up in the last 7 days." },
  { value: "specific", label: "Specific", footer: "Only the users you pick. You can pick yourself to test." },
];
const TITLE_LIMIT = 100;
const BODY_LIMIT = 500;

function counter(text: string, limit: number) {
  const count = text.trim().length;
  const label = <span className="block text-end tabular-nums">{count}/{limit}</span>;
  return count > limit ? { error: label } : { hint: label };
}

type Lang = "en" | "no";
const LANGUAGES: { id: Lang; title: string; code: string }[] = [
  { id: "en", title: "English", code: "EN" },
  { id: "no", title: "Norwegian", code: "NO" },
];
const langOf = (user: AdminUser): Lang => (user.language === "no" ? "no" : "en");

type Texts = { title: string; body: string; deeplink: string };
type Draft = { target: Target; recipients: AdminUser[]; en: Texts; no: Texts };
const EMPTY: Texts = { title: "", body: "", deeplink: "" };

export const statusTone = (status: string): Tone =>
  status === "complete" || status === "sent" ? "success" : status === "failed" || status === "partial_failure" ? "danger" : status === "skipped" ? "muted" : "warning";

/** The languages the recipients read. Every group but a hand-picked one can hold both. */
const requiredLanguages = (draft: Draft) => (draft.target === "specific" ? new Set(draft.recipients.map(langOf)) : new Set<Lang>(["en", "no"]));

/** The reason the draft can't be sent yet, or null (AdminBroadcastDraft.problem). */
function problem(draft: Draft): string | null {
  if (draft.target === "specific" && draft.recipients.length === 0) return "Pick at least one recipient.";
  const required = requiredLanguages(draft);
  const missing = LANGUAGES.filter((l) => required.has(l.id) && !(blank(draft[l.id].title) && blank(draft[l.id].body)));
  if (missing.length > 0) return `Fill in the ${missing.map((l) => l.title).join(" and ")} title and message.`;
  if (Math.max(draft.en.title.trim().length, draft.no.title.trim().length) > TITLE_LIMIT) return `Titles can be at most ${TITLE_LIMIT} characters.`;
  if (Math.max(draft.en.body.trim().length, draft.no.body.trim().length) > BODY_LIMIT) return `Messages can be at most ${BODY_LIMIT} characters.`;
  return null;
}

/** Arguments for admin:sendBroadcast. Convex rejects null, so blank fields are left out. */
function toArgs(draft: Draft) {
  const args: FunctionArgs<typeof api.admin.sendBroadcast> = { target: draft.target, include_self: false };
  const put = (key: "title" | "body" | "deeplink" | "title_no" | "body_no" | "deeplink_no", value: string) => {
    const text = value.trim();
    if (text) args[key] = text;
  };
  put("title", draft.en.title);
  put("body", draft.en.body);
  put("deeplink", draft.en.deeplink);
  put("title_no", draft.no.title);
  put("body_no", draft.no.body);
  put("deeplink_no", draft.no.deeplink);
  if (draft.target === "specific") args.specific_user_ids = draft.recipients.map((u) => u.id);
  return args;
}

/** AdminBroadcastView: write a push in English and Norwegian, preview the audience, send, and see how it went. */
export function Broadcast() {
  const { to, broadcast: openId } = useSearch({ from: "/_app/settings/admin/broadcast" });
  const navigate = useNavigate();
  const send = useMutation(api.admin.sendBroadcast);
  const [draft, setDraft] = useState<Draft>({ target: to ? "specific" : "all", recipients: [], en: EMPTY, no: EMPTY });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const history = useQuery(api.admin.broadcastHistory, {});
  const rowMotion = useRowMotion();
  // The detail sheet stays mounted, so it slides in and away, the latter with the broadcast it
  // showed; each opening fetches afresh.
  const detailId = useLast(openId);
  const [opened, setOpened] = useState({ id: openId, count: 0 });
  if (opened.id !== openId) setOpened({ id: openId, count: openId ? opened.count + 1 : opened.count });

  // A user linked from their detail screen starts a Specific broadcast to them.
  const preset = useRead(api.admin.listUsers, to ? { page: 1, per_page: 5, search: to } : null);
  useEffect(() => {
    const user = preset.data?.users.find((u) => u.id === to);
    if (user) setDraft((d) => (d.recipients.length === 0 ? { ...d, target: "specific", recipients: [user] } : d));
  }, [preset.data, to]);

  const [refresh, setRefresh] = useState(0);
  const audience = useRead(api.admin.previewTarget, draft.target === "specific" ? null : { target: draft.target, include_self: false }, refresh);
  const recipientCount = draft.target === "specific" ? draft.recipients.length : (audience.data?.count ?? null);
  const blocker = problem(draft);
  const required = requiredLanguages(draft);
  const footer = TARGETS.find((t) => t.value === draft.target)!.footer;
  // Wait for the count, so the confirm never asks to send to a number that isn't known yet.
  const sendable = blocker === null && recipientCount !== null && recipientCount > 0;

  const submit = async (count: number) => {
    const ok = await confirm({
      title: `Send to ${count} users?`,
      message: "Push notifications can't be recalled once they go out.",
      confirmLabel: "Send now",
    });
    if (!ok) return;
    setSending(true);
    setError(null);
    try {
      await ensureSuccess(send(toArgs(draft)));
      toast.success("Broadcast sent");
    } catch (e) {
      setError(adminError(e));
    } finally {
      setSending(false);
    }
  };

  const setTexts = (lang: Lang, patch: Partial<Texts>) => setDraft((d) => ({ ...d, [lang]: { ...d[lang], ...patch } }));

  const columns: Column<AdminBroadcast>[] = [
    {
      id: "title",
      header: "Broadcast",
      cell: (b) => (
        <span className="block">
          <span className={cn(oneLine, "font-medium text-text")}>{b.title}</span>
          <span className="block text-caption text-text-3">{humanize(b.target)}</span>
        </span>
      ),
    },
    { id: "status", header: "Status", cell: (b) => <Badge tone={statusTone(b.status)}>{humanize(b.status)}</Badge> },
    { id: "sent", header: "Delivered", cell: (b) => <Delivery b={b} /> },
    { id: "when", header: "Sent", cell: (b) => <span className="whitespace-nowrap text-text-2">{relativeTime(b.createdAt)}</span> },
  ];

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-8 lg:grid-cols-[min(50%,27rem)_minmax(0,1fr)]">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (sendable && !sending) void submit(recipientCount);
        }}
      >
        <section className="mb-6">
          <GroupHeader>Audience</GroupHeader>
          <div className="flex flex-col gap-3 rounded-lg bg-surface p-4 shadow-subtle">
            <SegmentedControl<Target>
              aria-label="Audience"
              className={fittedSegments}
              value={draft.target}
              onValueChange={(target) => setDraft((d) => ({ ...d, target }))}
              options={TARGETS.map((t) => ({ value: t.value, label: t.label }))}
            />
            <Collapse open={draft.target !== "specific"} gap={12}>
              <div className="flex items-center justify-between text-body">
                <span className="text-text">Recipients</span>
                {/* The count takes the spinner's place in one cell, so the row keeps its height. */}
                <span className="flex items-center tabular-nums text-text-2" aria-live="polite">
                  {audience.error !== undefined ? (
                    <RefreshButton onClick={() => setRefresh((n) => n + 1)} />
                  ) : (
                    <InlineSwap id={recipientCount === null ? "counting" : "count"} className="min-h-[1lh] items-center justify-items-end">
                      {recipientCount === null ? <Spinner label="Counting recipients" /> : number(recipientCount)}
                    </InlineSwap>
                  )}
                </span>
              </div>
            </Collapse>
          </div>
          <ErrorNote message={audience.error !== undefined ? adminError(audience.error) : null} className="pt-3" />
          {/* Each audience's note crossfades into the last one's place, and the line count glides. */}
          <Swap id={draft.target} className="mt-1.5">
            <Present>
              <p className="px-4 text-footnote text-text-3">{footer}</p>
            </Present>
          </Swap>
        </section>

        <Collapse open={draft.target === "specific"}>
          <section className="mb-6">
            <GroupHeader>Recipients</GroupHeader>
            <div className="flex flex-col gap-3 rounded-lg bg-surface p-4 shadow-subtle">
              <Collapse open={draft.recipients.length > 0} gap={12}>
                <ul aria-label="Chosen recipients" className="divide-y divide-separator">
                  <AnimatePresence initial={false}>
                    {draft.recipients.map((user) => (
                      <motion.li key={user.id} {...rowMotion}>
                        <Present className="flex items-center justify-between gap-2 py-1.5">
                          <UserLabel user={user} />
                          <span className="flex items-center gap-1">
                            <Badge>{langOf(user) === "no" ? "NO" : "EN"}</Badge>
                            <button
                              type="button"
                              aria-label={`Remove ${blank(user.name) ?? user.email ?? "recipient"}`}
                              onClick={(e) => {
                                // The row shrinks away under the pressed button, so focus moves to a neighbour's, or to the search.
                                const row = e.currentTarget.closest("li");
                                const next = (row?.nextElementSibling ?? row?.previousElementSibling)?.querySelector("button") ?? row?.closest("section")?.querySelector("input");
                                setDraft((d) => ({ ...d, recipients: d.recipients.filter((r) => r.id !== user.id) }));
                                next?.focus();
                              }}
                              className="press-control grid size-11 place-items-center rounded-full text-text-2 hover:bg-surface-2 active:bg-surface-2"
                            >
                              <X className="size-5" aria-hidden />
                            </button>
                          </span>
                        </Present>
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </ul>
              </Collapse>
              <UserSearch excluding={draft.recipients.map((u) => u.id)} onSelect={(user) => setDraft((d) => ({ ...d, recipients: [...d.recipients, user] }))} />
            </div>
            <ErrorNote message={preset.error !== undefined && !draft.recipients.length ? adminError(preset.error) : null} className="pt-3" />
          </section>
        </Collapse>

        {LANGUAGES.map((lang) => (
          <section key={lang.id} className="mb-6">
            <GroupHeader>{required.has(lang.id) ? `${lang.title} *` : lang.title}</GroupHeader>
            <div className="space-y-3 rounded-lg bg-surface p-4 shadow-subtle">
              <TextField label="Title" value={draft[lang.id].title} onChange={(e) => setTexts(lang.id, { title: e.target.value })} {...counter(draft[lang.id].title, TITLE_LIMIT)} />
              <TextArea label="Message" value={draft[lang.id].body} onChange={(body) => setTexts(lang.id, { body })} {...counter(draft[lang.id].body, BODY_LIMIT)} />
              <TextField label="Deep link (optional)" placeholder="e.g. tidex://shifts" value={draft[lang.id].deeplink} onChange={(e) => setTexts(lang.id, { deeplink: e.target.value })} autoCapitalize="none" spellCheck={false} />
            </div>
            <Collapse open={!required.has(lang.id) && draft.recipients.length > 0}>
              <p className="pt-1.5 px-4 text-footnote text-text-3">Optional. None of the recipients get {lang.title} text.</p>
            </Collapse>
          </section>
        ))}

        <Button type="submit" block loading={sending} disabled={!sendable}>
          <Send className="size-5" aria-hidden /> Send broadcast
        </Button>
        {/* The line keeps its live region while its text changes, and glides when that wraps to another line count. */}
        <AutoHeight className="mt-2">
          <p className="px-4 text-footnote text-text-3" aria-live="polite">
            {blocker ?? "The form stays filled in after sending, so you can test on yourself first."}
          </p>
        </AutoHeight>
        <ErrorNote message={error} className="pt-3" />
      </form>

      <section className="mt-6 lg:mt-0">
        <GroupHeader>Recent</GroupHeader>
        <Swap id={history === undefined ? "loading" : history.broadcasts.length === 0 ? "empty" : "list"}>
          <Present>
            {history === undefined ? (
              <LoadingRows rows={3} />
            ) : history.broadcasts.length === 0 ? (
              <p className="flex items-center justify-center rounded-lg bg-surface px-4 py-6 text-subheadline text-text-2 shadow-subtle">
                <Megaphone className="me-2 inline size-4" aria-hidden />
                Nothing sent yet.
              </p>
            ) : (
              <DataTable
                caption="Recent broadcasts"
                rows={history.broadcasts}
                rowKey={(b) => b.id}
                columns={columns}
                onOpen={(b) => void navigate({ to: "/settings/admin/broadcast", search: (s) => ({ ...s, broadcast: b.id }) })}
                mobile={(b) => (
                  <span className="block space-y-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-body font-semibold text-text">{b.title}</span>
                      <Badge tone={statusTone(b.status)}>{humanize(b.status)}</Badge>
                    </span>
                    <span className="line-clamp-2 text-footnote text-text-2">{b.body}</span>
                    <Delivery b={b} />
                    <span className="block text-caption text-text-3 tabular-nums">
                      {humanize(b.target)} · {relativeTime(b.createdAt)}
                    </span>
                  </span>
                )}
              />
            )}
          </Present>
        </Swap>
      </section>

      <BroadcastDetail
        id={detailId}
        open={!!openId}
        opens={opened.count}
        onClose={() => void navigate({ to: "/settings/admin/broadcast", search: (s) => ({ ...s, broadcast: undefined }) })}
      />
    </div>
  );
}

function Delivery({ b }: { b: AdminBroadcast }) {
  return (
    <span className="block min-w-28 text-caption whitespace-normal text-text-2">
      <span className="block h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
        <TrackFill share={b.sentCount / Math.max(b.targetCount, 1)} className={b.failedCount > 0 ? "bg-warning" : "bg-success"} />
      </span>
      <span className="mt-1 block tabular-nums">
        {b.sentCount} of {b.targetCount} sent
        {b.failedCount > 0 && <span className="text-danger"> · {b.failedCount} failed</span>}
        {b.pendingCount > 0 && ` · ${b.pendingCount} pending`}
      </span>
    </span>
  );
}

/** AdminBroadcastDetailView: the texts that went out and each recipient's delivery. */
function BroadcastDetail({ id, open, opens, onClose }: { id: string | undefined; open: boolean; opens: number; onClose: () => void }) {
  const detail = useRead(api.admin.broadcastDetail, id ? { broadcast_id: id } : null, opens);
  const d = detail.data;
  const recipients = d?.recipients ?? [];
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title="Broadcast" size="lg">
      <ErrorNote message={detail.error !== undefined ? adminError(detail.error) : null} />
      {/* The sheet glides from the placeholder's height to the detail's as it crossfades in. */}
      <Swap id={d ? "detail" : "loading"}>
        <Present>
          {detail.loading && <LoadingFacts groups={[5]} />}
          {d && (
            <>
              <FactGroup>
                <Fact label="Status"><Badge tone={statusTone(d.status)}>{humanize(d.status)}</Badge></Fact>
                <Fact label="Audience">{humanize(d.target)}</Fact>
                <Fact label="Recipients">{number(d.targetCount)}</Fact>
                <Fact label="Sent">{dateTimeText(d.createdAt)}</Fact>
                {d.adminEmail && <Fact label="Sent by">{d.adminEmail}</Fact>}
              </FactGroup>
              {([["English", d.title, d.body, d.deeplink], ["Norwegian", d.titleNo, d.bodyNo, d.deeplinkNo]] as const).map(
                ([language, title, body, deeplink]) =>
                  title && body ? (
                    <section key={language} className="mb-6">
                      <h3 className="mb-1.5 px-4 text-footnote font-medium text-text-2 uppercase">{language}</h3>
                      <div className="rounded-lg bg-surface p-4 wrap-anywhere shadow-subtle">
                        <p className="text-body font-semibold text-text">{title}</p>
                        <p className="mt-1 text-body whitespace-pre-wrap text-text">{body}</p>
                        {deeplink && <p className="mt-2 font-mono text-footnote break-all text-text-2">{deeplink}</p>}
                      </div>
                    </section>
                  ) : null,
              )}
              <section className="mb-2">
                <h3 className="mb-1.5 px-4 text-footnote font-medium text-text-2 uppercase">Delivery</h3>
                {recipients.length === 0 ? (
                  <p className="rounded-lg bg-surface p-4 text-footnote text-text-2">Delivery records are deleted 30 days after sending.</p>
                ) : (
                  <>
                    <dl className="mb-3 overflow-hidden rounded-lg bg-surface [&>div:not(:last-child)]:border-b [&>div:not(:last-child)]:border-separator">
                      {["sent", "failed", "skipped", "pending", "sending"].map((status) => {
                        const count = recipients.filter((r) => r.status === status).length;
                        return count > 0 ? (
                          <div key={status} className="flex justify-between px-4 py-2.5">
                            <dt className="text-body text-text">{humanize(status)}</dt>
                            <dd className="tabular-nums"><Badge tone={statusTone(status)}>{count}</Badge></dd>
                          </div>
                        ) : null;
                      })}
                    </dl>
                    <ul aria-label="Recipients" className="overflow-hidden rounded-lg bg-surface [&>li:not(:last-child)]:border-b [&>li:not(:last-child)]:border-separator">
                      {recipients.map((r) => (
                        <li key={r.id} className="px-4 py-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="min-w-0 text-body wrap-anywhere text-text">{blank(r.name) ?? blank(r.email) ?? blank(r.phone) ?? r.userId.slice(0, 8)}</span>
                            <Badge tone={statusTone(r.status)}>{humanize(r.status)}</Badge>
                          </div>
                          {blank(r.errorMessage) && <p className="mt-0.5 text-caption wrap-anywhere text-danger">{r.errorMessage}</p>}
                          <p className="mt-0.5 flex justify-between gap-2 text-caption text-text-3 tabular-nums">
                            <span className="min-w-0 truncate">{r.title}</span>
                            <span className="shrink-0">
                              {r.attempts > 1 ? `${r.attempts} attempts · ` : ""}
                              {relativeTime(r.processedAt)}
                            </span>
                          </p>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>
            </>
          )}
        </Present>
      </Swap>
    </Sheet>
  );
}
