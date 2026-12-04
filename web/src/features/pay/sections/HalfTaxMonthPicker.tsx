import { t } from "@/i18n";
import { SegmentedControl } from "@/ui/SegmentedControl";

type Choice = "off" | "11" | "12";

const toChoice = (month: number | null): Choice => (month === 11 ? "11" : month === 12 ? "12" : "off");

/** Off, November or December (HalfTaxMonthPicker in PayChoiceControls.swift). */
export function HalfTaxMonthPicker({ value, onChange }: { value: number | null; onChange: (value: number | null) => void }) {
  return (
    <div className="flex flex-col gap-2 px-4 py-3">
      <span className="text-body text-text" aria-hidden>
        {t("settings.pay.global.halfTaxMonth")}
      </span>
      <SegmentedControl<Choice>
        aria-label={t("settings.pay.global.halfTaxMonth")}
        value={toChoice(value)}
        onValueChange={(choice) => onChange(choice === "off" ? null : Number(choice))}
        options={[
          { value: "off", label: t("settings.pay.global.halfTaxMonthOff") },
          { value: "11", label: t("settings.pay.global.halfTaxMonthNovember") },
          { value: "12", label: t("settings.pay.global.halfTaxMonthDecember") },
        ]}
      />
    </div>
  );
}
