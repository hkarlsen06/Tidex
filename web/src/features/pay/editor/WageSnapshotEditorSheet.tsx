// Port of Features/Settings/Pay/Components/WageSnapshotEditorSheet.swift and WageEditorTimingSection.swift.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { WageSnapshotRow } from "@/data/reads";
import { currentLocale, t } from "@/i18n";
import { Button, DateField, ErrorBanner, SheetActions } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { itemTitleKey, type PayChangeItem, sectionsOfAll } from "../model/changeItems";
import { halfTaxMonthEdit } from "../data/jobColumns";
import { canSaveDraft, createDraft, offersAgreements, rebaseDraft, type WageDraft } from "../model/draft";
import { savedSettings, type WageEdit } from "../model/editorSettings";
import {
  createPayoutDraft,
  payoutExceedsHistoryLimit,
  payoutHasChanges,
  payoutIsEmpty,
  payoutPaydayResult,
  payoutPeriodResult,
  paydayEdit,
  type PaydayEdit,
  type NewPayPeriod,
  type PayoutChangeDraft,
} from "../model/payout";
import { laterTaxOverride, type TaxOverride, type WageChangeTarget } from "../model/planner";
import { adjustedPayout, firstWindowPaidOnOrAfter, taxChangeStart, type PayoutSchedule } from "../model/schedule";
import { snapshotOn } from "../model/settings";
import { endDateOf, entryTitle } from "../model/timeline";
import { SNAPSHOT_SECTIONS, type SnapshotSection, type SnapshotSettings } from "../model/types";
import { PayoutChangeSection } from "../payout";
import { BreakDeductionSection, HalfTaxMonthPicker, OvertimeEditorSection, SupplementsEditorSection, TaxDeductionSection } from "../sections";
import { PaySheet } from "../PaySheet";
import { PaySettingsSection } from "../settings/PaySettingsSection";
import { WageEditorWageSection } from "./WageEditorWageSection";

export type WageEditorRoute = { kind: "change"; items: Set<PayChangeItem>; from: string } | { kind: "correct"; snapshot: WageSnapshotRow };

/**
 * Everything one save in the pay editor writes (PayChange in WageChangePlanner.swift). iOS saves
 * the half-tax month on its own first; here it goes in the same write, so the two can't disagree
 * on the job's revision. The settings, the payday and the pay period are worked out over the job's
 * snapshots and schedule when the change is saved, which may be after another device changed them.
 */
export type PayChange = {
  snapshot: { target: WageChangeTarget; settings: (rows: WageSnapshotRow[]) => SnapshotSettings } | null;
  payday: PaydayEdit | null;
  payPeriod: NewPayPeriod | null;
  /** Absent when unchanged; null turns it off. */
  halfTaxMonth?: number | null;
};

