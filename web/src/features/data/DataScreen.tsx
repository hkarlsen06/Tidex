import { Check, Download, FileText, Share, Table } from "lucide-react";
import { type ComponentProps, useState } from "react";
import { currentLocale, t } from "@/i18n";
import { ErrorBanner } from "@/ui/Banner";
import { cn } from "@/ui/cn";
import { DateField } from "@/ui/DateTimeField";
import { ListRow, ListSection } from "@/ui/List";
import { Spinner } from "@/ui/Spinner";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { shareFile } from "./deliver";
import { type DateRange, isValidRange, PERIOD_PRESETS, type PeriodPreset, presetFor, presetLabel, presetRange, todayOf } from "./period";
import { type ExportFormat, useShiftExport } from "./useShiftExport";

/** DataSettingsView: the period, the two exports, and the file ready to share. */
export function DataScreen({ initialRange }: { initialRange?: DateRange }) {
  const today = todayOf(new Date());
  const locale = currentLocale();
  const [preset, setPreset] = useState<PeriodPreset>(initialRange ? presetFor(initialRange, today) : "lastMonth");
  const [custom, setCustom] = useState<{ from: string | null; to: string | null }>(initialRange ?? todayRange());

  const range: DateRange | null =
    preset === "custom"
      ? custom.from && custom.to && isValidRange({ from: custom.from, to: custom.to })
        ? { from: custom.from, to: custom.to }
        : null
      : presetRange(preset, today);
  const exporter = useShiftExport(range);
  const [shareError, setShareError] = useState<string | null>(null);
  const error = exporter.error ?? shareError;

  const dismissError = () => {
    exporter.clearError();
    setShareError(null);
  };

  return (
    <SettingsPage title={t("data.title")}>
      {error && (
        <ErrorBanner onDismiss={dismissError} className="mb-4">
          {error}
        </ErrorBanner>
      )}

      <ListSection header={t("data.export.periodLabel")}>
        <div role="radiogroup" aria-label={t("data.export.periodLabel")} className="[&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-separator">
          {PERIOD_PRESETS.map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={preset === option}
              onClick={() => setPreset(option)}
              className="flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-start text-body text-text transition-colors hover:bg-surface-2/60 active:bg-surface-2 focus-visible:-outline-offset-2"
            >
              <span className="min-w-0 flex-1">{presetLabel(option, today, locale, t("data.export.customPeriod"))}</span>
              <Check className={cn("size-5 shrink-0 text-link", preset !== option && "invisible")} aria-hidden />
            </button>
          ))}
        </div>
        {preset === "custom" && (
          <>
            <DateRow label={t("data.export.fromLabel")} value={custom.from} max={custom.to ?? undefined} onValueChange={(from) => setCustom((c) => ({ ...c, from }))} />
            <DateRow label={t("data.export.toLabel")} value={custom.to} min={custom.from ?? undefined} onValueChange={(to) => setCustom((c) => ({ ...c, to }))} />
          </>
        )}
      </ListSection>

      <ListSection footer={t("data.export.about.description")}>
        <ExportRow format="pdf" icon={FileText} title={t("data.export.pdf.title")} description={t("data.export.pdf.description")} exporter={exporter} />
        <ExportRow format="csv" icon={Table} title={t("data.export.csv.title")} description={t("data.export.csv.description")} exporter={exporter} />
      </ListSection>

      {exporter.ready && (
        <ListSection header={t("data.export.readyToShare")}>
          <ListRow
            icon={Share}
            title={<ActionTitle>{t("data.export.share")}</ActionTitle>}
            subtitle={exporter.ready.name}
            onClick={() => {
              const file = exporter.ready!;
              setShareError(null);
              shareFile(file).catch(() => setShareError(t("data.export.error.failed")));
            }}
          />
        </ListSection>
      )}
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
  return (
    <ListRow
      icon={icon}
      title={<ActionTitle>{title}</ActionTitle>}
      subtitle={loading && exporter.syncing ? t("data.export.syncing") : description}
      disabled={!exporter.canExport}
      onClick={() => void exporter.run(format)}
      trailing={loading ? <Spinner className="text-text-2" label={title} /> : <Download className="size-5 shrink-0 text-link" aria-hidden />}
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
    <div className="flex min-h-12 items-center gap-3 py-1.5 ps-4 pe-3">
      <span className="min-w-0 flex-1 text-body text-text" aria-hidden>
        {label}
      </span>
      <DateField label={label} hideLabel {...field} />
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
