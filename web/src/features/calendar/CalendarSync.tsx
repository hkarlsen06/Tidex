import { api } from "@convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { Briefcase, Calendar, CalendarClock, CalendarPlus, Check, CircleStop, Copy, Link, RefreshCw } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { retryConnection, useAfter } from "@/data/connection";
import { errorCode, errorMessage } from "@/data/errors";
import { FadeText, fadeHidden, SwapContent } from "@/features/stats/parts";
import { currentLocale, type MessageKey, t } from "@/i18n";
import { confirm, ErrorBanner, ListRow, ListSection, Page, PageHeader, RowChevron, Spinner, toast } from "@/ui";
import { AutoHeight } from "@/ui/AutoHeight";
import { cn } from "@/ui/cn";
import { Collapse } from "@/ui/Collapse";
import { radioNavigation } from "@/ui/radioNavigation";
import { Swap } from "@/ui/Swap";
import { googleCalendarUrl, feedUrl, outlookComUrl, outlookWorkUrl, webcalFeedUrl } from "./feedUrls";

type Mode = "events_only" | "shifts_only" | "shifts_and_events";

const MODES: { value: Mode; icon: typeof Calendar; label: MessageKey }[] = [
  { value: "events_only", icon: Calendar, label: "calendar.subscription.mode.events_only" },
  { value: "shifts_only", icon: Briefcase, label: "calendar.subscription.mode.shifts_only" },
  { value: "shifts_and_events", icon: CalendarClock, label: "calendar.subscription.mode.shifts_and_events" },
];

const LOAD_FAILED_MS = 10_000;

/** The feed token exists only in this reply, so it lives only in this screen's state. */
type RevealedLink = { id: string; rawToken: string };

function calendarError(error: unknown): string {
  return errorCode(error) === "not_found" ? t("calendar.subscription.error.no_active") : errorMessage(error);
}

/** The rows have a 20 px leading icon, so their separators start at the text, 3 rem in. */
const ICON_INSET = "[--row-text-inset:3rem]";
const rowClass = cn(
  "row-interactive flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-start wrap-anywhere",
  ICON_INSET,
);

/** A row's trailing mark, with a spinner in its place while the row's request runs. */
function Trailing({ busy, children }: { busy: boolean; children?: ReactNode }) {
  return (
    <span className="grid size-5 shrink-0 *:[grid-area:1/1]">
      <span className={cn("grid place-items-center", fadeHidden(busy))}>{children}</span>
      {busy && <Spinner className="animate-fade-in text-text-2" label={t("common.loading")} />}
    </span>
  );
}

function ExternalRow({ href, title, external }: { href: string; title: string; external?: boolean }) {
  return (
    <a href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})} className={rowClass}>
      <CalendarPlus className="size-5 shrink-0 text-link" aria-hidden />
      <span className="min-w-0 flex-1 text-body text-text">{title}</span>
      <RowChevron />
    </a>
  );
}

function ModePicker({ value, pending, disabled, onChange }: { value: Mode; pending: Mode | null; disabled: boolean; onChange: (mode: Mode) => void }) {
  return (
    <div role="radiogroup" onKeyDown={radioNavigation} aria-label={t("calendar.subscription.include.label")} className="grouped-separators">
      {MODES.map(({ value: mode, icon: Icon, label }) => (
        <button
          key={mode}
          type="button"
          role="radio"
          aria-checked={mode === value}
          tabIndex={mode === value ? 0 : -1}
          disabled={disabled}
          onClick={() => mode !== value && onChange(mode)}
          className={cn(rowClass, "disabled:opacity-50")}
        >
          <Icon className="size-5 shrink-0 text-link" aria-hidden />
          <span className="min-w-0 flex-1 text-body text-text">{t(label)}</span>
          <Trailing busy={mode === pending}>
            <Check
              className={cn("size-5 text-link transition-[opacity,scale,visibility] duration-200 ease-spring", mode !== value && "invisible scale-50 opacity-0 duration-150 ease-in")}
              aria-hidden
            />
          </Trailing>
        </button>
      ))}
    </div>
  );
}

