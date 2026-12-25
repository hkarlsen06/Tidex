import { CircleAlert, CircleCheck } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { useMemo } from "react";
import { MultiDateCalendar } from "@/features/shifts/MultiDateCalendar";
import { formatTimeRange } from "@/features/shifts/format";
import { currentLocale, t } from "@/i18n";
import { ErrorBanner, formatMoney, Money, Spinner } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { fade } from "@/ui/motion";
import { FadeIn } from "@/ui/Reveal";
import type { CarriedShiftPay } from "./carriedPay";
import { OnboardingButton, OnboardingStage } from "./parts";
import type { SaveStatus } from "./useSetup";

type Phase = { kind: "saving" } | { kind: "failed"; message: string } | { kind: "carried"; pay: CarriedShiftPay } | { kind: "ready" };

function phaseOf(status: SaveStatus, pay: CarriedShiftPay | null): Phase {
  if (status.kind === "error") return { kind: "failed", message: status.message };
  if (status.kind === "success") return pay ? { kind: "carried", pay } : { kind: "ready" };
  return { kind: "saving" };
}

function Line({ label, amount, currency }: { label: string; amount: number; currency: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-subheadline">
      <span className="text-text-2">{label}</span>
      <span className="max-w-3/5 shrink-0 text-end tabular-nums wrap-anywhere text-text">
        {amount < 0 ? "−" : ""}
        {formatMoney(Math.abs(amount), currency)}
      </span>
    </div>
  );
}

/** The carried shift on a calendar, each day with its pay, then the pay worked out (CarriedShiftOverview). */
function CarriedOverview({ pay }: { pay: CarriedShiftPay }) {
  const months = useMemo(() => {
    const byMonth = new Map<string, Set<string>>();
    for (const date of pay.shift.dates) byMonth.set(date.slice(0, 7), (byMonth.get(date.slice(0, 7)) ?? new Set()).add(date));
    return [...byMonth.entries()];
  }, [pay.shift.dates]);
  const rate = pay.workedHours > 0 ? pay.basePay / pay.workedHours : 0;
  const hoursText = `${new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: 2 }).format(pay.workedHours)} ${t("common.hours.short")}`;
  const rateText = formatMoney(rate, pay.currency, { decimals: rate !== Math.round(rate) });
  return (
    <div className="flex w-full flex-col gap-5 text-start" data-testid="onboarding.result.carried">
      {months.map(([month, dates]) => {
        const [year, number] = month.split("-").map(Number) as [number, number];
        const title = new Intl.DateTimeFormat(currentLocale(), { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, number - 1, 1)));
        return (
          <div key={month} className="flex flex-col gap-2">
            <h2 className="text-headline text-text first-letter:uppercase">{title}</h2>
            <div inert aria-hidden>
              <MultiDateCalendar
                year={year}
                month={number}
                selected={dates}
                onTapDate={() => {}}
                amounts={new Map([...pay.dailyGross].filter(([date]) => dates.has(date)))}
                label={title}
              />
            </div>
          </div>
        );
      })}
      <div className="flex flex-col gap-1">
        <div className="flex flex-col gap-0.5">
          <Line label={t("shifts.basePay")} amount={pay.basePay} currency={pay.currency} />
          <p className="tabular-nums text-footnote text-text-3">
            {formatTimeRange(pay.shift.startTime, pay.shift.endTime)} · {hoursText} × {rateText}
          </p>
        </div>
        {pay.supplementPay > 0 && <Line label={t("shifts.totalSupplement")} amount={pay.supplementPay} currency={pay.currency} />}
        {pay.breakDeduction > 0 && <Line label={t("shifts.breakDeduction")} amount={-pay.breakDeduction} currency={pay.currency} />}
        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-separator pt-3" data-testid="onboarding.result.gross">
          <span className="text-body font-medium text-text">{t("shifts.grossPay")}</span>
          <Money amount={pay.gross} currency={pay.currency} className="text-title3 font-semibold text-text" />
        </div>
      </div>
    </div>
  );
}

const titles = {
  saving: "onboarding.success.savingTitle",
  failed: "onboarding.success.errorTitle",
  ready: "onboarding.success.title",
} as const;
const subtitles = {
  saving: "onboarding.success.saving",
  failed: "onboarding.success.errorSubtitle",
  carried: "onboarding.success.carriedShiftSubtitle",
  ready: "onboarding.success.subtitle",
} as const;

