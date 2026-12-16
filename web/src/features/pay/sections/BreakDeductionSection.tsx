import { PAY_LIMITS } from "@payroll";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { currentLocale, t } from "@/i18n";
import { cn } from "@/ui/cn";
import { Collapse } from "@/ui/Collapse";
import { Toggle } from "@/ui/List";
import { radioNavigation } from "@/ui/radioNavigation";
import { DEFAULT_BREAK_OFFSET_MINUTES } from "../model/draft";
import type { BreakMethod } from "../model/types";
import { Stepper } from "./controls";

export type BreakDeductionValue = { enabled: boolean; method: BreakMethod; thresholdHours: number; deductionMinutes: number; offsetMinutes: number | null };

export type BreakDeductionSectionProps = BreakDeductionValue & {
  onChange: (patch: Partial<BreakDeductionValue>) => void;
};

/** `none` is stored but never offered, like the iOS picker. */
const METHODS = [
  { value: "proportional", title: "settings.pay.break.method.proportional", description: "settings.pay.break.methodDesc.proportional" },
  { value: "base_only", title: "settings.pay.break.method.baseOnly", description: "settings.pay.break.methodDesc.baseOnly" },
  { value: "end_of_shift", title: "settings.pay.break.method.endOfShift", description: "settings.pay.break.methodDesc.endOfShift" },
  { value: "fixed_offset", title: "settings.pay.break.method.fixedOffset", description: "settings.pay.break.methodDesc.fixedOffset" },
] as const;

const methodTitle = (method: BreakMethod) =>
  t(method === "none" ? "settings.pay.break.method.none" : (METHODS.find((m) => m.value === method) ?? METHODS[0]).title);

