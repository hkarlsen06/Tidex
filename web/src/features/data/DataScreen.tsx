import { Check, Download, FileText, Share, Table } from "lucide-react";
import { type ComponentProps, useState } from "react";
import { currentLocale, t } from "@/i18n";
import { cn } from "@/ui/cn";
import { Collapse } from "@/ui/Collapse";
import { DateField } from "@/ui/DateTimeField";
import { ListRow, ListSection } from "@/ui/List";
import { radioNavigation } from "@/ui/radioNavigation";
import { Spinner } from "@/ui/Spinner";
import { SettingsError, SettingsPage } from "@/features/settings/SettingsPage";
import { fadeHidden, SwapContent } from "@/features/stats/parts";
import { shareFile } from "./deliver";
import { type DateRange, isValidRange, type OpenRange, PERIOD_PRESETS, type PeriodPreset, presetFor, presetLabel, presetRange, todayOf, withEnd } from "./period";
import { type ExportFormat, useShiftExport } from "./useShiftExport";

/** DataSettingsView: the period, the two exports, and the file ready to share. */
export function DataScreen({ initialRange }: { initialRange?: DateRange }) {
  const today = todayOf(new Date());
  const locale = currentLocale();
  const [preset, setPreset] = useState<PeriodPreset>(initialRange ? presetFor(initialRange, today) : "lastMonth");
  const [custom, setCustom] = useState<OpenRange>(initialRange ?? todayRange());

  const range: DateRange | null =
    preset === "custom"
      ? custom.from && custom.to && isValidRange({ from: custom.from, to: custom.to })
        ? { from: custom.from, to: custom.to }
        : null
      : presetRange(preset, today);
  const exporter = useShiftExport(range);
  const [shareError, setShareError] = useState<string | null>(null);
  const error = exporter.error ?? shareError;
  const ready = exporter.ready;

  const dismissError = () => {
    exporter.clearError();
    setShareError(null);
  };

  return (
    <SettingsPage title={t("data.title")}>
      <SettingsError error={error} onDismiss={dismissError} />

      <ListSection header={t("data.export.periodLabel")}>
        <div role="radiogroup" aria-label={t("data.export.periodLabel")} onKeyDown={radioNavigation} className="grouped-separators tabular">
          {PERIOD_PRESETS.map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={preset === option}
              tabIndex={preset === option ? 0 : -1}
              onClick={() => setPreset(option)}
              className="row-interactive flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-start text-body wrap-anywhere text-text aria-checked:bg-brand/8"
            >
              <span className="min-w-0 flex-1">{presetLabel(option, today, locale, t("data.export.customPeriod"))}</span>
              <Check
                className={cn(
                  "size-5 shrink-0 text-link transition-[opacity,scale,visibility] duration-200 ease-spring",
                  preset !== option && "invisible scale-50 opacity-0 duration-150 ease-in",
                )}
                aria-hidden
              />
            </button>
          ))}
        </div>
        {/* The dates open under the choices, so the sections below slide down instead of jumping. */}
        <Collapse open={preset === "custom"}>
          <SwapContent className="grouped-separators">
            <DateRow label={t("data.export.fromLabel")} value={custom.from} max={custom.to ?? undefined} onValueChange={(from) => setCustom((c) => withEnd(c, "from", from))} />
            <DateRow label={t("data.export.toLabel")} value={custom.to} min={custom.from ?? undefined} onValueChange={(to) => setCustom((c) => withEnd(c, "to", to))} />
          </SwapContent>
        </Collapse>
      </ListSection>

      <ListSection footer={t("data.export.about.description")}>
        <ExportRow format="pdf" icon={FileText} title={t("data.export.pdf.title")} description={t("data.export.pdf.description")} exporter={exporter} />
        <ExportRow format="csv" icon={Table} title={t("data.export.csv.title")} description={t("data.export.csv.description")} exporter={exporter} />
      </ListSection>

      {/* A new export clears the file, so the row folds away and can't hand over the old one meanwhile. */}
      <Collapse open={ready !== null} className="flow-root">
        <SwapContent>
          {ready && (
            <ListSection header={t("data.export.readyToShare")}>
              <ListRow
                icon={Share}
                title={<ActionTitle>{t("data.export.share")}</ActionTitle>}
                subtitle={ready.name}
                onClick={() => {
                  setShareError(null);
                  shareFile(ready).catch(() => setShareError(t("data.export.error.failed")));
                }}
              />
            </ListSection>
          )}
        </SwapContent>
      </Collapse>
    </SettingsPage>
  );
}

function ExportRow({
  format,
  icon,
  title,
  description,
  exporter,
}: {
  format: ExportFormat;
  icon: typeof FileText;
  title: string;
  description: string;
  exporter: ReturnType<typeof useShiftExport>;
}) {
  const loading = exporter.busy === format;
  const syncing = loading && exporter.syncing;
  return (
    <ListRow
      icon={icon}
      title={<ActionTitle>{title}</ActionTitle>}
      subtitle={
        // Both texts share one cell and crossfade, so the row keeps the taller one's height.
        <span className="grid *:[grid-area:1/1]">
          <span className={fadeHidden(syncing)}>{description}</span>
          <span className={fadeHidden(!syncing)}>{t("data.export.syncing")}</span>
        </span>
      }
      disabled={!exporter.canExport}
      onClick={() => void exporter.run(format)}
      trailing={
        <span className="grid size-5 shrink-0 *:[grid-area:1/1]">
          <Download className={cn("size-5 text-link", fadeHidden(loading))} aria-hidden />
          {loading && <Spinner className="text-text-2" label={title} />}
        </span>
      }
    />
  );
}

/** The export and share rows are actions, set in the link colour as iOS does. */
function ActionTitle({ children }: { children: string }) {
  return <span className="font-medium text-link">{children}</span>;
}

/** A DatePicker row: the label at the start of the row and the date at its end. */
function DateRow({ label, ...field }: { label: string } & Omit<ComponentProps<typeof DateField>, "label" | "hideLabel">) {
  return (
    <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2 ps-4 pe-3">
      <span className="text-body text-text" aria-hidden>
        {label}
      </span>
      <DateField label={label} hideLabel className="ms-auto" {...field} />
    </div>
  );
}

/** What iOS starts Custom on: today, as both ends. */
function todayRange() {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const iso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return { from: iso, to: iso };
}
