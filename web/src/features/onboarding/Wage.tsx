import { WageEditorWageSection } from "@/features/pay/editor/WageEditorWageSection";
import { canSaveDraft, type WageDraft } from "@/features/pay/model/draft";
import { t } from "@/i18n";
import { Collapse } from "@/ui/Collapse";
import { BackButton, CurrencyField, OnboardingButton, ScreenHeader } from "./parts";

/** What keeps Continue off while the agreement's rates are not there (tariffContinueHint). */
function tariffHint(draft: WageDraft): string | null {
  if (!draft.canUseTariff || !draft.usePreset || canSaveDraft(draft)) return null;
  if (draft.isLoadingTariff || (draft.tariffTypeId !== null && draft.tariffVersion === null)) return t("onboarding.wage.tariffLoadingRates");
  if (draft.tariffTypeId === null) return t("onboarding.wage.tariffChooseAgreement");
  return t("onboarding.wage.tariffChooseLevel");
}

/** WageScreen: step 2 of 2, an hourly wage or, for Norwegian users, a tariff. */
export function WageScreen({
  draft,
  setDraft,
  currency,
  onCurrency,
  today,
  ready,
  onContinue,
  onBack,
}: {
  draft: WageDraft;
  setDraft(update: (draft: WageDraft) => WageDraft): void;
  currency: string;
  onCurrency(currency: string): void;
  today: string;
  ready: boolean;
  onContinue(): void;
  onBack(): void;
}) {
  const onAgreement = draft.canUseTariff && draft.usePreset;
  const hint = tariffHint(draft);
  return (
    <div className="flex flex-col gap-6">
      <div className="-mb-2">
        <BackButton onClick={onBack} />
      </div>
      <ScreenHeader
        step={t("onboarding.postAuth.step", 2, 2)}
        title={draft.canUseTariff ? t("onboarding.wage.title") : t("onboarding.wage.simpleTitle")}
        subtitle={t("onboarding.wage.subtitle")}
      />
      <Collapse open={draft.canUseTariff} gap={24}>
        <p className="text-footnote text-text-2">{t("onboarding.wage.typeHelper")}</p>
      </Collapse>
      <div className="flex flex-col gap-5">
        <Collapse open={!onAgreement} gap={20}>
          <CurrencyField value={currency} onChange={onCurrency} />
        </Collapse>
        <WageEditorWageSection draft={draft} onChange={setDraft} date={today} currency={onAgreement ? "kr" : currency} />
      </div>
      <div className="flex flex-col gap-2">
        <Collapse open={hint !== null} gap={8}>
          <p className="text-center text-footnote text-text-2" aria-live="polite">
            {hint}
          </p>
        </Collapse>
        <OnboardingButton disabled={!ready || !canSaveDraft(draft)} onClick={onContinue} data-testid="onboarding.wage.continue">
          {t("common.continue")}
        </OnboardingButton>
      </div>
    </div>
  );
}