function formatThreshold(hours: number): string {
  if (Number.isInteger(hours)) return t("settings.pay.break.hours", hours);
  return t("settings.pay.break.hoursDecimal", new Intl.NumberFormat(currentLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(hours));
}
const formatDeduction = (minutes: number) => t("settings.pay.break.minutes", minutes);

/** "2 hr, 30 min" in the app's language. */
function formatOffset(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const DurationFormat = (Intl as unknown as { DurationFormat?: new (locale: string, options: object) => { format(duration: object): string } }).DurationFormat;
  if (DurationFormat) return new DurationFormat(currentLocale(), { style: "short" }).format({ hours, minutes });
  const unit = (value: number, name: string) => new Intl.NumberFormat(currentLocale(), { style: "unit", unit: name, unitDisplay: "short" }).format(value);
  return [hours ? unit(hours, "hour") : null, minutes || !hours ? unit(minutes, "minute") : null].filter(Boolean).join(", ");
}

/** Port of BreakDeductionSection.swift. */
export function BreakDeductionSection({ enabled, method, thresholdHours, deductionMinutes, offsetMinutes, onChange }: BreakDeductionSectionProps) {
  const [advanced, setAdvanced] = useState(false);
  // A break method of `none` with deduction on means proportional.
  const shownMethod: BreakMethod = method === "none" ? "proportional" : method;
  const setEnabled = (next: boolean) => onChange(next && method === "none" ? { enabled: next, method: "proportional" } : { enabled: next });

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-headline text-text">{t("settings.pay.editor.breakTitle")}</h2>
        <Toggle checked={enabled} onCheckedChange={setEnabled} aria-label={t("settings.pay.editor.breakTitle")} />
      </div>
      <p className="-mt-2 text-footnote text-text-2">{t("settings.pay.editor.breakDescription")}</p>

      <Collapse open={enabled} gap={16}>
        <div className="flex flex-col gap-4">
          <p className="text-footnote tabular text-text-2">{t("settings.pay.review.breakSummary", formatDeduction(deductionMinutes), formatThreshold(thresholdHours))}</p>
          <div className="flex flex-col">
            <button
              type="button"
              aria-expanded={advanced}
              onClick={() => setAdvanced((a) => !a)}
              className="press-control flex min-h-12 items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 text-start wrap-anywhere hover:bg-text/10 active:bg-text/15"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-subheadline font-medium text-text">{t("settings.pay.editor.breakAdvanced")}</span>
                <span className="block text-caption text-text-2">{methodTitle(shownMethod)}</span>
              </span>
              <ChevronDown className={cn("size-4 shrink-0 text-text-3 transition-transform", advanced && "rotate-180")} aria-hidden />
            </button>
            <Collapse open={advanced}>
              <div className="flex flex-col gap-3 pt-3">
                <StepperField
                  label={t("settings.pay.editor.breakThreshold")}
                  text={formatThreshold(thresholdHours)}
                  value={thresholdHours}
                  min={PAY_LIMITS.breakThresholdHours.min}
                  max={PAY_LIMITS.breakThresholdHours.max}
                  step={PAY_LIMITS.breakThresholdHours.step}
                  onChange={(next) => onChange({ thresholdHours: next })}
                />
                <StepperField
                  label={t("settings.pay.editor.breakDeduction")}
                  text={formatDeduction(deductionMinutes)}
                  value={deductionMinutes}
                  min={PAY_LIMITS.breakMinutes.min}
                  max={PAY_LIMITS.breakMinutes.max}
                  step={PAY_LIMITS.breakMinutes.step}
                  onChange={(next) => onChange({ deductionMinutes: next })}
                />
                <div role="radiogroup" onKeyDown={radioNavigation} aria-label={t("settings.pay.editor.breakMethod")} className="flex flex-col gap-1">
                  <span className="text-subheadline font-medium text-text-2">{t("settings.pay.editor.breakMethod")}</span>
                  {METHODS.map((option) => {
                    const selected = shownMethod === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        tabIndex={selected ? 0 : -1}
                        onClick={() => onChange({ method: option.value })}
                        className={cn("flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-start transition-colors active:bg-brand/15", selected ? "bg-brand/10" : "hover:bg-surface-2/60")}
                      >
                        <span className="min-w-0 flex-1">
                          <span className={cn("block text-subheadline text-text", selected && "font-semibold")}>{t(option.title)}</span>
                          <span className="block text-caption text-text-2">{t(option.description)}</span>
                        </span>
                        <span aria-hidden className={cn("grid size-5 shrink-0 place-items-center rounded-full border transition-colors", selected ? "border-link" : "border-border")}>
                          <span className={cn("size-2.5 rounded-full bg-link transition-[scale,opacity]", selected ? "scale-100" : "scale-0 opacity-0")} />
                        </span>
                      </button>
                    );
                  })}
                </div>
                <Collapse open={shownMethod === "fixed_offset"}>
                  <div className="flex flex-col gap-1.5 pb-1">
                    <StepperField
                      label={t("settings.pay.editor.breakOffset")}
                      text={formatOffset(offsetMinutes ?? DEFAULT_BREAK_OFFSET_MINUTES)}
                      value={offsetMinutes ?? DEFAULT_BREAK_OFFSET_MINUTES}
                      min={PAY_LIMITS.breakOffsetMinutes.min}
                      max={PAY_LIMITS.breakOffsetMinutes.max}
                      step={PAY_LIMITS.breakOffsetMinutes.step}
                      onChange={(next) => onChange({ offsetMinutes: next })}
                    />
                    <p className="text-footnote text-text-2">{t("settings.pay.editor.breakOffsetFooter")}</p>
                  </div>
                </Collapse>
                <p className="text-footnote text-text-2">{t("settings.pay.editor.breakMethodGuidance")}</p>
              </div>
            </Collapse>
          </div>
        </div>
      </Collapse>
    </section>
  );
}

function StepperField({ label, text, value, min, max, step, onChange }: { label: string; text: string; value: number; min: number; max: number; step: number; onChange: (next: number) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-subheadline font-medium text-text-2">{label}</span>
      <div role="group" aria-label={label} className="flex items-center justify-between gap-3 rounded-lg bg-surface-2 p-1.5 ps-3">
        <span className="text-body font-medium text-text tabular" aria-live="polite">
          {text}
        </span>
        <Stepper value={value} min={min} max={max} step={step} onChange={onChange} decrementLabel={`${label}: −`} incrementLabel={`${label}: +`} />
      </div>
    </div>
  );
}