function NewLink({ rawToken }: { rawToken: string }) {
  const url = feedUrl(rawToken);
  // A check beside Copy for a moment confirms the copy where the tap was.
  const [copiedAt, setCopiedAt] = useState(0);
  useEffect(() => {
    if (!copiedAt) return;
    const timer = window.setTimeout(() => setCopiedAt(0), 1500);
    return () => window.clearTimeout(timer);
  }, [copiedAt]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedAt(Date.now());
      toast.success(t("settings.accessibility.copied"));
    } catch {
      toast.error(t("web.copy.failed"));
    }
  };
  return (
    <>
      <ListSection header={t("web.calendarSync.created.header")} footer={t("web.calendarSync.created.footer")}>
        <div className="px-4 py-3">
          <code data-testid="calendar-feed-url" className="block text-footnote break-all text-text select-all">
            {url}
          </code>
        </div>
        <ListRow
          icon={Copy}
          title={t("calendar.subscription.copy_link.button")}
          onClick={copy}
          trailing={<Check className={cn("size-5 shrink-0 text-success transition-[opacity,scale] duration-200 ease-spring", !copiedAt && "scale-50 opacity-0 duration-150 ease-in")} aria-hidden />}
        />
      </ListSection>
      <ListSection footer={t("calendar.subscription.fallback.description")}>
        <ExternalRow href={webcalFeedUrl(rawToken)} title={t("web.calendarSync.addApple")} />
        <ExternalRow external href={googleCalendarUrl(rawToken)} title={t("web.calendarSync.addGoogle")} />
        <ExternalRow external href={outlookComUrl(rawToken)} title={t("web.calendarSync.addOutlook")} />
        <ExternalRow external href={outlookWorkUrl(rawToken)} title={t("web.calendarSync.addOutlookWork")} />
      </ListSection>
    </>
  );
}

