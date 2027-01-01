// Port of Features/Settings/Pay/Components/WageEditorWageSection.swift.
import { useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { Button, ErrorBanner, Spinner } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { SkeletonRows } from "@/ui/Skeleton";
import {
  applyTariffOvertimeDefault,
  draftHourlyWage,
  draftTableRate,
  overtimeConfig,
  resetWageAddition,
  selectAgreement,
  selectWageLevel,
  setAgreementWage,
  type WageDraft,
} from "../model/draft";
import {
  AgreementWageField,
  canPreserveCategory,
  rateForLevel,
  TariffCalculationCoverage,
  TariffSetupSelector,
  TariffSourceDetails,
  useTariffTypes,
  useTariffVersionForDate,
  WageSourceSelector,
} from "../tariff";

export type DraftUpdate = (update: (draft: WageDraft) => WageDraft) => void;

export function WageEditorWageSection({ draft, onChange, date, currency }: { draft: WageDraft; onChange: DraftUpdate; date: string; currency: string }) {
  const { types, error: typesFailed, retry } = useTariffTypes(draft.canUseTariff);
  const [retrying, setRetrying] = useState(false);
  const retryTypes = async () => {
    setRetrying(true);
    try {
      await retry();
    } finally {
      setRetrying(false);
    }
  };
  const lookup = useTariffVersionForDate(draft.canUseTariff ? draft.tariffTypeId : null, date);
  // A newly picked agreement brings its own overtime rules once its rates load.
  const applyOvertime = useRef(false);

  useEffect(() => {
    onChange((d) => {
      if (!d.canUseTariff || d.tariffTypeId === null) return d;
      let next: WageDraft = { ...d, isLoadingTariff: lookup.loading, tariffVersion: lookup.version };
      if (lookup.version !== null) {
        if (!next.usesSavedTariffRates && rateForLevel(lookup.version, next.wageLevel) === undefined) next = { ...next, wageLevel: 0 };
        next = applyTariffOvertimeDefault(next, applyOvertime.current);
        applyOvertime.current = false;
      }
      return next;
    });
  }, [lookup.version, lookup.loading, onChange]);

  const onAgreementRates = draft.canUseTariff && draft.usePreset;
  const tableRate = draftTableRate(draft);

  return (
    <WageSourceSelector
      usePreset={draft.usePreset}
      onUsePresetChange={(usePreset) =>
        onChange((d) => (d.usePreset === usePreset ? d : { ...d, usePreset, usesSavedTariffRates: false }))
      }
      wageLevel={draft.wageLevel}
      onWageLevelChange={(wageLevel) => onChange((d) => selectWageLevel(d, wageLevel))}
      customWage={draft.customWage}
      onCustomWageChange={(customWage) => onChange((d) => ({ ...d, customWage }))}
      currency={currency}
      showTariffOption={draft.canUseTariff}
      tariffVersion={draft.tariffVersion}
      savedTariffRate={draft.usesSavedTariffRates ? (tableRate ?? null) : null}
      agreementWage={
        onAgreementRates && tableRate !== undefined ? (
          <AgreementWageField
            wage={draftHourlyWage(draft)}
            tableRate={tableRate}
            onChange={(wage) => onChange((d) => setAgreementWage(d, wage))}
            onReset={() => onChange(resetWageAddition)}
          />
        ) : undefined
      }
      footer={
        onAgreementRates ? (
          <div className="flex flex-col gap-2">
            <Collapse open={!types?.length} gap={8}>
              {typesFailed ? (
                <ErrorBanner
                  action={
                    <Button variant="secondary" loading={retrying} onClick={retryTypes}>
                      {t("common.retry")}
                    </Button>
                  }
                >
                  {t("common.error.loadFailed")}
                </ErrorBanner>
              ) : types ? (
                <p role="status" className="label-inset-lg text-subheadline text-text-2">{t("tariff.noAgreements")}</p>
              ) : (
                <SkeletonRows variant="value" rows={1} />
              )}
            </Collapse>
            <Collapse open={!!types && types.length > 0} gap={8}>
              {types && types.length > 0 && (
                <TariffSetupSelector
                  types={types}
                  selectedTypeId={draft.tariffTypeId}
                  onSelect={(id, previousId) => {
                    const previous = types.find((type) => type.id === previousId);
                    const next = types.find((type) => type.id === id);
                    applyOvertime.current = true;
                    onChange((d) => selectAgreement(d, id, previousId, canPreserveCategory(previous, next)));
                  }}
                />
              )}
            </Collapse>
            <Collapse open={draft.isLoadingTariff} gap={8}>
              <Spinner label={t("onboarding.wage.tariffLoadingRates")} className="mx-auto text-text-2" />
            </Collapse>
            <Collapse open={draft.usesSavedTariffRates} gap={8}>
              <div className="flex flex-col gap-2">
                <p className="label-inset-lg text-footnote text-text-2">{t("settings.pay.editor.savedTariff")}</p>
                <Button
                  variant="secondary"
                  disabled={draft.isLoadingTariff || !draft.tariffVersion || rateForLevel(draft.tariffVersion, draft.wageLevel) === undefined}
                  onClick={() => onChange((d) => applyTariffOvertimeDefault({ ...d, usesSavedTariffRates: false }, true))}
                >
                  {t("settings.pay.editor.refreshTariff")}
                </Button>
              </div>
            </Collapse>
            <Collapse
              open={!draft.usesSavedTariffRates && !draft.isLoadingTariff && draft.tariffTypeId !== null && draft.tariffVersion === null && lookup.unavailable}
              gap={8}
            >
              <div className="flex flex-col gap-2">
                <p role="status" className="label-inset-lg text-footnote text-warning">{t("settings.pay.editor.tariffUnavailable")}</p>
                <Button variant="secondary" onClick={lookup.retry}>
                  {t("common.retry")}
                </Button>
              </div>
            </Collapse>
          </div>
        ) : undefined
      }
      details={
        onAgreementRates ? (
          <div className="flex flex-col gap-2">
            <TariffCalculationCoverage overtime={overtimeConfig(draft)} />
            <Collapse open={draft.tariffVersion !== null} gap={8}>
              {draft.tariffVersion && <TariffSourceDetails version={draft.tariffVersion} />}
            </Collapse>
          </div>
        ) : undefined
      }
    />
  );
}
