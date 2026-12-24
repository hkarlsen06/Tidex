import { type CustomSupplementsData, type PricedShift, toWageSnapshot } from "@payroll";
import { AnimatePresence, motion } from "motion/react";
import { CircleDashed, Info, Pencil, PlusCircle, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import { newId } from "@/data/ids";
import { useWageSnapshots } from "@/data/reads";
import { currentLocale, t } from "@/i18n";
import { Button, confirm, currencyOption, ListSection, MoneyField, NumberField, SegmentedControl, Sheet, SheetActions, ToggleRow } from "@/ui";
import { clock, endTimeText } from "@/features/shifts/time";
import { TimeTextField } from "@/features/shifts/TimeTextField";
import { Collapse } from "@/ui/Collapse";
import { useRowMotion } from "@/ui/rowMotion";
import { Swap } from "@/ui/Swap";
import {
  applicableTariffRules,
  combinationOf,
  type EditorRule,
  splitSavedRules,
  supplementsToSave,
  withAddsOnTop,
} from "./supplements";
import { earlierHolidayRule, holidayDraftRule, holidayWindow } from "./holiday";
import { holidaySuggestion, isHolidayAccepted } from "./holidayOffer";

/** `reset` marks a shift that had its own supplements and was set back to the job's, which must stay savable. */
type State = { visible: EditorRule[]; hidden: EditorRule[]; hadCustom: boolean; modified: boolean; reset: boolean };

const DEFAULT_FIXED = { high: 45, medium: 5, low: 50, veryLow: 500, ultraLow: 5000 } as const;

function ruleValue(rule: EditorRule, currency: string) {
  if (rule.percent !== undefined) return `${Math.trunc(rule.percent)}%`;
  if (rule.rate !== undefined) {
    const amount = new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: Number.isInteger(rule.rate) ? 0 : 1 }).format(rule.rate);
    return `${amount} ${currencyOption(currency).value}${t("common.perHour.short")}`;
  }
  return "-";
}

