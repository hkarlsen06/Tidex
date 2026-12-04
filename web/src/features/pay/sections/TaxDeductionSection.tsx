import { Check } from "lucide-react";
import { currentLocale, t } from "@/i18n";
import { NumberField } from "@/ui/Field";
import { Toggle } from "@/ui/List";
import { Chip } from "./controls";

const QUICK_PERCENTAGES = [0, 20, 22, 25, 30];
const MAX_SLIDER = 50;
const MAX_ENTRY = 100;

export type TaxDeductionSectionProps = {
  enabled: boolean;
  percentage: number;
  onChange: (patch: { enabled?: boolean; percentage?: number }) => void;
};

/** Port of TaxDeductionSection.swift: a flat tax percentage with quick values, a slider and typed entry. */
export function TaxDeductionSection({ enabled, percentage, onChange }: TaxDeductionSectionProps) {
  const shown = new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: 1 }).format(percentage);
  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-headline text-text">{t("settings.pay.editor.taxTitle")}</h2>
        <Toggle checked={enabled} onCheckedChange={(next) => onChange({ enabled: next })} aria-label={t("settings.pay.editor.taxTitle")} />
      </div>
      <p className="-mt-2 text-footnote text-text-2">{t("settings.pay.editor.taxDescription")}</p>

      {enabled && (
        <>
          <div className="flex flex-col gap-2">
            <span className="text-subheadline font-medium text-text-2">{t("settings.pay.editor.taxPercentage")}</span>
            <div className="flex flex-wrap gap-2">
              {QUICK_PERCENTAGES.map((value) => (
                <Chip key={value} selected={percentage === value} onClick={() => onChange({ percentage: value })} className="min-w-16 flex-1">
                  {percentage === value && <Check className="size-3.5" aria-hidden />}
                  {`${value}%`}
                </Chip>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-surface-2 p-3">
              <NumberField
                label={t("settings.pay.editor.taxPercentage")}
                hideLabel
                value={percentage}
                maxDecimals={1}
                onValueChange={(next) => next !== null && onChange({ percentage: Math.min(Math.max(next, 0), MAX_ENTRY) })}
                className="w-28"
                trailing={<span className="shrink-0 text-text-2" aria-hidden>%</span>}
              />
              <input
                type="range"
                aria-label={t("settings.accessibility.taxPercentageSlider")}
                aria-valuetext={`${shown}%`}
                min={0}
                max={MAX_SLIDER}
                step={1}
                value={Math.min(percentage, MAX_SLIDER)}
                onChange={(e) => onChange({ percentage: Number(e.target.value) })}
                className="h-11 min-w-40 flex-1 accent-brand"
              />
            </div>
          </div>
          <p className="text-footnote text-text-2">{t("settings.pay.editor.taxFlatRateHint")}</p>
        </>
      )}

      <p className="text-footnote text-text-2">{t("settings.pay.review.dateExplanation")}</p>
    </section>
  );
}
