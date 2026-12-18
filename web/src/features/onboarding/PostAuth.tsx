import { zonedISODate } from "@payroll";
import { AnimatePresence, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { pendingInvite } from "@/app/storage";
import { useNotificationPreferences } from "@/data/reads";
import { useViewer } from "@/data/viewer";
import { usePushSubscription, wantsShiftReminders } from "@/features/push";
import { baselineInput } from "@/features/pay/jobs/JobSetupFlow";
import { createDraft, offersAgreements, type WageDraft } from "@/features/pay/model/draft";
import { t } from "@/i18n";
import { currencyOption, defaultHourlyWage, Spinner, WAGE_TIERS } from "@/ui";
import { fade, spring } from "@/ui/motion";
import { carriedShiftPay, type CarriedShiftPay } from "./carriedPay";
import { JobBasicsScreen } from "./JobBasics";
import { OnboardingStage } from "./parts";
import { payAssumptions } from "./payAssumptions";
import { PurposeScreen } from "./Purpose";
import { ResultScreen } from "./Result";
import { type CarriedShift, carriedShift, type OnboardingScreen, onboardingDraft, preferredCurrency, startingCurrency } from "./storage";
import { useFunnel } from "./useFunnel";
import { type SaveStatus, useOnboardingSetup } from "./useSetup";
import { WageScreen } from "./Wage";
import type { WageSnapshot } from "@payroll";
import { DEMO_PAYROLL_DAY } from "./demoPay";

type Screen = OnboardingScreen | "loading" | "result";
const ORDER: Screen[] = ["loading", "purpose", "jobBasics", "wage", "result"];

const DEFAULT_COLOR = "#3B82F6";
const IDLE: SaveStatus = { kind: "idle" };

/** OnboardingData's start: a custom wage in the carried or detected currency, break on, tax off. */
function newDraft(currency: string, saved: ReturnType<typeof onboardingDraft.read>): WageDraft {
  const canUseTariff = offersAgreements(currency, null);
  const base = createDraft(null, canUseTariff);
  return {
    ...base,
    usePreset: false,
    customWage: saved?.customWage ?? defaultHourlyWage(currency),
    ...(saved
      ? { usePreset: canUseTariff && saved.usePreset, wageLevel: saved.wageLevel, tariffTypeId: saved.tariffTypeId, wageAddition: saved.wageAddition }
      : {}),
  };
}

function initialState(viewerId: string) {
  const saved = onboardingDraft.read();
  const currency = saved?.currency ?? startingCurrency();
  const invited = saved === null && pendingInvite.for(viewerId) !== null;
  const screen: Screen = saved ? saved.screen : invited ? "loading" : "purpose";
  return {
    screen,
    invited,
    jobName: saved?.jobName ?? "",
    jobColor: saved?.jobColor ?? DEFAULT_COLOR,
    currency,
    wageInitialized: saved?.wageInitialized ?? false,
    draft: newDraft(currency, saved),
  };
}

/** The baseline the job was saved with, as the engine reads a snapshot, for the carried shift's pay. */
const snapshotOf = (baseline: ReturnType<typeof baselineInput>, jobId: string): WageSnapshot => ({
  id: "onboarding-baseline",
  user_id: "",
  job_id: jobId,
  from_date: null,
  hourly_wage: baseline.hourlyWage,
  wage_level: baseline.wageLevel,
  tariff_type_id: baseline.tariffTypeId,
  supplements: baseline.supplements,
  overtime: baseline.overtime,
  tax_enabled: baseline.taxEnabled,
  tax_percentage: baseline.taxPercentage,
  break_enabled: baseline.breakEnabled,
  break_method: baseline.breakMethod,
  break_threshold_hours: baseline.breakThresholdHours,
  break_deduction_minutes: baseline.breakDeductionMinutes,
  break_offset_minutes: baseline.breakOffsetMinutes,
});

/** PostAuthOnboardingView: purpose, job, wage, then the result of the save. */
export function PostAuthOnboarding() {
  const viewer = useViewer();
  const push = usePushSubscription();
  const prefs = useNotificationPreferences();
  const reduced = useReducedMotion();
  const setup = useOnboardingSetup();
  const funnel = useFunnel();
  const initial = useMemo(() => initialState(viewer.id), [viewer.id]);
  const today = useMemo(() => zonedISODate(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone), []);

  const [screen, setScreen] = useState<Screen>(initial.screen);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [jobName, setJobName] = useState(initial.jobName);
  const [jobColor, setJobColor] = useState(initial.jobColor);
  const [currency, setCurrencyState] = useState(initial.currency);
  const [draft, setDraft] = useState<WageDraft>(initial.draft);
  const [wageInitialized, setWageInitialized] = useState(initial.wageInitialized);
  const [friends, setFriends] = useState<{ saving: boolean; error: string | null }>({ saving: false, error: null });
  const [status, setStatus] = useState<SaveStatus>(IDLE);
  const [carriedStatus, setCarriedStatus] = useState<SaveStatus>(IDLE);
  const [finishError, setFinishError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<{ jobId: string; pay: CarriedShiftPay | null; assumptions: string } | null>(null);
  const finishing = useRef(false);
  const firstStage = useRef(true);

  const screenRef = useRef(screen);
  screenRef.current = screen;
  const go = useCallback((next: Screen) => {
    setDirection(ORDER.indexOf(next) >= ORDER.indexOf(screenRef.current) ? 1 : -1);
    setScreen(next);
  }, []);

  // saveProgressIfEditing: what the person typed survives a reload.
  useEffect(() => {
    if (screen === "loading" || screen === "result") return;
    onboardingDraft.save({
      screen,
      jobName,
      jobColor,
      currency,
      usePreset: draft.usePreset,
      wageLevel: draft.wageLevel,
      customWage: draft.customWage,
      wageAddition: draft.wageAddition,
      tariffTypeId: draft.tariffTypeId,
      wageInitialized,
    });
  }, [screen, jobName, jobColor, currency, draft.usePreset, draft.wageLevel, draft.customWage, draft.wageAddition, draft.tariffTypeId, wageInitialized]);

  useEffect(() => {
    if (screen !== "loading") void funnel.record(`postauth_${screen === "result" ? "success" : screen}`, viewer.id);
  }, [funnel, screen, viewer.id]);

  // The new screen takes focus, so a screen reader reads where it landed. AnimatePresence mounts it only
  // once the old screen has left, so the focus waits for its node, unless a field in it took focus first.
  const focusStage = useRef(false);
  useEffect(() => {
    if (firstStage.current) {
      firstStage.current = false;
      return;
    }
    focusStage.current = true;
    window.scrollTo({ top: 0 });
  }, [screen]);
  const stage = useCallback((node: HTMLDivElement | null) => {
    if (!node || !focusStage.current) return;
    focusStage.current = false;
    if (!node.contains(document.activeElement)) node.focus({ preventScroll: true });
  }, []);

  const selectFriends = useCallback(async () => {
    setFriends({ saving: true, error: null });
    const failed = (await setup.saveFriendsOnly(currency)) ?? (await setup.finish());
    if (!failed) void funnel.record("onboarding_completed", viewer.id);
    if (failed) {
      setFriends({ saving: false, error: failed });
      if (screenRef.current === "loading") go("purpose");
    }
  }, [setup, currency, go, funnel, viewer.id]);

  // Someone who opened a friend's invite came to see that friend, so setup skips the question.
  const startedInvite = useRef(false);
  useEffect(() => {
    if (!initial.invited || startedInvite.current || !setup.ready) return;
    startedInvite.current = true;
    void funnel.record("purpose_invited", viewer.id);
    void selectFriends();
  }, [initial.invited, setup.ready, selectFriends, funnel, viewer.id]);

  const setCurrency = (next: string) => {
    if (next === currency) return;
    const oldTier = currencyOption(currency).tier;
    const newTier = currencyOption(next).tier;
    setCurrencyState(next);
    setDraft((d) => {
      const canUseTariff = offersAgreements(next, null);
      return { ...d, canUseTariff, usePreset: canUseTariff && d.usePreset, ...(oldTier !== newTier ? { customWage: WAGE_TIERS[newTier].defaultValue } : {}) };
    });
  };

  const toWage = () => {
    // The wage starts at the currency's example rate, once.
    if (!wageInitialized) {
      setDraft((d) => ({ ...d, customWage: defaultHourlyWage(currency) }));
      setWageInitialized(true);
    }
    go("wage");
  };

  const save = async () => {
    go("result");
    setStatus({ kind: "saving" });
    setCarriedStatus(IDLE);
    setFinishError(null);
    const onAgreement = draft.canUseTariff && draft.usePreset;
    // Outside krone, pay is hours times the wage: no break, no tax (applySimpleSetupDefaults).
    const simple = !onAgreement && currency !== "kr";
    const baseline = baselineInput(simple ? { ...draft, breakEnabled: false, taxEnabled: false, taxPercentage: 0 } : { ...draft, taxPercentage: draft.taxEnabled ? draft.taxPercentage : 0 });
    const accountCurrency = onAgreement ? "kr" : currency;
    const result = await setup.saveSetup({
      jobName: jobName.trim() || t("jobs.defaultPlaceholderName"),
      jobColor,
      jobCurrency: accountCurrency,
      currency: accountCurrency,
      baseline,
    });
    if ("error" in result) {
      setStatus({ kind: "error", message: result.error });
      return;
    }
    preferredCurrency.clear();
    void funnel.record("onboarding_completed", viewer.id);
    void funnel.record(onAgreement ? "wage_tariff" : "wage_hourly", viewer.id);
    const carried = carriedShift.read();
    setOutcome({
      jobId: result.saved.job.id,
      pay: carried ? carriedShiftPay(carried, [snapshotOf(baseline, result.saved.job.id)], result.saved.job.currency || accountCurrency) : null,
      assumptions: payAssumptions({
        breakEnabled: baseline.breakEnabled,
        breakThresholdHours: baseline.breakThresholdHours,
        breakDeductionMinutes: baseline.breakDeductionMinutes,
        taxEnabled: baseline.taxEnabled,
        taxPercentage: baseline.taxPercentage,
        payrollDay: result.saved.job.payroll_day ?? DEMO_PAYROLL_DAY,
      }),
    });
    setStatus({ kind: "success" });
  };

  const finish = async (then?: string) => {
    if (finishing.current) return;
    finishing.current = true;
    setFinishError(null);
    const failed = await setup.finish(then);
    if (failed) {
      setFinishError(failed);
      finishing.current = false;
    }
  };

  const keepShift = async (shift: CarriedShift) => {
    if (!outcome) return;
    // The app asks for permission after a save that will have reminders. This is the one click a browser lets the prompt follow.
    if (wantsShiftReminders(prefs)) push.askForReminders();
    setCarriedStatus({ kind: "saving" });
    const failed = await setup.keepCarriedShift(shift, outcome.jobId);
    if (failed) {
      setCarriedStatus({ kind: "error", message: failed });
      return;
    }
    setCarriedStatus({ kind: "success" });
    void funnel.record("demo_shift_saved", viewer.id);
    await finish();
  };

  const content = (() => {
    switch (screen) {
      case "loading":
        return (
          <div className="grid min-h-[50dvh] place-items-center">
            <Spinner className="size-8 text-text-3" label={t("common.loading")} />
          </div>
        );
      case "purpose":
        return <PurposeScreen currency={currency} friendsSaving={friends.saving} friendsError={friends.error} onPay={() => { void funnel.record("purpose_pay", viewer.id); go("jobBasics"); }} onFriends={() => { void funnel.record("purpose_friends", viewer.id); void selectFriends(); }} />;
      case "jobBasics":
        return <JobBasicsScreen name={jobName} color={jobColor} onName={setJobName} onColor={setJobColor} onContinue={toWage} onBack={() => go("purpose")} />;
      case "wage":
        return <WageScreen draft={draft} setDraft={setDraft} currency={currency} onCurrency={setCurrency} today={today} ready={setup.ready} onContinue={() => void save()} onBack={() => go("jobBasics")} />;
      case "result":
        return (
          <ResultScreen
            status={status}
            carriedPay={outcome?.pay ?? null}
            carriedStatus={carriedStatus}
            assumptions={outcome?.assumptions ?? null}
            finishError={finishError}
            onRetry={() => void save()}
            onBack={() => go("wage")}
            onSaveCarried={() => outcome?.pay && void keepShift(outcome.pay.shift)}
            onDeclineCarried={() => {
              void funnel.record("demo_shift_dismissed", viewer.id);
              void finish();
            }}
            onAddFirstShift={() => void finish("/add")}
            onImport={() => void finish("/settings/calendar-import")}
            onFinish={() => void finish()}
          />
        );
    }
  })();

  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip bg-background">
      <main id="main" className="mx-auto flex w-full max-w-[460px] flex-1 flex-col px-5 pt-[max(3rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] md:pt-16">
        <AnimatePresence mode="wait" initial={false} custom={direction}>
          <OnboardingStage
            key={screen}
            ref={stage}
            tabIndex={-1}
            custom={direction}
            className="flex flex-1 flex-col outline-none"
            variants={{
              enter: (d: number) => ({ opacity: 0, x: reduced ? 0 : d * 28 }),
              center: { opacity: 1, x: 0, transition: { x: spring.page, opacity: fade.in } },
              // The old screen leaves faster than the new one arrives.
              exit: (d: number) => ({ opacity: 0, x: reduced ? 0 : d * -28, transition: fade.out }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
          >
            {content}
          </OnboardingStage>
        </AnimatePresence>
      </main>
    </div>
  );
}