/** CustomSupplementsEditorSheet: the supplements that apply to one shift. */
export function SupplementsEditorSheet({
  open,
  onOpenChange,
  priced,
  schedule,
  currency,
  current,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  priced: PricedShift;
  /** The edit form's pending date and times, when the details sheet is in edit mode. */
  schedule: { date: string; start: string; end: string } | null;
  currency: string;
  current: CustomSupplementsData | null;
  onSave: (value: CustomSupplementsData | null) => void;
}) {
  const ruleMotion = useRowMotion(8);
  const snapshots = useWageSnapshots();
  const snapshotRow = snapshots?.find((row) => row.id === priced.calculationContext?.wageSnapshotId);
  const snapshot = snapshotRow ? toWageSnapshot(snapshotRow as Parameters<typeof toWageSnapshot>[0]) : null;
  const tariff = snapshot?.supplements?.rules ?? [];
  const isAgreement = snapshot?.tariff_type_id != null;
  const shift = schedule ?? { date: priced.shift.shift_date, start: clock(priced.shift.start_time), end: clock(priced.shift.end_time) };

  const tariffApplicable = () => applicableTariffRules(shift, tariff, newId);
  const initial = (): State => {
    if (current) {
      const { visible, hidden } = splitSavedRules(current, shift, newId);
      return { visible, hidden, hadCustom: true, modified: false, reset: false };
    }
    return { visible: tariffApplicable(), hidden: [], hadCustom: false, modified: false, reset: false };
  };
  const [state, setState] = useState<State>(initial);
  const [editing, setEditing] = useState<{ rule: EditorRule | null; isNew?: boolean } | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setState(initial());
  }

  // Offered until the shift has it; a collective agreement's own groups are never mixed with it.
  const holiday = isAgreement ? null : holidaySuggestion(shift);
  const addsOnTop = (rule: EditorRule) => combinationOf(rule) === "addsOnTop";
  const offerHoliday = holiday && !isHolidayAccepted(holiday, state.visible, addsOnTop) ? holiday : null;
  const addHoliday = () => {
    if (!offerHoliday) return;
    const saved = holidayWindow({ date: priced.shift.shift_date, start: clock(priced.shift.start_time), end: clock(priced.shift.end_time) });
    const earlier = earlierHolidayRule(offerHoliday, saved, state.visible);
    if (earlier) return setEditing({ rule: earlier });
    setEditing({ rule: holidayDraftRule(offerHoliday, newId()), isNew: true });
  };

  const canSave = state.hadCustom || state.modified || state.reset || state.visible.length > 0;

  function saveRule(rule: EditorRule) {
    setState((s) => ({
      ...s,
      modified: true,
      visible: s.visible.some((r) => r.key === rule.key) ? s.visible.map((r) => (r.key === rule.key ? rule : r)) : [...s.visible, rule],
    }));
    setEditing(null);
  }

  async function deleteRule(rule: EditorRule) {
    const ok = await confirm({
      title: t("supplements.deleteRuleTitle"),
      message: t("supplements.deleteRuleMessage"),
      confirmLabel: t("supplements.deleteRule"),
      destructive: true,
    });
    if (ok) setState((s) => ({ ...s, modified: true, visible: s.visible.filter((r) => r.key !== rule.key) }));
  }

  return (
    <>
      {/* The rule editor opens over this sheet, as on iOS, and this one waits under it. */}
      <Sheet
        open={open}
        onOpenChange={(next) => !next && editing === null && onOpenChange(false)}
        title={t("supplements.editTitle")}
        footer={
          <SheetActions onCancel={() => onOpenChange(false)}>
            <Button disabled={!canSave} onClick={() => onSave(supplementsToSave({ ...state, tariffApplicable: tariffApplicable() }))}>
              {t("common.save")}
            </Button>
          </SheetActions>
        }
      >
        <div className="flex flex-col gap-4" data-testid="supplements-editor">
          <p className="flex items-start gap-2 rounded-lg bg-brand/8 p-3 text-subheadline text-text-2">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t("supplements.editorHint")}
          </p>
          <Collapse open={offerHoliday !== null} gap={16}>
            {offerHoliday && (
              <div className="flex flex-col gap-3 rounded-lg bg-surface p-4" data-testid="holiday-suggestion">
                <p className="text-callout font-medium text-text">{t("supplements.holiday.title", offerHoliday.holidayName)}</p>
                <Button variant="secondary" block onClick={addHoliday}>
                  {t("supplements.holiday.add")}
                </Button>
              </div>
            )}
          </Collapse>
          {/* The empty state and the list crossfade; a rule added to or deleted from the list opens or closes its place. */}
          <Swap id={state.visible.length === 0 ? "empty" : "rules"}>
            {state.visible.length === 0 ? (
              <div className="flex flex-col items-center gap-1.5 py-8 text-center">
                <CircleDashed className="size-10 text-text-3" aria-hidden />
                <p className="text-callout font-medium text-text-2">{t("supplements.noRules")}</p>
                <p className="text-footnote text-text-3">{t("supplements.noRulesHint")}</p>
              </div>
            ) : (
              <ul className="flex flex-col gap-2">
                <AnimatePresence initial={false}>
                  {state.visible.map((rule) => {
                    const range = t("calendar.accessibility.timeRange", rule.from, endTimeText(rule.to));
                    return (
                      <motion.li key={rule.key} data-testid="supplement-rule" {...ruleMotion}>
                        <div className="flex items-center gap-2 rounded-lg bg-surface py-2 ps-4 pe-1">
                          <div className="min-w-0 flex-1">
                            <p className="text-body font-medium text-text tabular" dir="ltr">
                              {rule.from} – {endTimeText(rule.to)}
                            </p>
                            <p className="text-footnote text-text-2">
                              {[
                                ruleValue(rule, currency),
                                rule.local ? t("supplements.local") : rule.isCustom ? t("supplements.custom") : t(isAgreement ? "supplements.tariff" : "supplements.job"),
                                ...(combinationOf(rule) === "addsOnTop" ? [t("supplements.addOnTop.tag")] : []),
                              ].join(" · ")}
                            </p>
                          </div>
                          <Button variant="icon" aria-label={t("supplements.editRuleAccessibility", range)} onClick={() => setEditing({ rule })}>
                            <Pencil className="size-5" aria-hidden />
                          </Button>
                          <Button variant="icon" className="text-danger" aria-label={t("supplements.deleteRuleAccessibility", range)} onClick={() => deleteRule(rule)}>
                            <Trash2 className="size-5" aria-hidden />
                          </Button>
                        </div>
                      </motion.li>
                    );
                  })}
                </AnimatePresence>
              </ul>
            )}
          </Swap>
          <button
            type="button"
            className="pressable flex min-h-12 items-center justify-center gap-2 rounded-lg border-[1.5px] border-dashed border-brand text-callout font-semibold text-link hover:bg-brand/6"
            onClick={() => setEditing({ rule: null })}
          >
            <PlusCircle className="size-5 text-text" aria-hidden />
            {t("supplements.addRule")}
          </button>
          <Collapse open={state.hadCustom} gap={16}>
            <button
              type="button"
              className="pressable mx-auto flex min-h-11 w-fit items-center gap-2 text-subheadline font-semibold text-text-2"
              onClick={() => setState({ visible: tariffApplicable(), hidden: [], hadCustom: false, modified: false, reset: true })}
            >
              <RotateCcw className="size-4" aria-hidden />
              {t("supplements.resetToStandard")}
            </button>
          </Collapse>
        </div>
      </Sheet>
      <RuleEditorSheet
        open={open && editing !== null}
        rule={editing?.rule ?? null}
        isNew={editing?.isNew ?? false}
        forcesAddOn={isAgreement}
        currency={currency}
        onCancel={() => setEditing(null)}
        onSave={saveRule}
      />
    </>
  );
}