/** A date with the full month name, like `date.formatted(.dateTime.day().month(.wide).year())`. */
export function longDate(iso: string): string {
  return new Intl.DateTimeFormat(currentLocale(), { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${iso}T00:00:00Z`),
  );
}

type Props = {
  open: boolean;
  route: WageEditorRoute;
  snapshots: WageSnapshotRow[];
  schedule: PayoutSchedule;
  currency: string;
  saveError: string | null;
  halfTaxMonth: number | null;
  shiftCount(snapshot: WageSnapshotRow): number;
  today: string;
  onSave(change: PayChange): Promise<boolean>;
  onCancel(): void;
};

/** Where a new change made on `from` starts by default. Tax is never back-dated onto a payout already received. */
function newChangeDate(sections: ReadonlySet<SnapshotSection>, from: string, schedule: PayoutSchedule): string {
  return sections.has("tax") ? taxChangeStart(schedule, from) : from;
}

export function WageSnapshotEditorSheet(props: Props) {
  const { open, route, snapshots, schedule, currency, saveError, halfTaxMonth, shiftCount, today, onSave, onCancel } = props;

  const initial = useMemo(() => {
    if (route.kind === "change") {
      const date = newChangeDate(sectionsOfAll(route.items), route.from, schedule);
      return { date, source: snapshotOn(date, snapshots), items: route.items };
    }
    return { date: route.snapshot.from_date ?? today, source: route.snapshot, items: new Set<PayChangeItem>() };
    // The editor keeps its own state once open, like the iOS sheet's @State.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [date, setDate] = useState(initial.date);
  const [draft, setDraft] = useState<WageDraft>(() =>
    createDraft(initial.source, offersAgreements(currency, initial.source?.wage_level)),
  );
  const [payout, setPayout] = useState<PayoutChangeDraft>(() =>
    createPayoutDraft(schedule, today, { payday: initial.items.has("payday"), payPeriod: initial.items.has("payPeriod") }),
  );
  const [openingHalfTaxMonth] = useState(halfTaxMonth);
  const [selectedHalfTaxMonth, setSelectedHalfTaxMonth] = useState<number | null>(halfTaxMonth);
  const [saving, setSaving] = useState(false);
  const updateDraft = useCallback((update: (d: WageDraft) => WageDraft) => setDraft(update), []);

  const entry = route.kind === "correct" ? route.snapshot : null;
  const changedSections = route.kind === "change" ? sectionsOfAll(route.items) : null;
  const changesOnlyPayout = changedSections !== null && changedSections.size === 0;
  const onAgreementRates = draft.canUseTariff && draft.usePreset;

  // A new change starts from the entry in effect on its date; untouched sections follow that entry.
  const lastDate = useRef(date);
  useEffect(() => {
    if (lastDate.current === date) return;
    lastDate.current = date;
    if (changedSections === null) return;
    const next = snapshotOn(date, snapshots);
    if (next !== null) setDraft((d) => rebaseDraft(d, next));
  }, [date, snapshots, changedSections]);

  /** An agreement sets the supplements and overtime that go with the chosen pay grade. */
  const savedSections: ReadonlySet<SnapshotSection> =
    changedSections === null
      ? new Set(SNAPSHOT_SECTIONS)
      : onAgreementRates && changedSections.has("wage")
        ? new Set([...changedSections, "supplements", "overtime"])
        : changedSections;

  const editedSections = SNAPSHOT_SECTIONS.filter((section) => changedSections === null || changedSections.has(section));
  const visibleSections = editedSections.filter(
    (section) => changedSections === null || !(section === "supplements" && onAgreementRates && changedSections.has("wage")),
  );

  const hasDateConflict = entry !== null && entry.from_date != null && snapshots.some((s) => s.id !== entry.id && s.from_date === date);

  const edit: WageEdit = { draft, date, openingDate: initial.date, entry, sections: savedSections };
  const settings = savedSettings(edit, snapshots);

  const canSave = !payoutExceedsHistoryLimit(payout) && (changesOnlyPayout ? payoutHasChanges(payout) : !hasDateConflict && canSaveDraft(draft));

  const change: PayChange = {
    snapshot: changesOnlyPayout
      ? null
      : {
          target: entry !== null ? { kind: "correcting", snapshotId: entry.id } : { kind: "startingOn", date },
          settings: (rows) => savedSettings(edit, rows),
        },
    payday: payoutPaydayResult(payout) === null ? null : paydayEdit(payout.payday),
    payPeriod: payoutPeriodResult(payout),
    ...halfTaxMonthEdit(openingHalfTaxMonth, selectedHalfTaxMonth),
  };

  const taxOverride: TaxOverride | null = changedSections?.has("tax") ? laterTaxOverride(settings, date, schedule, snapshots) : null;
  const firstTaxPayout = adjustedPayout(firstWindowPaidOnOrAfter(schedule, date));

  const title =
    entry !== null
      ? entryTitle(entry, today)
      : route.kind === "change" && route.items.size === 1
        ? t(itemTitleKey[[...route.items][0]!])
        : t("settings.pay.change.newTitle");

  async function save() {
    if (!canSave || saving) return;
    setSaving(true);
    if (!(await onSave(change))) setSaving(false);
  }

  return (
    <PaySheet
      open={open}
      onOpenChange={(next) => !next && !saving && onCancel()}
      dismissible={!saving}
      title={title}
      size="lg"
      footer={
        <SheetActions onCancel={onCancel} cancelDisabled={saving}>
          <Button disabled={!canSave} loading={saving} onClick={() => void save()}>
            {t("common.save")}
          </Button>
        </SheetActions>
      }
    >
      <div className="flex flex-col gap-6 pt-2">
        {!changesOnlyPayout && (
          <section className="flex flex-col gap-2" aria-labelledby="pay-editor-timing">
            {entry === null ? (
              <>
                <h3 id="pay-editor-timing" className="text-subheadline font-semibold text-text">
                  {t("settings.pay.editor.fromWhen")}
                </h3>
                <DateField label={t("settings.pay.editor.fromWhen")} hideLabel value={date} onValueChange={(v) => v && setDate(v)} />
                <p className="text-footnote text-text-2">{newChangeHelp(changedSections ?? new Set(), date, firstTaxPayout)}</p>
                <Collapse open={taxOverride !== null} gap={8}>
                  {taxOverride && (
                    <p className="text-footnote text-text-2" data-testid="pay-editor.tax-later-change">
                      {t("settings.pay.editor.taxLaterChangeOverrides", longDate(taxOverride.start), longDate(adjustedPayout(taxOverride.payout)))}
                    </p>
                  )}
                </Collapse>
              </>
            ) : (
              <>
                {entry.from_date != null && (
                  <>
                    <h3 id="pay-editor-timing" className="text-subheadline font-semibold text-text">
                      {t("settings.pay.editor.fromDateLabel")}
                    </h3>
                    <DateField label={t("settings.pay.editor.fromDateLabel")} hideLabel value={date} onValueChange={(v) => v && setDate(v)} />
                    <Collapse open={hasDateConflict} gap={8}>
                      <p role="alert" className="text-footnote text-danger">
                        {t("settings.pay.editor.dateConflictHelp")}
                      </p>
                    </Collapse>
                  </>
                )}
                <p className="text-footnote text-text-2" data-testid="pay-editor.correction-impact">
                  {correctionImpact(entry, date, endDateOf(entry, snapshots), shiftCount(entry))}
                </p>
              </>
            )}
          </section>
        )}

        {!changesOnlyPayout &&
          editedSections.map((section) => (
            // An agreement's rates take over its supplements, so that section folds away while the wage is on them.
            <Collapse key={section} open={visibleSections.includes(section)} gap={24}>
              <div className="border-t border-separator pt-5">
                {section === "wage" && <WageEditorWageSection draft={draft} onChange={updateDraft} date={date} currency={currency} />}
                {section === "supplements" && (
                  <SupplementsEditorSection
                    usePreset={onAgreementRates}
                    presetRules={draft.usesSavedTariffRates ? draft.savedTariffSupplements.rules : (draft.tariffVersion?.supplements.rules ?? [])}
                    supplements={draft.supplements}
                    onChange={(supplements) => setDraft((d) => ({ ...d, supplements }))}
                    currency={currency}
                  />
                )}
                {section === "overtime" && (
                  <OvertimeEditorSection
                    value={draft.overtime}
                    onChange={(overtime) => setDraft((d) => ({ ...d, overtime }))}
                    currency={currency}
                    hourlyWage={settings.hourlyWage}
                  />
                )}
                {section === "tax" && (
                  <>
                    <TaxDeductionSection
                      enabled={draft.taxEnabled}
                      percentage={draft.taxPercentage}
                      onChange={(patch) =>
                        setDraft((d) => ({ ...d, taxEnabled: patch.enabled ?? d.taxEnabled, taxPercentage: patch.percentage ?? d.taxPercentage }))
                      }
                    />
                    <Collapse open={draft.taxEnabled}>
                      <div className="pt-4">
                        <PaySettingsSection footer={t("settings.pay.editor.halfTaxYearly")}>
                          <HalfTaxMonthPicker value={selectedHalfTaxMonth} onChange={setSelectedHalfTaxMonth} />
                        </PaySettingsSection>
                      </div>
                    </Collapse>
                  </>
                )}
                {section === "breaks" && (
                  <BreakDeductionSection
                    enabled={draft.breakEnabled}
                    method={draft.breakMethod}
                    thresholdHours={draft.breakThresholdHours}
                    deductionMinutes={draft.breakDeductionMinutes}
                    onChange={(patch) =>
                      setDraft((d) => ({
                        ...d,
                        breakEnabled: patch.enabled ?? d.breakEnabled,
                        breakMethod: patch.method ?? d.breakMethod,
                        breakThresholdHours: patch.thresholdHours ?? d.breakThresholdHours,
                        breakDeductionMinutes: patch.deductionMinutes ?? d.breakDeductionMinutes,
                      }))
                    }
                  />
                )}
              </div>
            </Collapse>
          ))}

        {!payoutIsEmpty(payout) && (
          <div className={changesOnlyPayout ? "" : "border-t border-separator pt-5"}>
            <PayoutChangeSection draft={payout} onChange={setPayout} today={today} />
          </div>
        )}

        <Collapse open={!!saveError} gap={24}>
          {saveError && <ErrorBanner>{saveError}</ErrorBanner>}
        </Collapse>
      </div>
    </PaySheet>
  );
}

/** Work settings apply by shift date and tax by payout date, so a change with both says when each starts. */
function newChangeHelp(sections: ReadonlySet<SnapshotSection>, date: string, firstTaxPayout: string): string {
  if (sections.size === 1 && sections.has("tax")) return t("settings.pay.editor.taxChangeFirstPayout", longDate(date), longDate(firstTaxPayout));
  const work = t("settings.pay.editor.changeHelp", longDate(date));
  return sections.has("tax") ? `${work} ${t("settings.pay.editor.taxFirstPayout", longDate(firstTaxPayout))}` : work;
}

function correctionImpact(entry: WageSnapshotRow, date: string, endDate: string | null, shiftCount: number): string {
  // The shift count describes the change as saved, so a moved start says only what moves.
  if (entry.from_date != null && entry.from_date !== date) return t("settings.pay.correction.moved", longDate(date), longDate(entry.from_date));
  if (shiftCount === 0) return t("settings.pay.correction.noShifts");
  const shifts = t("common.shiftCount", shiftCount);
  const start = entry.from_date ?? null;
  if (start !== null && endDate !== null) return t("settings.pay.correction.impactRange", shifts, longDate(start), longDate(endDate));
  if (start !== null) return t("settings.pay.correction.impactFrom", shifts, longDate(start));
  if (endDate !== null) return t("settings.pay.correction.impactUntil", shifts, longDate(endDate));
  return t("settings.pay.correction.impactAll", shifts);
}
