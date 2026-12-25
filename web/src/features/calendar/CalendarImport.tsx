import { configuredJobIds } from "@/features/shifts/jobs";
import { api } from "@convex/_generated/api";
import { Link } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { CircleCheck, FileUp, RefreshCw } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useRef, useState } from "react";
import { newId } from "@/data/ids";
import { errorCode, errorMessage } from "@/data/errors";
import { useJobs, useRecurringShifts, useShifts, useWageSnapshots } from "@/data/reads";
import { useViewer } from "@/data/viewer";
import { PAYROLL_REVISION } from "@payroll/revision";
import { celebrateFirstShift, isFirstShiftSave } from "@/features/celebration";
import { useFunnel } from "@/features/onboarding/useFunnel";
import { formatClock } from "@/features/shifts/format";
import { FadeText, SwapContent } from "@/features/stats/parts";
import { currentLocale, t } from "@/i18n";
import { Button, buttonClass, EmptyState, ErrorBanner, ListRow, ListSection, Page, PageHeader, Select, SkeletonRows, WarningBanner } from "@/ui";
import { AutoHeight } from "@/ui/AutoHeight";
import { Collapse } from "@/ui/Collapse";
import { fade, spring } from "@/ui/motion";
import { Swap } from "@/ui/Swap";
import { type CalendarImportShift, decodeICS, shiftsFromICS } from "./ics";

/** The server takes at most this many rows in one `userShifts:insertMany`. */
const BATCH_SIZE = 200;

type ChosenFile = { name: string; shifts: CalendarImportShift[] };

function importError(error: unknown): string {
  return errorCode(error) === "job_not_available" ? t("addShift.error.jobNotAvailable") : errorMessage(error);
}