export function CalendarSync() {
  const status = useQuery(api.calendarSubscriptions.get, {});
  const create = useMutation(api.calendarSubscriptions.create);
  const rotate = useMutation(api.calendarSubscriptions.rotate);
  const setContentMode = useMutation(api.calendarSubscriptions.setContentMode);
  const disable = useMutation(api.calendarSubscriptions.disable);

  const [setupMode, setSetupMode] = useState<Mode>("shifts_and_events");
  const [revealed, setRevealed] = useState<RevealedLink | null>(null);
  /** The request that runs, named by the row that started it, so that row shows the spinner. */
  const [pending, setPending] = useState<Mode | "create" | "rotate" | "stop" | null>(null);
  const busy = pending !== null;
  const [error, setError] = useState<string | null>(null);

  /** Runs one request at a time, like the iOS screen, and shows a failure in the banner. */
  const run = async (row: NonNullable<typeof pending>, action: () => Promise<void>) => {
    if (busy) return;
    setPending(row);
    setError(null);
    try {
      await action();
    } catch (failure) {
      setError(calendarError(failure));
    } finally {
      setPending(null);
    }
  };

  const reveal = (created: { id: string; raw_token: string }) => setRevealed({ id: created.id, rawToken: created.raw_token });
  const isActive = status?.is_active === true;
  const mode = (isActive ? status.content_mode : null) ?? setupMode;
  // A link rotated or switched off elsewhere is no longer the one this screen holds.
  const shown = revealed !== null && isActive && status.id === revealed.id ? revealed : null;

  const changeMode = (next: Mode) => {
    if (!isActive) {
      setSetupMode(next);
      return;
    }
    void run(next, async () => void (await setContentMode({ content_mode: next })));
  };

  const rotateLink = async () => {
    const confirmed = await confirm({
      title: t("web.calendarSync.rotate.title"),
      message: t("web.calendarSync.rotate.message"),
      confirmLabel: t("calendar.subscription.rotate.button"),
      destructive: true,
    });
    if (confirmed) void run("rotate", async () => reveal(await rotate({})));
  };

  const stopSyncing = async () => {
    const confirmed = await confirm({
      title: t("calendar.subscription.disable.title"),
      message: t("calendar.subscription.disable.message"),
      confirmLabel: t("calendar.subscription.disable.button"),
      destructive: true,
    });
    if (!confirmed) return;
    void run("stop", async () => {
      await disable({});
      setRevealed(null);
    });
  };

  // The status arrives over the live connection, which reports no error; a long wait stands for one.
  const [attempt, setAttempt] = useState(0);
  const loadFailed = useAfter(status === undefined, LOAD_FAILED_MS, attempt);
  // Try again nudges the socket and shows the spinner for another wait.
  const retryLoad = () => {
    retryConnection();
    setAttempt((n) => n + 1);
  };

  let state: "failed" | "loading" | "ready";
  let body: ReactNode;
  if (status === undefined && loadFailed) {
    state = "failed";
    body = (
      <ListSection footer={t("common.error.loadFailed")}>
        <ListRow icon={RefreshCw} title={t("common.retry")} onClick={retryLoad} />
      </ListSection>
    );
  } else if (status === undefined) {
    state = "loading";
    body = (
      <div className="flex items-center gap-3 rounded-lg bg-surface px-4 py-3 text-text-2" role="status">
        <Spinner />
        <span>{t("calendar.subscription.loading")}</span>
      </div>
    );
  } else {
    state = "ready";
    const pendingMode = pending === null || pending === "create" || pending === "rotate" || pending === "stop" ? null : pending;
    // Rows and sections fold in and out as the link is made, shown, replaced or switched off.
    body = (
      <>
        <AutoHeight>
          <ListSection
            header={t("calendar.subscription.include.label")}
            footer={
              <FadeText id={isActive ? "active" : "inactive"}>
                {t(isActive ? "calendar.subscription.active.description" : "calendar.subscription.inactive.description")}
              </FadeText>
            }
          >
            <ModePicker value={mode} pending={pendingMode} disabled={busy} onChange={changeMode} />
          </ListSection>
        </AutoHeight>

        <Collapse open={shown !== null} className="flow-root">
          <SwapContent>{shown && <NewLink rawToken={shown.rawToken} />}</SwapContent>
        </Collapse>

        {/* The section's footer is drawn here so it can fold away with the row it explains. */}
        <div className="mb-6">
          <ListSection className="mb-0">
            <Collapse open={isActive && !shown} className={cn(ICON_INSET, "*:rounded-[inherit]")}>
              {isActive && (
                <ListRow
                  icon={Link}
                  iconClassName="text-text-2"
                  title={t("web.calendarSync.currentLink.suffix", status.token_suffix ?? "")}
                  subtitle={
                    status.last_used_at
                      ? t("web.calendarSync.currentLink.lastUsed", lastUsed(status.last_used_at))
                      : t("web.calendarSync.currentLink.neverUsed")
                  }
                />
              )}
            </Collapse>
            <Collapse open={isActive} className={cn(ICON_INSET, "*:rounded-[inherit]")}>
              <SwapContent className="*:rounded-[inherit]">
                <ListRow
                  icon={RefreshCw}
                  title={t("calendar.subscription.rotate.button")}
                  onClick={rotateLink}
                  disabled={busy}
                  trailing={<Trailing busy={pending === "rotate"} />}
                />
              </SwapContent>
            </Collapse>
            <Collapse open={!isActive} className={cn(ICON_INSET, "*:rounded-[inherit]")}>
              <SwapContent className="*:rounded-[inherit]">
                <ListRow
                  icon={CalendarPlus}
                  title={t("calendar.subscription.setup.button")}
                  onClick={() => void run("create", async () => reveal(await create({ content_mode: setupMode })))}
                  disabled={busy}
                  trailing={<Trailing busy={pending === "create"} />}
                />
              </SwapContent>
            </Collapse>
          </ListSection>
          <Collapse open={isActive && !shown}>
            <p className="px-4 pt-1.5 text-footnote text-text-3">{t("web.calendarSync.currentLink.hidden")}</p>
          </Collapse>
        </div>

        <Collapse open={isActive} className="flow-root">
          <SwapContent>
            <ListSection>
              <ListRow
                destructive
                icon={CircleStop}
                title={t("calendar.subscription.disable.button")}
                onClick={stopSyncing}
                disabled={busy}
                trailing={<Trailing busy={pending === "stop"} />}
              />
            </ListSection>
          </SwapContent>
        </Collapse>
      </>
    );
  }

  return (
    <Page width="content">
      <PageHeader title={t("calendar.subscription.title")} back={{ to: "/settings" }} />
      <Collapse open={error !== null}>
        <div className="pb-6">
          <ErrorBanner onDismiss={() => setError(null)}>{error}</ErrorBanner>
        </div>
      </Collapse>
      <Swap id={state}>
        <SwapContent>{body}</SwapContent>
      </Swap>
    </Page>
  );
}

const lastUsed = (iso: string) => new Intl.DateTimeFormat(currentLocale(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
