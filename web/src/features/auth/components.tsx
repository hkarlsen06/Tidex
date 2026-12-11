import { sampleMonthlyNet } from "@payroll/samplePay";
import { OTPInput, OTPInputGroup, OTPInputSlot } from "@ui-sdk/react/otp-input";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, Mail } from "lucide-react";
import { useAnimate, useReducedMotion } from "motion/react";
import { type InputHTMLAttributes, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { currentLanguage, type MessageKey, t } from "@/i18n";
import { legalUrl } from "@/app/terms";
import { preAuth, welcomeHandoff } from "@/features/onboarding/storage";
import { cn } from "@/ui/cn";
import { Collapse } from "@/ui/Collapse";
import { defaultHourlyWage, detectDefaultCurrency } from "@/ui/currency";
import { Logo } from "@/ui/Logo";
import { formatMoney } from "@/ui/format";

/**
 * PreAuthBackButton: back to Welcome, which shows again from then on (restartPreAuthOnboarding).
 * The negative margin puts the chevron's ink, not its 44 px tap area, on the content edge.
 */
export function PreAuthBackButton() {
  return (
    <Link
      to="/welcome"
      onClick={() => preAuth.restart()}
      aria-label={t("common.back")}
      data-testid="auth.back"
      className="-ms-4.5 -mb-4 grid size-11 place-items-center self-start rounded-full text-text transition-[background-color,opacity] duration-100 hover:bg-surface-2 active:opacity-60"
    >
      <ChevronLeft className="size-6 rtl:-scale-x-100" aria-hidden />
    </Link>
  );
}

/** A signed-out screen. Arriving from Welcome, which fades out as it leaves, it fades in. */
export function AuthScreen({ children }: { children: ReactNode }) {
  const [arriving] = useState(welcomeHandoff.recent);
  return <div className={arriving ? "animate-fade-in" : undefined}>{children}</div>;
}

/** AuthHeroVisual: logo, a ghosted paycheck with a typical month's pay, title, subtitle. */
export function AuthHero({ title, subtitle }: { title: MessageKey; subtitle?: ReactNode }) {
  const currency = localStorageCurrency() ?? detectDefaultCurrency();
  const amount = formatMoney(sampleMonthlyNet(defaultHourlyWage(currency)), currency);
  const bar = "rounded-[3px] bg-text-3/20";
  return (
    <div className="flex flex-col items-center gap-6 text-center">
      <Logo size={56} />
      <div aria-hidden className="w-[280px] rounded-2xl border border-separator bg-surface px-6 py-5">
        <div className={cn(bar, "mx-auto h-2 w-20 rounded-xxs")} />
        <p className="mt-3 text-amount font-semibold text-text tabular">{amount}</p>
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
      <div>
        <h1 className="text-title3 font-semibold text-text">{t(title)}</h1>
        {subtitle && <p className="mt-2 text-body text-text-2">{subtitle}</p>}
      </div>
    </div>
  );
}

const localStorageCurrency = () => {
  try {
    return localStorage.getItem("preAuthPreferredCurrency");
  } catch {
    return null;
  }
};

export function AppleLogo({ className = "h-5 w-[17px]" }: { className?: string }) {
  return (
    <svg viewBox="0 0 17 20" className={className} aria-hidden fill="currentColor">
      <path d="M14.04 10.63c-.02-2.3 1.88-3.4 1.96-3.46-1.07-1.56-2.73-1.78-3.32-1.8-1.41-.14-2.76.83-3.47.83-.72 0-1.82-.81-3-.79-1.54.02-2.96.9-3.75 2.27-1.6 2.78-.41 6.89 1.15 9.14.76 1.1 1.67 2.34 2.86 2.3 1.15-.05 1.58-.74 2.97-.74 1.38 0 1.77.74 2.98.72 1.23-.02 2.01-1.12 2.76-2.23.87-1.28 1.23-2.52 1.25-2.58-.03-.01-2.4-.92-2.42-3.66ZM11.77 3.88c.63-.77 1.06-1.83.94-2.88-.91.04-2.02.61-2.67 1.37-.58.67-1.1 1.76-.96 2.79 1.02.08 2.06-.52 2.69-1.28Z" />
    </svg>
  );
}

export function GoogleLogo({ className = "size-[18px]" }: { className?: string }) {
  return (
    <svg viewBox="0 0 18 18" className={className} aria-hidden>
      <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.83.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z" />
      <path fill="#FBBC05" d="M3.97 10.72A5.4 5.4 0 0 1 3.68 9c0-.6.1-1.18.29-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.05l3.01-2.33Z" />
      <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z" />
    </svg>
  );
}

// The press is Button's: it sinks in 100 ms and springs back on release.
const oauthButton =
  "flex min-h-[50px] w-full items-center justify-center gap-3 rounded-full border border-black/16 bg-black px-6 py-3 text-callout font-semibold text-white transition-[scale,opacity] duration-200 ease-spring enabled:active:scale-[0.97] enabled:active:opacity-90 enabled:active:duration-100 enabled:active:ease-out disabled:opacity-50 motion-reduce:enabled:active:scale-100 dark:border-transparent dark:bg-white dark:text-black";

/** Apple first, then Google; black in light mode and white in dark, like OAuthButtonsView. */
export function OAuthButtons({
  onSelect,
  disabled,
  appleLabel = "oauth.continueWithApple",
  googleLabel = "oauth.continueWithGoogle",
}: {
  onSelect: (strategy: "oauth_apple" | "oauth_google") => void;
  disabled?: boolean;
  appleLabel?: MessageKey;
  googleLabel?: MessageKey;
}) {
  return (
    <div className="flex flex-col gap-3">
      <button type="button" className={oauthButton} disabled={disabled} onClick={() => onSelect("oauth_apple")}>
        <AppleLogo />
        {t(appleLabel)}
      </button>
      <button type="button" className={oauthButton} disabled={disabled} onClick={() => onSelect("oauth_google")}>
        <span className="grid size-6 place-items-center rounded-full bg-white">
          <GoogleLogo />
        </span>
        {t(googleLabel)}
      </button>
    </div>
  );
}

export function OrSeparator() {
  return (
    <div className="flex items-center gap-3 py-2 text-footnote text-text-3" role="separator">
      <span className="h-px flex-1 bg-separator" />
      {t("login.separator")}
      <span className="h-px flex-1 bg-separator" />
    </div>
  );
}

export function RevealEmailButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="pressable flex min-h-[50px] w-full items-center justify-center gap-2 rounded-full bg-surface-2 px-4 py-2 text-body font-medium text-text-2 hover:bg-surface-2/70"
    >
      <Mail className="size-5" aria-hidden />
      {t("signup.email.reveal")}
    </button>
  );
}