const dateLabel = (shift: CalendarImportShift) =>
  new Intl.DateTimeFormat(currentLocale(), { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(shift.start);

const timeLabel = (shift: CalendarImportShift) => `${formatClock(shift.startTime)} – ${formatClock(shift.endTime)}`;

export function CalendarImport() {
  const viewer = useViewer();
  const jobs = useJobs();
  const snapshots = useWageSnapshots();
  const shifts = useShifts();
  const patterns = useRecurringShifts();
  const insertMany = useMutation(api.userShifts.insertMany);
  const funnel = useFunnel();

  const [file, setFile] = useState<ChosenFile | null>(null);
  const [pickedJobId, setPickedJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [partial, setPartial] = useState(false);
  const [importing, setImporting] = useState(false);
  const [added, setAdded] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  // A retry after a failed batch sends the same ids, so a batch that did land is not added twice.
  const ids = useRef(new Map<string, string>());

  // Active jobs with pay set up can take shifts: JobPaySetupStatusService.configuredJobIds.
  const eligibleJobs = useMemo(() => {
    const configured = configuredJobIds(snapshots ?? []);
    return (jobs ?? []).filter((job) => job.archived_at == null && configured.has(job.id));
  }, [jobs, snapshots]);
  const job = eligibleJobs.find((j) => j.id === pickedJobId) ?? eligibleJobs.find((j) => j.is_default) ?? eligibleJobs[0] ?? null;

  const existingKeys = useMemo(
    () =>
      new Set(
        (shifts ?? []).filter((s) => s.job_id === job?.id).map((s) => `${s.shift_date} ${s.start_time.slice(0, 5)} ${s.end_time.slice(0, 5)}`),
      ),
    [shifts, job?.id],
  );
  const newShifts = useMemo(() => (file?.shifts ?? []).filter((s) => !existingKeys.has(s.id)), [file, existingKeys]);
  const duplicateCount = (file?.shifts.length ?? 0) - newShifts.length;

  const readFile = async (chosen: File) => {
    setError(null);
    setPartial(false);
    setAdded(null);
    try {
      const found = shiftsFromICS(decodeICS(await chosen.arrayBuffer()));
      if (found.length === 0) {
        setFile(null);
        setError(t("calendarImport.error.noShifts"));
      } else {
        setFile({ name: chosen.name, shifts: found });
      }
    } catch {
      setFile(null);
      setError(t("web.calendarImport.error.unreadable"));
    }
  };

  const importShifts = async () => {
    if (!job || importing) return;
    setImporting(true);
    setError(null);
    setPartial(false);
    let created = 0;
    const first = isFirstShiftSave(shifts, patterns);
    try {
      for (let from = 0; from < newShifts.length; from += BATCH_SIZE) {
        const rows = newShifts.slice(from, from + BATCH_SIZE).map((shift) => {
          const key = `${job.id} ${shift.id}`;
          if (!ids.current.has(key)) ids.current.set(key, newId());
          return { id: ids.current.get(key)!, job_id: job.id, shift_date: shift.date, start_time: shift.startTime, end_time: shift.endTime };
        });
        const results = await insertMany({ expected_user_id: viewer.id, payroll_revision: PAYROLL_REVISION, rows });
        created += results.filter((r) => r.status === "ok").length;
      }
      // Everything landed, so choosing the file again is a new import: shifts deleted since go in under new ids.
      ids.current.clear();
      if (first && created > 0) celebrateFirstShift();
      setAdded(created);
      setFile(null);
    } catch (failure) {
      setError(importError(failure));
      setPartial(created > 0);
    } finally {
      setImporting(false);
      if (created > 0) void funnel.recordShiftCreated("calendar_import", viewer.id);
    }
  };

  const title = t(file === null && added === null ? "web.calendarImport.chooseFile" : "web.calendarImport.chooseAnother");
  const pickFile = (
    <ListRow
      icon={file === null && added === null ? FileUp : RefreshCw}
      title={<FadeText id={title}>{title}</FadeText>}
      subtitle={
        file && (
          <span key={file.name} className="block animate-fade-in wrap-anywhere">
            {file.name}
          </span>
        )
      }
      onClick={() => input.current?.click()}
      disabled={importing}
    />
  );

  let state: "loading" | "noJob" | "done" | "form";
  let body;
  if (jobs === undefined || snapshots === undefined || shifts === undefined) {
    state = "loading";
    body = <SkeletonRows rows={1} variant="value" />;
  } else if (eligibleJobs.length === 0) {
    state = "noJob";
    body = <WarningBanner>{t("addShift.error.paySetupRequired")}</WarningBanner>;
  } else if (added !== null) {
    state = "done";
    body = (
      <>
        <EmptyState
          icon={CircleCheck}
          title={t("web.calendarImport.done.title")}
          message={t("web.calendarImport.done.count", added)}
          action={
            <Link to="/schedule" className={buttonClass("primary")}>
              {t("web.calendarImport.done.viewSchedule")}
            </Link>
          }
          // The check lands with a small pop as the result fades in.
          className="[&>svg]:animate-pop-in"
        />
        <ListSection>{pickFile}</ListSection>
      </>
    );
  } else {
    state = "form";
    body = (
      <>
        {/* The section's footer, drawn here so it can fold away once a file is chosen. */}
        <div className="mb-6">
          {/* The row gains the file's name as a second line; the section glides to fit it. */}
          <AutoHeight>
            <ListSection className="mb-0">{pickFile}</ListSection>
          </AutoHeight>
          <Collapse open={file === null}>
            <p className="px-4 pt-1.5 text-footnote text-text-3">{t("web.calendarImport.intro")}</p>
          </Collapse>
        </div>

        <Collapse open={file !== null}>
          <SwapContent>
            {file !== null && (
              <>
                {eligibleJobs.length > 1 && (
                  <ListSection>
                    {/* A menu Picker row, as in iOS's Form: the label at the start, the choice at the end. */}
                    <div className="flex min-h-12 items-center gap-3 py-1.5 ps-4 pe-3">
                      <span className="min-w-0 flex-1 text-body text-text" aria-hidden>
                        {t("jobs.filterTitle")}
                      </span>
                      <Select
                        label={t("jobs.filterTitle")}
                        hideLabel
                        look="compact"
                        className="min-w-0 max-w-[60%]"
                        value={job?.id ?? null}
                        onValueChange={setPickedJobId}
                        options={eligibleJobs.map((j) => ({ value: j.id, label: j.name }))}
                      />
                    </div>
                  </ListSection>
                )}
                <ListSection
                  header={t("calendarImport.shiftsHeader")}
                  footer={duplicateCount > 0 ? t("calendarImport.duplicatesSkipped", duplicateCount) : undefined}
                >
                  {newShifts.length === 0 && <p className="px-4 py-3 text-body text-text-2">{t("calendarImport.nothingNew")}</p>}
                  {/* Another job skips other duplicates, so its rows fold in and out instead of jumping. */}
                  <AnimatePresence initial={false}>
                    {newShifts.map((shift) => (
                      <motion.div
                        key={shift.id}
                        className="overflow-hidden"
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto", transition: { default: spring.size, opacity: fade.in } }}
                        exit={{ opacity: 0, height: 0, transition: { default: spring.size, opacity: fade.out } }}
                      >
                        <div className="px-4 py-2.5" data-testid="import-shift">
                          <div className="text-body font-medium text-text">{dateLabel(shift)}</div>
                          {/* One line, as on iOS: a long title truncates instead of wrapping under the time. */}
                          <div className="flex flex-wrap gap-x-2 gap-y-1 text-subheadline text-text-2">
                            <span className="shrink-0 tabular-nums">{timeLabel(shift)}</span>
                            {shift.title && <span className="line-clamp-2 min-w-0 wrap-anywhere">{shift.title}</span>}
                          </div>
                        </div>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                </ListSection>
                <Collapse open={newShifts.length > 0}>
                  <SwapContent>
                    <Button block loading={importing} disabled={!job} onClick={importShifts} className="tabular-nums">
                      {t("calendarImport.importButton", newShifts.length)}
                    </Button>
                  </SwapContent>
                </Collapse>
              </>
            )}
          </SwapContent>
        </Collapse>
      </>
    );
  }

  return (
    <Page width="content">
      <PageHeader title={t("calendarImport.title")} back={{ to: "/settings" }} />
      <Collapse open={error !== null}>
        <div className="pb-6">
          <ErrorBanner onDismiss={() => setError(null)}>
            {error}
            {partial && <p className="mt-1">{t("web.calendarImport.partial")}</p>}
          </ErrorBanner>
        </div>
      </Collapse>
      <Swap id={state}>
        <SwapContent>{body}</SwapContent>
      </Swap>
      <input
        ref={input}
        type="file"
        accept=".ics,text/calendar"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => {
          const chosen = event.target.files?.[0];
          event.target.value = "";
          if (chosen) void readFile(chosen);
        }}
      />
    </Page>
  );
}
