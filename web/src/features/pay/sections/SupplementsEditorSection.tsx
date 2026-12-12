import { Pencil, Plus, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { currentLocale, t } from "@/i18n";
import { cn } from "@/ui/cn";
import { Collapse } from "@/ui/Collapse";
import { useRowMotion } from "@/ui/rowMotion";
import { draftCombination, isAddsOnTop } from "../model/supplements";
import type { SupplementRule, SupplementRuleDraft } from "../model/types";
import { describeDays, describeTariffDays, describeTimes, describeValue, ruleSummary } from "./supplementText";
import { SupplementRuleEditorSheet } from "./SupplementRuleEditorSheet";

export type SupplementsEditorSectionProps = {
  usePreset: boolean;
  presetRules: SupplementRule[];
  supplements: SupplementRuleDraft[];
  onChange: (next: SupplementRuleDraft[]) => void;
  currency: string;
};

/** Port of WageSupplementsEditorSection.swift. Tariff rules are read-only; custom rules can be added, edited and deleted. */
export function SupplementsEditorSection({ usePreset, presetRules, supplements, onChange, currency }: SupplementsEditorSectionProps) {
  // `null` is closed, "new" adds a rule, a draft edits that rule.
  const [editing, setEditing] = useState<SupplementRuleDraft | "new" | null>(null);
  const locale = currentLocale();
  const row = "flex items-center gap-3 rounded-lg bg-surface-2 py-2 ps-3 wrap-anywhere";
  const figure = "text-subheadline font-semibold text-link tabular";
  const rowMotion = useRowMotion();

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-headline text-text">{t("settings.pay.editor.supplementsTitle")}</h2>
        {!usePreset && (
          <button
            type="button"
            onClick={() => setEditing("new")}
            aria-label={t("supplements.addRule")}
            className="press-control -me-2 grid size-11 place-items-center rounded-full text-link hover:bg-surface-2 active:bg-surface-2"
          >
            <Plus className="size-5" aria-hidden />
          </button>
        )}
      </div>

      {usePreset ? (
        <>
          <p className="text-footnote text-text-2">{t("settings.pay.editor.supplementsTariff")}</p>
          <ul className="flex flex-col gap-2">
            {presetRules.map((rule, index) => (
              <li key={index} className={cn(row, "pe-3")}>
                <span className="min-w-0 flex-1">
                  <span className="block text-subheadline font-medium text-text">{describeTariffDays(rule.days)}</span>
                  <span className="block text-caption text-text-2 tabular">{`${rule.from} - ${rule.to}`}</span>
                </span>
                <span className={cn(figure, "max-w-[45%] text-end")}>
                  {describeValue(rule.rate != null ? "fixed" : "percent", rule.rate ?? rule.percent ?? 0, currency, locale)}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        // The space above each rule belongs to the rule, so it opens and closes with it.
        <div className="-mt-2">
          <Collapse open={supplements.length === 0}>
            <div className="pt-2">
              <p className="rounded-lg bg-surface-2 p-3 text-center text-footnote text-text-2">{t("settings.pay.editor.supplementsEmpty")}</p>
            </div>
          </Collapse>
          <ul>
            <AnimatePresence initial={false}>
              {supplements.map((rule) => {
                const addsOnTop = isAddsOnTop(draftCombination(rule));
                const summary = ruleSummary(rule, addsOnTop);
                return (
                  <motion.li key={rule.id} {...rowMotion}>
                    <div className="pt-2">
                      <div className={cn(row, "pe-1")}>
                        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="min-w-0 grow basis-28">
                            <span className="block text-subheadline font-medium text-text">{describeDays(rule.days)}</span>
                            <span className="block text-caption text-text-2 tabular">{describeTimes(rule)}</span>
                            {addsOnTop && (
                              <span className="mt-1 inline-block rounded-full bg-surface px-2 py-0.5 text-caption2 text-text-2">{t("supplements.addOnTop.tag")}</span>
                            )}
                          </span>
                          <span className={figure}>{describeValue(rule.type, rule.value, currency, locale)}</span>
                        </span>
                        <span className="flex shrink-0">
                          <button
                            type="button"
                            onClick={() => setEditing(rule)}
                            aria-label={t("supplements.editRuleAccessibility", summary)}
                            className="press-control grid size-11 place-items-center rounded-full text-text-2 hover:bg-surface active:bg-surface"
                          >
                            <Pencil className="size-4" aria-hidden />
                          </button>
                          <button
                            type="button"
                            onClick={() => onChange(supplements.filter((r) => r.id !== rule.id))}
                            aria-label={t("supplements.deleteRuleAccessibility", summary)}
                            className="press-control grid size-11 place-items-center rounded-full text-danger hover:bg-surface active:bg-surface"
                          >
                            <Trash2 className="size-4" aria-hidden />
                          </button>
                        </span>
                      </div>
                    </div>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        </div>
      )}

      <SupplementRuleEditorSheet
        open={editing !== null}
        rule={editing === "new" ? null : editing}
        currency={currency}
        onCancel={() => setEditing(null)}
        onSave={(saved) => {
          const exists = supplements.some((r) => r.id === saved.id);
          onChange(exists ? supplements.map((r) => (r.id === saved.id ? saved : r)) : [...supplements, saved]);
          setEditing(null);
        }}
      />
    </section>
  );
}
