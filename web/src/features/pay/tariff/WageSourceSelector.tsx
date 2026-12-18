import { Building2, type LucideIcon, SlidersHorizontal } from "lucide-react";
import type { ReactNode } from "react";
import { t } from "@/i18n";
import { cn } from "@/ui";
import { Collapse } from "@/ui/Collapse";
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
  /** A saved snapshot's table rate, kept until the user picks a rate from the agreement. */
  savedTariffRate: number | null;
  /** The editable hourly wage under the level list, on an agreement once a rate is known. */
  agreementWage?: ReactNode;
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
  agreementWage,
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
      {/* Switching source folds one input away as the other opens under it. */}
      <Collapse open={!!footer} gap={16}>
        {footer}
      </Collapse>
      <Collapse open={showTariff && levels.length > 0} gap={16}>
        <TariffCategorySelector version={tariffVersion} levels={levels} level={wageLevel} onChange={onWageLevelChange} />
      </Collapse>
      <Collapse open={showTariff && !!agreementWage} gap={16}>
        {agreementWage}
      </Collapse>
      <Collapse open={!showTariff} gap={16}>
        <RateSlider value={customWage} onChange={onCustomWageChange} currency={currency} />
      </Collapse>
      <Collapse open={!!details} gap={16}>
        {details}
      </Collapse>
    </div>
  );
}


function SourceTile({ icon: Icon, title, selected, onSelect }: { icon: LucideIcon; title: string; selected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        // The inset shadow leaves space for the keyboard focus ring outside the selection.
        "press-control flex min-h-18 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-2.5 py-2.5 wrap-anywhere",
        selected ? "bg-brand/8 shadow-[inset_0_0_0_2px_var(--tx-link)]" : "bg-surface-2 hover:shadow-[inset_0_0_0_1px_var(--tx-border)]",
      )}
    >
      <Icon className={cn("size-5 transition-colors", selected ? "text-link" : "text-text-3")} aria-hidden />
      <span className={cn("text-subheadline", selected ? "font-semibold text-text" : "font-medium text-text-2")}>{title}</span>
    </button>
  );
}
