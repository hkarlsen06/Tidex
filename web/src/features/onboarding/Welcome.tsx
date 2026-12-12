import { useNavigate } from "@tanstack/react-router";
import { useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { cn, Logo } from "@/ui";
import { FadeIn } from "@/ui/Reveal";
import { WIDE } from "@/ui/useMediaQuery";
import { DemoScreen } from "./DemoScreen";
import { PaycheckPreview } from "./PaycheckPreview";
import { useFunnel } from "./useFunnel";
import { CurrencyCapsule, linkButton, OnboardingButton } from "./parts";
import { type CarriedShift, carriedShift, preAuth, preferredCurrency, startingCurrency, welcomeHandoff } from "./storage";

/** Longer than the 150 ms fade out, in case its transitionend never comes. */
const FADE_OUT_MS = 250;

/**
 * Welcome and the demo move like pages, as OnboardingView slides them: a view transition, so the
 * page that leaves is a snapshot and only one page is ever in the document. Wide screens crossfade.
 */
const pageTurn = (direction: "push" | "pop", reduced: boolean | null) => (reduced ? false : matchMedia(WIDE).matches ? true : { types: [direction] });

/** OnboardingView: Welcome, then the add-shift demo, both on the one route. Leaving fades out. */
export function PreAuthOnboarding({ step }: { step: "welcome" | "demo" }) {
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const [currency, setCurrency] = useState(startingCurrency);
  const [leaving, setLeaving] = useState(false);
  const timer = useRef<number>(undefined);
  const destination = useRef<"/sign-in" | "/sign-up" | null>(null);
  const funnel = useFunnel();

  useEffect(() => {
    funnel.recordPreAuth(step === "welcome" ? "welcome" : "add_shift_simulator");
  }, [funnel, step]);

  useEffect(() => {
    preferredCurrency.write(currency);
  }, [currency]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  // completePreAuthOnboarding: the flag is set as the page is left, towards Log in or Sign up.
  // The page fades out, and Log in or Sign up fade in once it has gone (welcomeHandoff).
  const leave = (to: "/sign-in" | "/sign-up") => {
    preAuth.complete();
    welcomeHandoff.mark();
    setLeaving(true);
    destination.current = to;
    timer.current = window.setTimeout(arrive, reduced ? 0 : FADE_OUT_MS);
  };
  const arrive = () => {
    const to = destination.current;
    if (!to) return;
    destination.current = null;
    window.clearTimeout(timer.current);
    void navigate({ to });
  };

  return (
    <div
      inert={leaving}
      className={cn("min-h-dvh bg-background transition-opacity duration-150 ease-in motion-reduce:transition-none", leaving && "pointer-events-none opacity-0")}
      onTransitionEnd={(event) => event.target === event.currentTarget && event.propertyName === "opacity" && arrive()}
    >
      {step === "welcome" ? (
        <WelcomeScreen
          currency={currency}
          onCurrency={setCurrency}
          onContinue={() => void navigate({ to: "/welcome", search: { step: "demo" }, viewTransition: pageTurn("push", reduced) })}
          onLogin={() => leave("/sign-in")}
        />
      ) : (
        <DemoScreen
          currency={currency}
          onCurrency={setCurrency}
          onBack={() => void navigate({ to: "/welcome", search: { step: undefined }, viewTransition: pageTurn("pop", reduced) })}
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

function WelcomeScreen({ currency, onCurrency, onContinue, onLogin }: { currency: string; onCurrency(currency: string): void; onContinue(): void; onLogin(): void }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[734px] flex-col px-5">
      <header className="flex items-center justify-between pt-[max(1.25rem,env(safe-area-inset-top))] pb-6">
        <Logo size={54} />
        <CurrencyCapsule value={currency} onChange={onCurrency} />
      </header>
      <main id="main" className="flex flex-1 flex-col items-center justify-center gap-[clamp(1rem,5dvh,2.5rem)] pb-6 min-[700px]:flex-row min-[700px]:justify-between min-[700px]:gap-16">
        <div className="flex min-w-0 max-w-[350px] flex-col gap-3 min-[700px]:flex-1">
          <FadeIn>
            <h1 className="text-[2.5rem] leading-[1.05] font-bold tracking-tight text-balance wrap-anywhere text-text min-[700px]:text-[2.75rem]">{t("onboarding.welcome.title")}</h1>
          </FadeIn>
          <FadeIn delay={0.06} className="flex flex-col gap-3">
            <p className="text-body leading-snug text-pretty text-text-2">{t("onboarding.welcome.subtitle")}</p>
            <p className="text-footnote font-medium text-link">{t("onboarding.welcome.free")}</p>
          </FadeIn>
        </div>
        <FadeIn delay={0.12} className="w-full max-w-[280px]">
          <PaycheckPreview currency={currency} />
        </FadeIn>
      </main>
      <footer className="mx-auto flex w-full max-w-[420px] flex-col gap-2 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <OnboardingButton onClick={onContinue} data-testid="onboarding.welcome.continue">
          {t("common.continue")}
        </OnboardingButton>
        <button type="button" onClick={onLogin} className={cn(linkButton, "py-2 text-center")}>
          {t("onboarding.getstarted.login")}
        </button>
      </footer>
    </div>
  );
}