/** Inputs stacked in one bordered group with dividers, like the iOS credential fields. */
export function CredentialGroup({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-surface transition-[border-color] focus-ring-within focus-within:border-brand has-[[aria-invalid=true]]:not-focus-within:border-danger [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-separator">
      {children}
    </div>
  );
}

/** The id of the FieldError for the input named `name`. */
const errorId = (name: string) => `${name}-error`;

/**
 * One row of a CredentialGroup. The placeholder doubles as the accessible name, as on iOS. While
 * invalid, the input points at the FieldError for its `name`.
 */
export function CredentialInput({
  invalid,
  trailing,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { name: string; invalid?: boolean; trailing?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 px-4">
      <input
        {...props}
        aria-label={props["aria-label"] ?? props.placeholder}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? errorId(props.name) : undefined}
        className="min-h-12 min-w-0 flex-1 bg-transparent py-3 text-body text-text outline-none placeholder:text-text-3"
      />
      {trailing}
    </div>
  );
}

/**
 * A step is a new screen, so it starts at the top. Without this, Safari on iOS keeps the scroll and keyboard
 * pan the last step left, and the next step's title and code boxes open above the visible area.
 */
export function useStepStartsAtTop(step: string) {
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo(0, 0);
  }, [step]);
}

/**
 * A ref for the screen's banners, which sit above the form. When a new message shows, it scrolls into
 * view, because Safari on iOS keeps the form in view over the keyboard and leaves the banner above the screen.
 */
