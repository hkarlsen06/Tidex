import { useState } from "react";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { currencyOption, type WageTier } from "@/ui/currency";
import { TimeField } from "@/ui/DateTimeField";
import { NumberField } from "@/ui/Field";
import { ListSection, ToggleRow } from "@/ui/List";
import { Sheet } from "@/ui/Sheet";
import { draftCombination, isAddsOnTop, isAgreement, newSupplementDraft, setDraftCombination, settingAddsOnTop } from "../model/supplements";
import type { SupplementRuleDraft } from "../model/types";
import { RangeInput } from "../RangeInput";
import { Chip, DayPicker, Group, useOpenGeneration } from "./controls";

const FIXED_QUICK_VALUES: Record<WageTier, number[]> = {
  high: [22, 45, 55, 110, 115],
  medium: [2, 5, 10, 15, 20],
  low: [10, 25, 50, 75, 100],
  veryLow: [100, 250, 500, 750, 1000],
  ultraLow: [1000, 2500, 5000, 7500, 10000],
};
const FIXED_MAX: Record<WageTier, number> = { high: 200, medium: 50, low: 500, veryLow: 2000, ultraLow: 20000 };
const PERCENT_QUICK_VALUES = [25, 50, 100, 150];
const PERCENT_MAX = 200;

const valueRange = (type: SupplementRuleDraft["type"], tier: WageTier) => ({ min: 1, max: type === "fixed" ? FIXED_MAX[tier] : PERCENT_MAX });

export type SupplementRuleEditorSheetProps = {
  open: boolean;
  /** The rule being edited; null adds a new one. */
  rule: SupplementRuleDraft | null;
  currency: string;
  onSave: (rule: SupplementRuleDraft) => void;
  onCancel: () => void;
};

/** Port of SupplementRuleEditor.swift: days, time, type and value of one custom supplement. */
export function SupplementRuleEditorSheet(props: SupplementRuleEditorSheetProps) {
  const generation = useOpenGeneration(props.open);
  return <Editor key={generation} {...props} />;
}

function Editor({ open, rule, currency, onSave, onCancel }: SupplementRuleEditorSheetProps) {
  const [draft, setDraft] = useState<SupplementRuleDraft>(() => rule ?? newSupplementDraft());
  // The amount text can be empty while typing, which the draft's number cannot say.
  const [amount, setAmount] = useState<number | null>(draft.value);
  const { value: symbol, tier } = currencyOption(currency);
  const hourSuffix = `${symbol}${t("common.perHour.short")}`;
  const range = valueRange(draft.type, tier);
  const quickValues = draft.type === "fixed" ? FIXED_QUICK_VALUES[tier] : PERCENT_QUICK_VALUES;
  const combination = draftCombination(draft);
  const canSave = draft.days.length > 0 && draft.fromTime !== "" && draft.toTime !== "" && amount !== null && amount > 0;
  const patch = (next: Partial<SupplementRuleDraft>) => setDraft((d) => ({ ...d, ...next }));
  const clampAmount = (n: number) => Math.round(Math.min(Math.max(n, range.min), range.max) * 100) / 100;
  const setType = (type: SupplementRuleDraft["type"]) => {
    patch({ type });
    // A value that fits one type's range can be far outside the other's.
    const next = valueRange(type, tier);
    setAmount((a) => (a !== null && a > next.max ? next.max : a));
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onCancel()}
      title={t(rule ? "onboarding.supplements.editRule" : "onboarding.supplements.addRule")}
      footer={
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
          <Button className="flex-1" disabled={!canSave} onClick={() => onSave({ ...draft, value: amount ?? draft.value })}>
            {t("onboarding.supplements.save")}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-6 pt-2">
        <Group title={t("onboarding.supplements.daysLabel")}>
          <DayPicker days={draft.days} onChange={(days) => patch({ days })} />
          <div className="flex flex-wrap gap-2">
            <Chip selected={false} onClick={() => patch({ days: [1, 2, 3, 4, 5] })}>
              {t("onboarding.supplements.weekdays")}
            </Chip>
            <Chip selected={false} onClick={() => patch({ days: [6, 7] })}>
              {t("onboarding.supplements.weekend")}
            </Chip>
            <Chip selected={false} onClick={() => patch({ days: [1, 2, 3, 4, 5, 6, 7] })}>
              {t("onboarding.supplements.allDays")}
            </Chip>
          </div>
        </Group>

        <Group title={t("onboarding.supplements.timeLabel")}>
          <div className="grid grid-cols-2 gap-3">
            <TimeField label={t("onboarding.supplements.from")} value={draft.fromTime || null} onValueChange={(v) => patch({ fromTime: v ?? "" })} />
            <TimeField label={t("onboarding.supplements.to")} value={draft.toTime || null} onValueChange={(v) => patch({ toTime: v ?? "" })} />
          </div>
        </Group>

        <Group title={t("onboarding.supplements.typeLabel")}>
          <div className="grid grid-cols-2 gap-3">
            <TypeButton selected={draft.type === "fixed"} title={t("onboarding.supplements.fixedRate")} subtitle={hourSuffix} onClick={() => setType("fixed")} />
            <TypeButton selected={draft.type === "percent"} title={t("onboarding.supplements.percentRate")} subtitle="%" onClick={() => setType("percent")} />
          </div>
        </Group>

        <Group title={t("onboarding.supplements.valueLabel")}>
          <div className={cn("grid gap-2", quickValues.length === 5 ? "grid-cols-5" : "grid-cols-4")}>
            {quickValues.map((value) => (
              <Chip key={value} selected={amount === value} onClick={() => setAmount(value)}>
                {draft.type === "fixed" ? `+${value}` : `${value}%`}
              </Chip>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <NumberField
              label={t("onboarding.supplements.valueLabel")}
              hideLabel
              value={amount}
              onValueChange={setAmount}
              onBlur={() => setAmount((a) => (a === null ? draft.value : clampAmount(a)))}
              className="w-36"
              trailing={<span className="shrink-0 text-text-2">{draft.type === "fixed" ? hourSuffix : "%"}</span>}
            />
            <RangeInput
              aria-label={t("onboarding.supplements.valueLabel")}
              aria-valuetext={`${Math.min(Math.max(amount ?? range.min, range.min), range.max)} ${draft.type === "fixed" ? hourSuffix : "%"}`}
              min={range.min}
              max={range.max}
              step={1}
              value={Math.min(Math.max(amount ?? range.min, range.min), range.max)}
              onChange={(e) => setAmount(Number(e.target.value))}
              className="w-auto min-w-40 flex-1"
            />
          </div>
        </Group>

        {!isAgreement(combination) && (
          <ListSection footer={t("supplements.addOnTop.footnote")} className="mb-0">
            <ToggleRow
              title={t("supplements.addOnTop.label")}
              checked={isAddsOnTop(combination)}
              onCheckedChange={(on) => setDraft((d) => setDraftCombination(d, settingAddsOnTop(draftCombination(d), on)))}
            />
          </ListSection>
        )}
      </div>
    </Sheet>
  );
}

function TypeButton({ selected, title, subtitle, onClick }: { selected: boolean; title: string; subtitle: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "flex min-h-16 flex-col items-center justify-center gap-0.5 rounded-xl border bg-surface-2 px-3 py-2 transition-colors",
        selected ? "border-2 border-brand bg-brand/10" : "border-border",
      )}
    >
      <span className={cn("text-subheadline", selected ? "font-semibold text-text" : "text-text-2")}>{title}</span>
      <span className="text-caption text-text-3">{subtitle}</span>
    </button>
  );
}
