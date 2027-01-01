import { Check } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { currentLocale, t } from "@/i18n";
import { Collapse } from "@/ui/Collapse";
import { NumberField } from "@/ui/Field";
import { fade, spring } from "@/ui/motion";
import { Toggle } from "@/ui/List";
import { Slider } from "@/ui/Slider";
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
      <div className="label-inset-lg flex items-center justify-between gap-4">
        <h2 className="text-headline text-text">{t("settings.pay.editor.taxTitle")}</h2>
        <Toggle checked={enabled} onCheckedChange={(next) => onChange({ enabled: next })} aria-label={t("settings.pay.editor.taxTitle")} />
      </div>
      <p className="label-inset-lg -mt-2 text-footnote text-text-2">{t("settings.pay.editor.taxDescription")}</p>

      <Collapse open={enabled} gap={16}>
        <div className="flex flex-col gap-4">
          <div className="@container flex flex-col gap-2">
            <span className="label-inset-lg text-subheadline font-medium text-text-2">{t("settings.pay.editor.taxPercentage")}</span>
            <div className="grid grid-cols-5 gap-1 @[21rem]:gap-2">
              {QUICK_PERCENTAGES.map((value) => (
                <Chip key={value} selected={percentage === value} onClick={() => onChange({ percentage: value })}>
                  <AnimatePresence initial={false}>{percentage === value && <ChipCheck key="check" />}</AnimatePresence>
                  {`${value}%`}
                </Chip>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <NumberField
                label={t("settings.pay.editor.taxPercentage")}
                hideLabel
                value={percentage}
                maxDecimals={1}
                onValueChange={(next) => next !== null && onChange({ percentage: Math.min(Math.max(next, 0), MAX_ENTRY) })}
                className="w-28"
                trailing={<span className="shrink-0 text-text-2" aria-hidden>%</span>}
              />
              <Slider
                aria-label={t("settings.accessibility.taxPercentageSlider")}
                aria-valuetext={`${shown}%`}
                min={0}
                max={MAX_SLIDER}
                step={1}
                value={Math.min(percentage, MAX_SLIDER)}
                onChange={(e) => onChange({ percentage: Number(e.target.value) })}
                className="w-auto min-w-40 flex-1"
              />
            </div>
          </div>
          <p className="label-inset-lg text-footnote text-text-2">{t("settings.pay.editor.taxFlatRateHint")}</p>
        </div>
      </Collapse>

      <p className="label-inset-lg text-footnote text-text-2">{t("settings.pay.review.dateExplanation")}</p>
    </section>
  );
}

/** Opens its own width, so the chip's label slides over to make room instead of jumping. */
function ChipCheck() {
  const size = useReducedMotion() ? { duration: 0 } : spring.size;
  // Closed, it also takes back the chip's gap.
  const closed = { width: 0, marginInlineEnd: -4, opacity: 0 };
  return (
    <motion.span
      className="hidden shrink-0 overflow-hidden @[23rem]:flex"
      initial={closed}
      animate={{ width: "auto", marginInlineEnd: 0, opacity: 1, transition: { default: size, opacity: fade.in } }}
      exit={{ ...closed, transition: { default: size, opacity: fade.out } }}
    >
      <Check className="size-3.5 shrink-0" aria-hidden />
    </motion.span>
  );
}
