import { supplementStackingConflicts } from "@payroll";
import { Pencil, Plus, Trash2, TriangleAlert } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { t } from "@/i18n";
import { Collapse } from "@/ui/Collapse";
import { useRowMotion } from "@/ui/rowMotion";
import { singleSupplementRate, supplementRates } from "../model/supplementRates";
import { agreementRules } from "../model/supplementOrigin";
import { draftCombination, isAddsOnTop, isLocalDraft, markDraftLocal, supplementDraftToRule } from "../model/supplements";
import type { SupplementRule, SupplementRuleDraft } from "../model/types";
import { SupplementRateRow } from "./SupplementRateRow";
import { ruleSummary } from "./supplementText";
import { SupplementRuleEditorSheet } from "./SupplementRuleEditorSheet";

export type SupplementsEditorSectionProps = {
  usePreset: boolean;
  presetRules: SupplementRule[];
  supplements: SupplementRuleDraft[];
  onChange: (next: SupplementRuleDraft[]) => void;
  currency: string;
};

/**
 * Port of WageSupplementsEditorSection.swift. On an agreement the agreement's rules are read-only and
 * the user's local rules (`origin: "local"`) can be added, edited and deleted. On custom pay every rule can be.
 */
export function SupplementsEditorSection({ usePreset, presetRules, supplements, onChange, currency }: SupplementsEditorSectionProps) {
  // `null` is closed, "new" adds a rule, a draft edits that rule.
  const [editing, setEditing] = useState<SupplementRuleDraft | "new" | null>(null);
  const rowMotion = useRowMotion();

  // The user's rules that pay on top of an agreement rule for the same hours.
  const stackingRuleIds = new Set<string>();
  if (usePreset) {
    const locals = supplements.filter(isLocalDraft);
    const agreement = agreementRules(presetRules);
    for (const { localIndex } of supplementStackingConflicts([...agreement, ...locals.map(supplementDraftToRule)])) {
      stackingRuleIds.add(locals[localIndex - agreement.length]!.id);
    }
  }

  const ruleRow = (rule: SupplementRuleDraft) => {
    const addsOnTop = isAddsOnTop(draftCombination(rule));
    const rate = singleSupplementRate(supplementDraftToRule(rule));
    const summary = ruleSummary(rate, addsOnTop);
    return (
      <motion.li key={rule.id} {...rowMotion}>
        <div className="pt-2">
          <div className="flex items-center gap-3 rounded-lg bg-surface-2 ps-3 pe-1">
            <SupplementRateRow rate={rate} currency={currency} style="custom" addsOnTop={addsOnTop} />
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
          {stackingRuleIds.has(rule.id) && (
            <p role="note" aria-label={t("supplements.stackingWarningAccessibility")} className="mt-1 flex items-start gap-2 px-3 text-footnote text-warning">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span aria-hidden>{t("supplements.stackingWarning")}</span>
            </p>
          )}
        </div>
      </motion.li>
    );
  };
  const addButton = (
    <button
      type="button"
      onClick={() => setEditing("new")}
      aria-label={t("supplements.addRule")}
      className="press-control -me-2 grid size-11 place-items-center rounded-full text-link hover:bg-surface-2 active:bg-surface-2"
    >
      <Plus className="size-5" aria-hidden />
    </button>
  );

  return (
    <section className="flex flex-col gap-2">
      <div className="label-inset-lg flex items-center justify-between gap-2">
        <h2 className="text-headline text-text">{t("settings.pay.editor.supplementsTitle")}</h2>
        {!usePreset && addButton}
      </div>

      {usePreset ? (
        <>
          <p className="label-inset-lg text-footnote text-text-2">{t("settings.pay.editor.supplementsTariff")}</p>
          <ul className="flex flex-col gap-2">
            {supplementRates(agreementRules(presetRules)).map((rate, index) => (
              <li key={index} className="rounded-lg bg-surface-2 px-3">
                <SupplementRateRow rate={rate} currency={currency} style="agreement" />
              </li>
            ))}
          </ul>
          <div className="label-inset-lg mt-4 flex items-center justify-between gap-2">
            <h3 className="text-subheadline font-semibold text-text">{t("supplements.local")}</h3>
            {addButton}
          </div>
          <p className="label-inset-lg -mt-1 text-footnote text-text-2">{t("supplements.local.hint")}</p>
          <ul className="-mt-2">
            <AnimatePresence initial={false}>{supplements.filter(isLocalDraft).map(ruleRow)}</AnimatePresence>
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
            <AnimatePresence initial={false}>{supplements.map(ruleRow)}</AnimatePresence>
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
          // A rule added on an agreement is the user's own on top of it.
          const next = usePreset && !exists ? markDraftLocal(saved) : saved;
          onChange(exists ? supplements.map((r) => (r.id === saved.id ? saved : r)) : [...supplements, next]);
          setEditing(null);
        }}
      />
    </section>
  );
}
