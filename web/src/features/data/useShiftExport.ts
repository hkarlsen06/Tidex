import { useCallback, useRef, useState } from "react";
import { pendingWrites } from "@/data/writes";
import { errorMessage } from "@/data/errors";
import { useJobs, useRecurringShifts, useShifts, useWageSnapshots } from "@/data/reads";
import { useUserSettings } from "@/data/settings";
import { useViewer } from "@/data/viewer";
import { currentLocale } from "@/i18n";
import { buildCsv } from "./csv";
import { type DateRange, exportFilename, isValidRange } from "./period";
import { buildShiftReport } from "./report";

export type ExportFormat = "pdf" | "csv";

type State = {
  busy: ExportFormat | null;
  /** Waiting for the user's own pending writes to land, the web's counterpart of iOS syncing first. */
  syncing: boolean;
  error: string | null;
  /** The last export, offered through the Share row. */
  ready: File | null;
};

/**
 * Builds the CSV or PDF of the live data and keeps it for the Share row; `run` also returns it.
 * `jobId` keeps the file to one job, for Stats with its job filter on.
 */
export function useShiftExport(range: DateRange | null, jobId: string | null = null) {
  const viewer = useViewer();
  const settings = useUserSettings();
  const jobs = useJobs();
  const shifts = useShifts();
  const recurring = useRecurringShifts();
  const snapshots = useWageSnapshots();
  const [state, setState] = useState<State>({ busy: null, syncing: false, error: null, ready: null });

  // Read after the pending writes settle, so the export sees what the user just saved.
  const latest = useRef({ settings, jobs, shifts, recurring, snapshots });
  latest.current = { settings, jobs, shifts, recurring, snapshots };

  const loaded = settings !== undefined && jobs != null && shifts != null && recurring != null && snapshots != null;
  const canExport = loaded && range !== null && isValidRange(range) && state.busy === null;

  const run = useCallback(
    async (format: ExportFormat): Promise<File | null> => {
      if (range === null || !isValidRange(range)) return null;
      setState({ busy: format, syncing: true, error: null, ready: null });
      try {
        await pendingWrites();
        // One turn for the live queries to deliver what the writes changed.
        await new Promise((resolve) => setTimeout(resolve, 0));
        setState((s) => ({ ...s, syncing: false }));

        const data = latest.current;
        if (data.settings === undefined || !data.jobs || !data.shifts || !data.recurring || !data.snapshots) {
          throw new Error("data not loaded");
        }
        const now = new Date();
        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const locale = currentLocale();
        const report = buildShiftReport(
          { settings: data.settings, jobs: data.jobs, shifts: data.shifts, recurring: data.recurring, snapshots: data.snapshots },
          range,
          now,
          timeZone,
          jobId,
        );

        const name = exportFilename(range, format, locale, viewer.displayName);
        let file: File;
        if (format === "csv") {
          file = new File([buildCsv(report, locale)], name, { type: "text/csv;charset=utf-8" });
        } else {
          const [{ buildPdf }, { loadLogo, loadPdfFonts }] = await Promise.all([import("./pdf"), import("./assets")]);
          const [fonts, logo] = await Promise.all([loadPdfFonts(), loadLogo()]);
          const blob = await buildPdf({
            report,
            range,
            locale,
            userName: viewer.displayName.trim(),
            userContact: (viewer.email ?? "").trim(),
            fonts,
            logo,
          });
          file = new File([blob], name, { type: "application/pdf" });
        }
        setState({ busy: null, syncing: false, error: null, ready: file });
        return file;
      } catch (error) {
        setState({ busy: null, syncing: false, error: errorMessage(error, format === "csv" ? "data.export.error.csvFailed" : "data.export.error.pdfFailed"), ready: null });
        return null;
      }
    },
    [range, jobId, viewer],
  );

  const clearError = useCallback(() => setState((s) => ({ ...s, error: null })), []);
  return { ...state, canExport, loaded, run, clearError };
}
