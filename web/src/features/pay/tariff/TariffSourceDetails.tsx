import { ArrowUpRight, ChevronRight } from "lucide-react";
import { useState } from "react";
import { currentLocale, t } from "@/i18n";
import { cn } from "@/ui/cn";
import { Collapse } from "@/ui/Collapse";
import type { OvertimeConfig, TariffVersion } from "../model/types";
import { coverageNote } from "./catalogue";

/** The note, publication date and source link of an agreement version, folded away until opened. */
export function TariffSourceDetails({ version }: { version: TariffVersion }) {
  const note = coverageNote(version);
  const published = formatIsoDate(version.legal_effective_date ?? version.effective_date);
  const source = httpsUrl(version.source_url);
  const [open, setOpen] = useState(false);
  return (
    <div className="w-full" data-testid="tariff.source-details">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="press-control flex min-h-11 items-center gap-1 rounded-sm text-start text-footnote font-medium text-link hover:underline"
      >
        <ChevronRight className={cn("size-3.5 transition-transform rtl:-scale-x-100", open && "rotate-90")} aria-hidden />
        {t("tariff.aboutAgreement")}
      </button>
      <Collapse open={open}>
        <div className="flex flex-col gap-2 pt-1 pb-2">
          {note && <p className="text-footnote text-text-2">{note}</p>}
          {published && (
            <p className="text-footnote tabular text-text-2">
              {t("tariff.publishedDate")} {published}
            </p>
          )}
          {source && (
            <a href={source} target="_blank" rel="noopener noreferrer" className="press-control inline-flex min-h-11 items-center gap-1 self-start rounded-sm text-footnote font-medium text-link hover:underline">
              {t("tariff.source")}
              <ArrowUpRight className="size-3.5" aria-hidden />
            </a>
          )}
        </div>
      </Collapse>
    </div>
  );
}

/**
 * Says whether the agreement's overtime is estimated or left to the user. `automatic` wins when
 * the caller has already checked the config the way the pay engine does; otherwise an enabled
 * config with a positive weekly threshold and at least one rule counts as automatic.
 */
export function TariffCalculationCoverage({ overtime, automatic }: { overtime: OvertimeConfig; automatic?: boolean }) {
  const runs = automatic ?? (overtime.enabled && Number.isFinite(overtime.weeklyThresholdHours) && overtime.weeklyThresholdHours > 0 && overtime.rules.length > 0);
  return (
    <p className="text-footnote text-text-2" data-testid="tariff.calculation-coverage">
      {t(!runs ? "tariff.overtimeManual" : overtime.dailyThresholdHours != null ? "tariff.overtimeWeeklyAndDaily" : "tariff.overtimeWeekly")}
    </p>
  );
}

/** Only https links open, like TariffVersion.sourceURL. */
function httpsUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}

function formatIsoDate(iso: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Intl.DateTimeFormat(currentLocale(), { day: "numeric", month: "short", year: "numeric" }).format(date);
}
