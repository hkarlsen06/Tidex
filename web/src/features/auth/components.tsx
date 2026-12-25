import { OTPInput, OTPInputGroup, OTPInputSlot } from "@ui-sdk/react/otp-input";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, Mail } from "lucide-react";
import { useAnimate, useReducedMotion } from "motion/react";
import { type ComponentProps, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { currentLanguage, type MessageKey, t } from "@/i18n";
import { legalUrl } from "@/app/terms";
import { PaycheckPreview } from "@/features/onboarding/PaycheckPreview";
import { preAuth, startingCurrency, welcomeHandoff } from "@/features/onboarding/storage";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { Collapse } from "@/ui/Collapse";
import { FieldShell, TextField } from "@/ui/Field";
import { Logo } from "@/ui/Logo";

/**
 * PreAuthBackButton: back to Welcome, which shows again from then on (restartPreAuthOnboarding).
 */
export function PreAuthBackButton() {
  return (
    <Link
      to="/welcome"
      onClick={() => preAuth.restart()}
      aria-label={t("common.back")}
      data-testid="auth.back"
      className="pressable absolute start-0 top-1.5 grid h-11 w-[46px] place-items-center rounded-full text-text-2 hover:text-text active:opacity-70"
    >
      <span className="grid h-[34px] w-full place-items-center rounded-full bg-surface-2">
        <ChevronLeft className="size-5 rtl:-scale-x-100" aria-hidden />
      </span>
    </Link>
  );
}

/** A signed-out screen. Arriving from Welcome, which fades out as it leaves, it fades in. */
export function AuthScreen({ children }: { children: ReactNode }) {
  const [arriving] = useState(welcomeHandoff.recent);
  return <div className={cn("wrap-anywhere", arriving && "animate-fade-in")}>{children}</div>;
}

/** AuthHeroVisual shows the same sample pay as Welcome. */
export function AuthHero({ title, subtitle }: { title: MessageKey; subtitle?: ReactNode }) {
  const currency = startingCurrency();
  return (
    <div className="flex flex-col items-center gap-5 text-center">
      <Logo size={56} />
      <PaycheckPreview currency={currency} />
      <div>
        <h1 className="text-title font-bold text-balance text-text">{t(title)}</h1>
        {subtitle && <p className="mt-2 text-body text-pretty text-text-2">{subtitle}</p>}
      </div>
    </div>
  );
}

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

const methodButton =
  "press-control flex min-h-[50px] w-full items-center justify-center rounded-full px-[max(1.5rem,8%)] py-3 text-center text-callout font-semibold wrap-anywhere disabled:cursor-not-allowed disabled:opacity-60 [&>svg]:shrink-0";
const oauthButton = cn(methodButton, "gap-3 border border-black/16 bg-black text-white enabled:hover:opacity-90 dark:border-transparent dark:bg-white dark:text-black");

/** Apple first, then Google; black in light mode and white in dark, like OAuthButtonsView. */
export function OAuthButtons({
  onSelect,
  disabled,
}: {
  onSelect: (strategy: "oauth_apple" | "oauth_google") => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3">
      <button type="button" className={oauthButton} disabled={disabled} onClick={() => onSelect("oauth_apple")}>
        <AppleLogo />
        {t("oauth.continueWithApple")}
      </button>
      <button type="button" className={oauthButton} disabled={disabled} onClick={() => onSelect("oauth_google")}>
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-white">
          <GoogleLogo />
        </span>
        {t("oauth.continueWithGoogle")}
      </button>
    </div>
  );
}

export function OrSeparator() {
  return (
    <div className="flex items-center gap-4 text-subheadline text-text-3" role="separator">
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
      className={cn(methodButton, "gap-2 bg-surface-2 text-text-2 shadow-[inset_0_0_0_1px_var(--tx-border)] hover:bg-text/10 hover:text-text")}
    >
      <Mail className="size-5" aria-hidden />
      {t("signup.email.reveal")}
    </button>
  );
}

/** The placeholder names the field unless it shows an example, such as an email address. */
export function CredentialInput(props: ComponentProps<typeof TextField>) {
  return <TextField {...props} aria-label={props["aria-label"] ?? props.placeholder} />;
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

/** The emailed-code step's form: `header`, the six boxes, the button and whatever follows it. */
export function CodeForm({ code, onCode, onVerify, error, loading, header, children }: {
  code: string;
  onCode: (code: string) => void;
  /** Called with the code when the last box fills, and without one from the button. */
  onVerify: (code?: string) => Promise<void>;
  error: string | null;
  loading: boolean;
  header?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void onVerify();
      }}
    >
      {header}
      <CodeInput value={code} onChange={onCode} onComplete={(v) => void onVerify(v)} error={error} disabled={loading} />
      <Button type="submit" block disabled={loading || code.length < 6}>
        {t("otp.submitButton")}
      </Button>
      {children}
    </form>
  );
}

/** Six digit boxes for an emailed code; pastes and autofill fill every box and submit. */
function CodeInput({
  value,
  onChange,
  onComplete,
  error,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  onComplete: (value: string) => void;
  error?: string | null;
  disabled?: boolean;
}) {
  const id = useId();
  const invalid = !!error;
  const reduce = useReducedMotion();
  const [scope, animate] = useAnimate<HTMLDivElement>();
  // A wrong or missing code shakes the boxes, like a rejected passcode.
  useEffect(() => {
    if (invalid && !reduce && scope.current) void animate(scope.current, { x: [0, -8, 8, -5, 5, -2, 0] }, { duration: 0.35, ease: "easeOut" });
  }, [invalid, reduce, animate, scope]);
  return (
    <FieldShell id={id} error={error}>
      {(aria) => (
        <div ref={scope}>
          <OTPInput
            {...aria}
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
            autoFocus
            className="flex w-full justify-center"
          >
            <OTPInputGroup className="grid w-full max-w-[20.5rem] grid-cols-6 gap-1.5 sm:gap-2">
              {[0, 1, 2, 3, 4, 5].map((index) => (
                <OTPInputSlot
                  key={index}
                  index={index}
                  className={cn(
                    "ms-0 grid h-14 w-full min-w-0 place-items-center rounded-lg border bg-surface font-mono text-[1.5rem] font-semibold tabular-nums text-text transition-[border-color,box-shadow] data-active:outline-hidden",
                    invalid ? "border-danger data-active:shadow-[inset_0_0_0_1px_var(--tx-danger)]" : "border-border data-active:border-focus data-active:shadow-[inset_0_0_0_1px_var(--tx-focus)]",
                  )}
                />
              ))}
            </OTPInputGroup>
          </OTPInput>
        </div>
      )}
    </FieldShell>
  );
}

/** TermsAgreementView: "By continuing, you agree to the terms of service and privacy policy". */
export function TermsAgreement() {
  const language = currentLanguage();
  const link = "rounded-xxs text-link underline underline-offset-2 transition-colors hover:text-text active:text-text-2";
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

export function FooterLinks({ children }: { children: ReactNode }) {
  return <div className="flex items-center justify-center [&>*:not(:last-child)]:border-e [&>*:not(:last-child)]:border-separator">{children}</div>;
}

export const footerLink =
  "flex min-h-11 min-w-0 flex-1 items-center justify-center px-3 text-center text-subheadline font-semibold text-balance wrap-anywhere text-link transition-opacity duration-100 hover:underline active:opacity-60";
