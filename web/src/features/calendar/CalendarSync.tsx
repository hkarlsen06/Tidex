import { api } from "@convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { Briefcase, Calendar, CalendarClock, CalendarPlus, Check, ChevronRight, CircleStop, Copy, Link, RefreshCw } from "lucide-react";
import { type ReactNode, useState } from "react";
import { retryConnection, useAfter } from "@/data/connection";
import { errorCode, errorMessage } from "@/data/errors";
import { currentLocale, type MessageKey, t } from "@/i18n";
import { confirm, ErrorBanner, ListRow, ListSection, Page, PageHeader, Spinner, toast } from "@/ui";
import { cn } from "@/ui/cn";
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
const rowClass =
  "flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-start [--row-text-inset:3rem] transition-colors hover:bg-surface-2/60 active:bg-surface-2 focus-visible:-outline-offset-2";

function ExternalRow({ href, title, external }: { href: string; title: string; external?: boolean }) {
  return (
    <a href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})} className={rowClass}>
      <CalendarPlus className="size-5 shrink-0 text-link" aria-hidden />
      <span className="min-w-0 flex-1 text-body text-text">{title}</span>
      <ChevronRight className="size-4 shrink-0 text-text-3 rtl:-scale-x-100" aria-hidden />
    </a>
  );
}

function ModePicker({ value, disabled, onChange }: { value: Mode; disabled: boolean; onChange: (mode: Mode) => void }) {
  return (
    <div role="radiogroup" aria-label={t("calendar.subscription.include.label")} className="grouped-separators">
      {MODES.map(({ value: mode, icon: Icon, label }) => (
        <button
          key={mode}
          type="button"
          role="radio"
          aria-checked={mode === value}
          disabled={disabled}
          onClick={() => mode !== value && onChange(mode)}
          className={cn(rowClass, "disabled:opacity-50")}
        >
          <Icon className="size-5 shrink-0 text-link" aria-hidden />
          <span className="min-w-0 flex-1 text-body text-text">{t(label)}</span>
          {mode === value && <Check className="size-5 shrink-0 text-link" aria-hidden />}
        </button>
      ))}
    </div>
  );
}

function NewLink({ rawToken }: { rawToken: string }) {
  const url = feedUrl(rawToken);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success(t("settings.accessibility.copied"));
    } catch {
      toast.error(t("common.error.generic"));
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
        <ListRow icon={Copy} title={t("calendar.subscription.copy_link.button")} onClick={copy} />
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Runs one request at a time, like the iOS screen, and shows a failure in the banner. */
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (failure) {
      setError(calendarError(failure));
    } finally {
      setBusy(false);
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
    void run(async () => void (await setContentMode({ content_mode: next })));
  };

  const rotateLink = async () => {
    const confirmed = await confirm({
      title: t("web.calendarSync.rotate.title"),
      message: t("web.calendarSync.rotate.message"),
      confirmLabel: t("calendar.subscription.rotate.button"),
      destructive: true,
    });
    if (confirmed) void run(async () => reveal(await rotate({})));
  };

  const stopSyncing = async () => {
    const confirmed = await confirm({
      title: t("calendar.subscription.disable.title"),
      message: t("calendar.subscription.disable.message"),
      confirmLabel: t("calendar.subscription.disable.button"),
      destructive: true,
    });
    if (!confirmed) return;
    void run(async () => {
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

  let body: ReactNode;
  if (status === undefined && loadFailed) {
    body = (
      <ListSection footer={t("common.error.loadFailed")}>
        <ListRow icon={RefreshCw} title={t("common.retry")} onClick={retryLoad} />
      </ListSection>
    );
  } else if (status === undefined) {
    body = (
      <div className="flex items-center gap-3 rounded-lg bg-surface px-4 py-3 text-text-2" role="status">
        <Spinner />
        <span>{t("calendar.subscription.loading")}</span>
      </div>
    );
  } else {
    body = (
      <>
        <ListSection
          header={t("calendar.subscription.include.label")}
          footer={t(isActive ? "calendar.subscription.active.description" : "calendar.subscription.inactive.description")}
        >
          <ModePicker value={mode} disabled={busy} onChange={changeMode} />
        </ListSection>

        {shown && <NewLink rawToken={shown.rawToken} />}

        <ListSection footer={isActive && !shown ? t("web.calendarSync.currentLink.hidden") : undefined}>
          {isActive ? (
            <>
              {!shown && (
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
              <ListRow icon={RefreshCw} title={t("calendar.subscription.rotate.button")} onClick={rotateLink} disabled={busy} />
            </>
          ) : (
            <ListRow
              icon={CalendarPlus}
              title={t("calendar.subscription.setup.button")}
              onClick={() => void run(async () => reveal(await create({ content_mode: setupMode })))}
              disabled={busy}
            />
          )}
        </ListSection>

        {isActive && (
          <ListSection>
            <ListRow destructive icon={CircleStop} title={t("calendar.subscription.disable.button")} onClick={stopSyncing} disabled={busy} />
          </ListSection>
        )}
      </>
    );
  }

  return (
    <Page width="content">
      <PageHeader title={t("calendar.subscription.title")} back={{ to: "/settings" }} actions={busy ? <Spinner label={t("common.loading")} /> : undefined} />
      {error && <ErrorBanner className="mb-6" onDismiss={() => setError(null)}>{error}</ErrorBanner>}
      {body}
    </Page>
  );
}

const lastUsed = (iso: string) => new Intl.DateTimeFormat(currentLocale(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