/** SetupResultScreen: the save, then the carried demo shift with its pay, or the ways to add a first shift. */
export function ResultScreen({
  status,
  carriedPay,
  carriedStatus,
  assumptions,
  onRetry,
  onBack,
  onSaveCarried,
  onDeclineCarried,
  onAddFirstShift,
  onImport,
  finishError,
  onFinish,
}: {
  status: SaveStatus;
  carriedPay: CarriedShiftPay | null;
  carriedStatus: SaveStatus;
  assumptions: string | null;
  onRetry(): void;
  onBack(): void;
  onSaveCarried(): void;
  onDeclineCarried(): void;
  onAddFirstShift(): void;
  onImport(): void;
  finishError: string | null;
  onFinish(): void;
}) {
  const phase = phaseOf(status, carriedPay);
  const title =
    phase.kind === "carried"
      ? t(phase.pay.shift.dates.length > 1 ? "onboarding.success.carriedShiftsTitle" : "onboarding.success.carriedShiftTitle")
      : t(titles[phase.kind]);
  const savingShift = carriedStatus.kind === "saving";
  const note = (
    <div className="flex flex-col gap-0.5 text-center text-footnote text-text-3">
      {assumptions && <p data-testid="onboarding.result.assumptions">{assumptions}</p>}
      <p>{t("onboarding.success.reassurance")}</p>
    </div>
  );

  return (
    // The live region stays while the phases crossfade inside it, so each new phase is read out.
    <div className="relative flex flex-1 flex-col" aria-live="polite" aria-busy={phase.kind === "saving"}>
      <AnimatePresence initial={false} mode="popLayout">
        <OnboardingStage
          key={phase.kind}
          className="flex flex-1 flex-col items-center gap-6 text-center wrap-anywhere"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: fade.in }}
          exit={{ opacity: 0, transition: fade.out }}
        >
          {phase.kind === "saving" && <Spinner className="size-12 text-link max-md:mt-auto" />}
          {phase.kind === "failed" && <CircleAlert className="size-16 animate-pop-in text-danger max-md:mt-auto" aria-hidden />}
          {phase.kind === "ready" && <CircleCheck className="size-16 animate-pop-in text-success max-md:mt-auto" aria-hidden />}
          <div className="flex flex-col gap-2">
            <h1 className="text-title font-bold text-balance text-text">{title}</h1>
            <p className="text-body text-pretty text-text-2">{t(subtitles[phase.kind])}</p>
          </div>

          {phase.kind === "failed" && <ErrorBanner className="w-full text-start">{phase.message}</ErrorBanner>}
          {phase.kind === "carried" && (
            <>
              <FadeIn delay={0.08} className="w-full">
                <CarriedOverview pay={phase.pay} />
              </FadeIn>
              <FadeIn delay={0.14}>{note}</FadeIn>
              <Collapse open={carriedStatus.kind === "error"} gap={24} className="w-full">
                {carriedStatus.kind === "error" && <ErrorBanner className="text-start">{carriedStatus.message}</ErrorBanner>}
              </Collapse>
            </>
          )}
          {phase.kind === "ready" && note}
          <Collapse open={finishError !== null} gap={24} className="w-full">
            <ErrorBanner className="text-start">{finishError}</ErrorBanner>
          </Collapse>

          <div className="flex w-full flex-col gap-2 max-md:mt-auto">
            {phase.kind === "saving" && <OnboardingButton disabled>{t("onboarding.success.savingTitle")}</OnboardingButton>}
            {phase.kind === "failed" && (
              <>
                <OnboardingButton onClick={onRetry}>{t("common.retry")}</OnboardingButton>
                <OnboardingButton variant="plain" onClick={onBack}>
                  {t("common.back")}
                </OnboardingButton>
              </>
            )}
            {phase.kind === "carried" && (
              <>
                <OnboardingButton disabled={savingShift} onClick={onSaveCarried} data-testid="onboarding.result.save-shift">
                  {savingShift ? t("onboarding.success.savingShift") : t(phase.pay.shift.dates.length > 1 ? "onboarding.success.saveCarriedShifts" : "onboarding.success.saveCarriedShift")}
                </OnboardingButton>
                <OnboardingButton variant="plain" disabled={savingShift} onClick={onDeclineCarried} data-testid="onboarding.result.decline-shift">
                  {t("onboarding.success.notNow")}
                </OnboardingButton>
              </>
            )}
            {phase.kind === "ready" && (
              <>
                <OnboardingButton onClick={onAddFirstShift} data-testid="onboarding.result.add-first-shift">
                  {t("onboarding.success.addFirstShift")}
                </OnboardingButton>
                <OnboardingButton variant="plain" onClick={onImport}>
                  {t("calendarImport.entryButton")}
                </OnboardingButton>
                <OnboardingButton variant="plain" onClick={onFinish} className="text-text-2" data-testid="onboarding.result.finish">
                  {t("onboarding.success.button")}
                </OnboardingButton>
              </>
            )}
          </div>
        </OnboardingStage>
      </AnimatePresence>
    </div>
  );
}
