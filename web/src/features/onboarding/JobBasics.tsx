import { type FormEvent, useRef } from "react";
import { ColorGrid } from "@/features/pay/jobs/JobSetupFlow";
import { t } from "@/i18n";
import { TextField } from "@/ui";
import { BackButton, OnboardingButton, ScreenHeader } from "./parts";

/** JobBasicsOnboardingScreen: step 1 of 2, a name and a colour for the first job. */
export function JobBasicsScreen({
  name,
  color,
  onName,
  onColor,
  onContinue,
  onBack,
}: {
  name: string;
  color: string;
  onName(name: string): void;
  onColor(color: string): void;
  onContinue(): void;
  onBack(): void;
}) {
  const startedEmpty = useRef(name.trim() === "");
  const canContinue = name.trim().length > 0;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (canContinue) onContinue();
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-6">
      <div className="-mb-2">
        <BackButton onClick={onBack} />
      </div>
      <ScreenHeader step={t("onboarding.postAuth.step", 1, 2)} title={t("onboarding.jobBasics.title")} subtitle={t("onboarding.jobBasics.subtitle")} />
      <div className="flex flex-col gap-5">
        <TextField
          label={t("settings.pay.add_job.name")}
          placeholder={t("onboarding.jobBasics.namePlaceholder")}
          value={name}
          maxLength={100}
          autoCapitalize="words"
          autoComplete="off"
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus={startedEmpty.current}
          enterKeyHint="done"
          onChange={(e) => onName(e.target.value)}
        />
        <div className="flex flex-col gap-2">
          <span className="text-subheadline font-medium text-text-2">{t("settings.pay.add_job.color_label")}</span>
          <ColorGrid value={color} onChange={onColor} />
        </div>
      </div>
      <OnboardingButton type="submit" disabled={!canContinue} data-testid="onboarding.jobBasics.continue">
        {t("common.continue")}
      </OnboardingButton>
    </form>
  );
}
