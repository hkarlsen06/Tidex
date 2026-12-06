import { sampleMonthlyNet } from "@payroll";
import { useNavigate } from "@tanstack/react-router";
import { motion, useReducedMotion } from "motion/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { cn, defaultHourlyWage, formatMoney, Logo } from "@/ui";
import { DemoScreen } from "./DemoScreen";
import { useFunnel } from "./useFunnel";
import { CurrencyCapsule, OnboardingButton } from "./parts";
import { type CarriedShift, carriedShift, preAuth, preferredCurrency, startingCurrency } from "./storage";

const FADE_OUT_MS = 320;

/** OnboardingView: Welcome, then the add-shift demo, both on the one route. Leaving fades out. */
export function PreAuthOnboarding({ step }: { step: "welcome" | "demo" }) {
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const [currency, setCurrency] = useState(startingCurrency);
  const [leaving, setLeaving] = useState(false);
  const timer = useRef<number>(undefined);
  const funnel = useFunnel();

  useEffect(() => {
    funnel.recordPreAuth(step === "welcome" ? "welcome" : "add_shift_simulator");
  }, [funnel, step]);

  useEffect(() => {
    preferredCurrency.write(currency);
  }, [currency]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  // completePreAuthOnboarding: the flag is set as the page is left, towards Log in or Sign up.
  const leave = (to: "/sign-in" | "/sign-up") => {
    preAuth.complete();
    setLeaving(true);
    timer.current = window.setTimeout(() => void navigate({ to }), reduced ? 0 : FADE_OUT_MS);
  };

  return (
    <div className={cn("min-h-dvh bg-background transition-opacity duration-300 motion-reduce:transition-none", leaving && "pointer-events-none opacity-0")}>
      {step === "welcome" ? (
        <WelcomeScreen
          currency={currency}
          onCurrency={setCurrency}
          onContinue={() => void navigate({ to: "/welcome", search: { step: "demo" } })}
          onLogin={() => leave("/sign-in")}
        />
      ) : (
        <DemoScreen
          currency={currency}
          onCurrency={setCurrency}
          onBack={() => void navigate({ to: "/welcome", search: { step: undefined } })}
          onSkip={() => {
            funnel.recordPreAuth("demo_skipped");
            carriedShift.clear();
            leave("/sign-up");
          }}
          onSave={(shift: CarriedShift) => {
            funnel.recordPreAuth("demo_shift_added");
            carriedShift.write(shift);
            leave("/sign-up");
          }}
        />
      )}
    </div>
  );
}

function Reveal({ delay, children, className }: { delay: number; children: ReactNode; className?: string }) {
  return (
    <motion.div className={className} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay, ease: "easeOut" }}>
      {children}
    </motion.div>
  );
}

/** A paycheck outline with a typical month's pay, faded out towards the bottom. */
function GhostPaycheck({ currency }: { currency: string }) {
  const amount = formatMoney(sampleMonthlyNet(defaultHourlyWage(currency)), currency);
  const bar = "rounded-[3px] bg-text-2/70";
  return (
    <div aria-hidden className="relative w-[280px] shrink-0 opacity-90 blur-[0.5px]">
      <div className="rounded-2xl border border-separator bg-surface px-6 py-5">
        <div className={cn(bar, "mx-auto h-2 w-20 rounded-xxs")} />
        <p className="mt-3 text-center text-amount font-semibold text-link tabular">{amount}</p>
        <div className="mt-4 space-y-2">
          {[
            [80, 55],
            [65, 50],
            [90, 60],
          ].map(([l, r]) => (
            <div key={l} className="flex justify-between">
              <div className={cn(bar, "h-1.5")} style={{ width: l }} />
              <div className={cn(bar, "h-1.5")} style={{ width: r }} />
            </div>
          ))}
        </div>
      </div>
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[180px] rounded-2xl bg-gradient-to-b from-background via-background/60 to-transparent" />
    </div>
  );
}

function WelcomeScreen({ currency, onCurrency, onContinue, onLogin }: { currency: string; onCurrency(currency: string): void; onContinue(): void; onLogin(): void }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[820px] flex-col px-5 min-[700px]:max-w-[734px]">
      <header className="flex items-center justify-between pt-[max(1.25rem,env(safe-area-inset-top))] pb-6">
        <Logo size={54} />
        <CurrencyCapsule value={currency} onChange={onCurrency} />
      </header>
      <main id="main" className="flex flex-1 flex-col items-center justify-center gap-10 pb-6 min-[700px]:flex-row min-[700px]:justify-between min-[700px]:gap-16">
        <div className="flex max-w-[350px] flex-col gap-3 min-[700px]:flex-1">
          <Reveal delay={0}>
            <h1 className="text-[2.5rem] leading-[1.05] font-bold tracking-tight text-balance text-text min-[700px]:text-[2.75rem]">{t("onboarding.welcome.title")}</h1>
          </Reveal>
          <Reveal delay={0.08} className="flex flex-col gap-3">
            <p className="text-title3 leading-snug text-text-2">{t("onboarding.welcome.subtitle")}</p>
            <p className="text-footnote font-medium text-link">{t("onboarding.welcome.free")}</p>
          </Reveal>
        </div>
        <Reveal delay={0.16}>
          <GhostPaycheck currency={currency} />
        </Reveal>
      </main>
      <footer className="mx-auto flex w-full max-w-[420px] flex-col gap-2 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <OnboardingButton onClick={onContinue} data-testid="onboarding.welcome.continue">
          {t("common.continue")}
        </OnboardingButton>
        <button type="button" onClick={onLogin} className="min-h-11 rounded-full px-3 py-2 text-center text-subheadline font-semibold text-link">
          {t("onboarding.getstarted.login")}
        </button>
      </footer>
    </div>
  );
}
