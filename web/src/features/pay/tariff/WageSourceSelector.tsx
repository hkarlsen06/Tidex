import { Building2, type LucideIcon, SlidersHorizontal } from "lucide-react";
import type { ReactNode } from "react";
import { t } from "@/i18n";
import { cn, formatMoney } from "@/ui";
import type { TariffVersion } from "../model/types";
import { isNorwegian } from "./catalogue";
import { levelsOf, type TariffLevel } from "./catalogueModel";
import { RateSlider } from "./RateSlider";
import { TariffCategorySelector } from "./TariffCategorySelector";

export type WageSourceSelectorProps = {
  /** True for the agreement's rates, false for a typed wage. */
  usePreset: boolean;
  onUsePresetChange(usePreset: boolean): void;
  wageLevel: number;
  onWageLevelChange(level: number): void;
  customWage: number;
  onCustomWageChange(wage: number): void;
  currency: string;
  /** False hides the Tariff/Custom switch, for currencies other than kr. */
  showTariffOption: boolean;
  /** The version matching the editor date, once loaded. */
  tariffVersion: TariffVersion | null;
  /** A saved snapshot's rate, kept until the user picks a rate from the agreement. */
  savedTariffRate: number | null;
  /** Shown between the switch and the inputs. */
  footer?: ReactNode;
  /** Shown under the inputs. */
  details?: ReactNode;
};

/** The Tariff or Custom choice for an hourly wage, and the input for each. */
export function WageSourceSelector({
  usePreset,
  onUsePresetChange,
  wageLevel,
  onWageLevelChange,
  customWage,
  onCustomWageChange,
  currency,
  showTariffOption,
  tariffVersion,
  savedTariffRate,
  footer,
  details,
}: WageSourceSelectorProps) {
  // Offer the loaded categories, or only the saved wage until they load.
  const offered: TariffLevel[] = tariffVersion
    ? levelsOf(tariffVersion, isNorwegian())
    : savedTariffRate !== null
      ? [{ level: wageLevel, rate: savedTariffRate, label: t("settings.pay.editor.currentWage") }]
      : [];
  // The saved rate stands in for the selected level until the user picks one from the agreement.
  const levels = offered.map((l) => (l.level === wageLevel && savedTariffRate !== null ? { ...l, rate: savedTariffRate } : l));
  const showTariff = usePreset && showTariffOption;

  return (
    <div className="flex flex-col gap-4">
      <h3 className="text-subheadline font-medium text-text-2">{t("settings.pay.editor.wageSource")}</h3>
      {showTariffOption && (
        <div className="flex gap-3">
          <SourceTile icon={Building2} title={t("onboarding.wage.tariff")} selected={usePreset} onSelect={() => onUsePresetChange(true)} />
          <SourceTile icon={SlidersHorizontal} title={t("onboarding.wage.custom")} selected={!usePreset} onSelect={() => onUsePresetChange(false)} />
        </div>
      )}
      {footer}
      {showTariff ? (
        levels.length > 0 && <TariffCategorySelector version={tariffVersion} levels={levels} level={wageLevel} onChange={onWageLevelChange} />
      ) : (
        <>
          <RateSlider value={customWage} onChange={onCustomWageChange} currency={currency} />
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 rounded-md bg-brand/8 p-3">
            <span className="text-subheadline text-text-2">{t("settings.pay.editor.currentWage")}</span>
            <span className="tabular text-body font-semibold text-text" data-testid="pay-settings.hourly-wage">
              {formatWage(customWage, currency)}
            </span>
          </div>
        </>
      )}
      {details}
    </div>
  );
}

/** "kr 200,50/hr" or "$20.50/hr": the symbol on the side the currency puts it. */
const formatWage = (amount: number, currency: string) => `${formatMoney(amount, currency, { decimals: true })}${t("common.perHour.short")}`;

function SourceTile({ icon: Icon, title, selected, onSelect }: { icon: LucideIcon; title: string; selected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "flex min-h-18 flex-1 flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 transition-colors",
        selected ? "border-2 border-link bg-brand/8" : "border-border bg-surface-2",
      )}
    >
      <Icon className={cn("size-5", selected ? "text-link" : "text-text-3")} aria-hidden />
      <span className={cn("text-subheadline", selected ? "font-semibold text-text" : "font-medium text-text-2")}>{title}</span>
    </button>
  );
}