function useMessageInView(message: string | null) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (message) ref.current?.scrollIntoView({ block: "nearest" });
  }, [message]);
  return ref;
}

/**
 * The screen's banners, in a column with a 24 px gap. They open and close with the gap, and a new
 * `message` scrolls them into view (useMessageInView).
 */
export function MessageSlot({ message, children }: { message: string | null; children: ReactNode }) {
  const ref = useMessageInView(message);
  return (
    <Collapse open={message !== null} gap={24}>
      <div ref={ref} className="flex flex-col gap-6">
        {children}
      </div>
    </Collapse>
  );
}

/** Six digit boxes for an emailed code; pastes and autofill fill every box and submit. */
export function CodeInput({
  value,
  onChange,
  onComplete,
  invalid,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  onComplete: (value: string) => void;
  invalid?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  const reduce = useReducedMotion();
  const [scope, animate] = useAnimate<HTMLDivElement>();
  // A wrong or missing code shakes the boxes, like a rejected passcode.
  useEffect(() => {
    if (invalid && !reduce && scope.current) void animate(scope.current, { x: [0, -8, 8, -5, 5, -2, 0] }, { duration: 0.35, ease: "easeOut" });
  }, [invalid, reduce, animate, scope]);
  return (
    <div ref={scope}>
      <OTPInput
        id={id}
        value={value}
        onValueChange={(v) => onChange(v)}
        onValueCommit={(v) => onComplete(v)}
        maxLength={6}
        pattern="digits"
        inputMode="numeric"
        autoComplete="one-time-code"
        textAlign="center"
        disabled={disabled}
        aria-label={t("security.password.otpLabel")}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? errorId("code") : undefined}
        autoFocus
        className="flex justify-center"
      >
        <OTPInputGroup className="flex gap-2">
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <OTPInputSlot
              key={index}
              index={index}
              className={cn(
                "grid h-14 w-11 place-items-center rounded-lg border bg-surface font-mono text-[1.5rem] font-semibold text-text transition-[border-color] sm:w-12",
                invalid ? "border-danger" : "border-border data-active:border-2 data-active:border-brand",
              )}
            />
          ))}
        </OTPInputGroup>
      </OTPInput>
    </div>
  );
}

/** TermsAgreementView: "By continuing, you agree to the terms of service and privacy policy". */
export function TermsAgreement() {
  const language = currentLanguage();
  const link = "text-link underline underline-offset-2";
  return (
    <p className="text-center text-footnote text-text-2">
      {t("signup.terms.prefix")}{" "}
      <a className={link} href={legalUrl("terms", language)} target="_blank" rel="noreferrer">
        {t("signup.terms.termsLink")}
      </a>{" "}
      {t("signup.terms.and")}{" "}
      <a className={link} href={legalUrl("privacy", language)} target="_blank" rel="noreferrer">
        {t("signup.terms.privacyLink")}
      </a>
    </p>
  );
}

/**
 * The error under the input named `field`. role=alert, because a polite live region that mounts
 * with its text already in it is often not read out.
 */
export function FieldError({ field, children, gap = 6 }: { field: string; children?: ReactNode; /** The column's gap in px. */ gap?: number }) {
  return (
    <Collapse open={!!children} gap={gap}>
      <p id={errorId(field)} className="px-1 text-caption text-danger" role="alert">
        {children}
      </p>
    </Collapse>
  );
}

export function FooterLinks({ children }: { children: ReactNode }) {
  return <div className="flex items-center justify-center [&>*:not(:last-child)]:border-e [&>*:not(:last-child)]:border-separator">{children}</div>;
}

export const footerLink =
  "flex min-h-11 flex-1 items-center justify-center px-3 text-subheadline font-semibold text-link transition-opacity duration-100 hover:underline active:opacity-60";