/** SupplementRuleEditorSheet: time window, fixed amount or percent, and whether it adds on top. */
function RuleEditorSheet({
  open,
  rule,
  isNew,
  forcesAddOn,
  currency,
  onCancel,
  onSave,
}: {
  open: boolean;
  rule: EditorRule | null;
  /** A suggested rule that is not in the list yet: the sheet adds instead of editing. */
  isNew: boolean;
  forcesAddOn: boolean;
  currency: string;
  onCancel: () => void;
  onSave: (rule: EditorRule) => void;
}) {
  const fixedDefault = DEFAULT_FIXED[currencyOption(currency).tier];
  const seed = () => ({
    from: rule ? (rule.from.startsWith("24:00") ? "00:00" : rule.from.slice(0, 5)) : "21:00",
    to: rule ? (rule.to.startsWith("24:00") ? "00:00" : rule.to.slice(0, 5)) : "06:00",
    type: (rule?.percent !== undefined ? "percent" : "fixed") as "fixed" | "percent",
    value: (rule ? (rule.percent ?? rule.rate) : fixedDefault) ?? fixedDefault,
    addsOnTop: rule ? combinationOf(rule) === "addsOnTop" : false,
  });
  const [form, setForm] = useState(seed);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setForm(seed());
  }
  const showsAddOn = !forcesAddOn && !(rule && combinationOf(rule) === "agreement");

  function save() {
    if (!form.from || !form.to || !(form.value > 0)) return;
    // An end at midnight closes the rule's own day, so it saves as 24:00.
    const to = form.to === "00:00" ? "24:00" : form.to;
    const rate = form.type === "fixed" ? form.value : undefined;
    const percent = form.type === "percent" ? form.value : undefined;
    // A changed amount drops the source's percentage floor and basis, as SupplementRuleCard.editedSourceRule.
    const unchanged = rule && rule.rate === rate && rule.percent === percent;
    const source = rule?.source
      ? unchanged
        ? rule.source
        : (({ minimumRate: _m, percentageBaseRate: _b, ...kept }) => kept)(rule.source)
      : undefined;
    const next: EditorRule = { key: rule?.key ?? newId(), from: form.from, to, rate, percent, isCustom: true, ...(source ? { source } : {}) };
    onSave(withAddsOnTop(next, form.addsOnTop || (forcesAddOn && rule === null), newId));
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onCancel()}
      title={rule && !isNew ? t("onboarding.supplements.editRule") : t("onboarding.supplements.addRule")}
      size="sm"
      footer={
        <SheetActions onCancel={onCancel}>
          <Button disabled={!(form.value > 0)} onClick={save}>
            {t("common.save")}
          </Button>
        </SheetActions>
      }
    >
      <div className="flex flex-col gap-4" data-testid="supplement-rule-editor">
        <div className="time-field-pair">
          <TimeTextField field="start" label={t("onboarding.supplements.from")} value={form.from} onValueChange={(from) => from && setForm({ ...form, from })} />
          <TimeTextField field="end" label={t("onboarding.supplements.to")} value={form.to} onValueChange={(to) => to && setForm({ ...form, to })} />
        </div>
        <SegmentedControl
          aria-label={t("onboarding.supplements.typeLabel")}
          value={form.type}
          onValueChange={(type) => setForm({ ...form, type, value: type === "percent" ? 50 : fixedDefault })}
          options={[
            { value: "fixed", label: t("onboarding.supplements.fixedRate") },
            { value: "percent", label: t("onboarding.supplements.percentRate") },
          ]}
        />
        {form.type === "fixed" ? (
          <MoneyField label={t("onboarding.supplements.valueLabel")} currency={currency} value={form.value} onValueChange={(value) => setForm({ ...form, value: value ?? 0 })} />
        ) : (
          <NumberField
            label={t("onboarding.supplements.valueLabel")}
            value={form.value}
            onValueChange={(value) => setForm({ ...form, value: value ?? 0 })}
            trailing={<span className="text-text-2">%</span>}
          />
        )}
        {showsAddOn && (
          <ListSection className="mb-0" footer={t("supplements.addOnTop.footnote")}>
            <ToggleRow
              title={t("supplements.addOnTop.label")}
              checked={form.addsOnTop}
              onCheckedChange={(addsOnTop) => setForm({ ...form, addsOnTop })}
            />
          </ListSection>
        )}
      </div>
    </Sheet>
  );
}
