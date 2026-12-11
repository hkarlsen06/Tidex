import { useSignIn } from "@clerk/react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ChevronLeft, TriangleAlert, X } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { signupTerms } from "@/app/storage";
import { ErrorBanner, SuccessBanner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { LoadingOverlay } from "@/ui/LoadingOverlay";
import { Swap } from "@/ui/Swap";
import { useFunnel } from "@/features/onboarding/useFunnel";
import { PasswordToggle } from "./PasswordToggle";
import { clerkCode, clerkMessage, finalizeNavigate, isWrongCode, looksLikeEmail, stopIfOffline } from "./clerkErrors";
import {
  AuthHero,
  AuthScreen,
  PreAuthBackButton,
  CodeInput,
  CredentialGroup,
  CredentialInput,
  FieldError,
  FooterLinks,
  footerLink,
  OAuthButtons,
  OrSeparator,
  MessageSlot,
  RevealEmailButton,
  useStepStartsAtTop,
} from "./components";
import { authDraft, authNotice } from "./draft";
import { needsEmailCode } from "./secondFactor";

type FieldErrors = { email?: string; password?: string };

/** LoginView: Apple, Google, or email and password with an emailed second-factor code. */
export function SignIn() {
  const { signIn } = useSignIn();
  const navigate = useNavigate();
  const initial = authDraft.forSignIn();
  const [step, setStep] = useState<"input" | "code">("input");
  useStepStartsAtTop(step);
  const [showEmailForm, setShowEmailForm] = useState(initial.email !== "");
  const [email, setEmail] = useState(initial.email);
  const [password, setPassword] = useState(initial.password);
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(() => authNotice.take());
  const [success, setSuccess] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const funnel = useFunnel();
  useEffect(() => funnel.recordPreAuth("login_screen"), [funnel]);
  useEffect(() => signupTerms.clear(), []);
  useEffect(() => authDraft.set(email, password), [email, password]);

  // An Apple or Google attempt that needs another factor lands here with its sign-in pending.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current || !needsEmailCode(signIn.status, signIn.supportedSecondFactors)) return;
    resumed.current = true;
    // The callback's "didn't complete" notice is not this attempt's outcome.
    setError(null);
    setLoading(true);
    (async () => {
      const { error: sendError } = await signIn.mfa.sendEmailCode();
      setLoading(false);
      if (sendError) return setError(clerkMessage(sendError));
      setEmail(signIn.identifier ?? "");
      setStep("code");
    })();
  }, [signIn]);

  const clearMessages = () => {
    setError(null);
    setSuccess(null);
    setPrompt(null);
  };

  const finish = async () => {
    const { error: finalizeError } = await signIn.finalize({ navigate: finalizeNavigate });
    if (finalizeError) {
      setError(clerkMessage(finalizeError));
      setLoading(false);
    }
  };

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    clearMessages();
    const trimmed = email.trim();
    const errors: FieldErrors = {};
    if (!trimmed) errors.email = t("signup.errors.emailRequired");
    else if (!looksLikeEmail(trimmed)) errors.email = t("signup.errors.invalidEmail");
    if (!password) errors.password = t("login.errors.passwordRequired");
    setFieldErrors(errors);
    if (errors.email || errors.password || stopIfOffline(setError)) return;

    setLoading(true);
    const { error: signInError } = await signIn.password({ emailAddress: trimmed, password });
    if (signInError) {
      if (clerkCode(signInError) === "form_identifier_not_found") {
        setShowEmailForm(true);
        setPrompt(t("auth.error.userNotFound"));
      } else {
        setError(clerkMessage(signInError));
      }
      setLoading(false);
      return;
    }
    if (signIn.status === "complete") return finish();
    if (signIn.status === "needs_second_factor" || signIn.status === "needs_client_trust") {
      const hasEmailCode = needsEmailCode(signIn.status, signIn.supportedSecondFactors);
      const { error: sendError } = hasEmailCode ? await signIn.mfa.sendEmailCode() : { error: null };
      setLoading(false);
      if (!hasEmailCode) return setError(t("auth.error.sessionMissing"));
      if (sendError) return setError(clerkMessage(sendError));
      setCode("");
      setStep("code");
      return;
    }
    setLoading(false);
    setError(t("auth.error.sessionMissing"));
  };

  const verify = async (value = code) => {
    clearMessages();
    setCodeError(null);
    if (value.length === 0) return setCodeError(t("otp.errors.codeRequired"));
    if (value.length !== 6) return setCodeError(t("otp.errors.codeInvalid"));
    if (stopIfOffline(setError)) return;
    setLoading(true);
    const { error: verifyError } = await signIn.mfa.verifyEmailCode({ code: value });
    if (verifyError) {
      setLoading(false);
      setCode("");
      if (isWrongCode(clerkCode(verifyError))) setCodeError(t("signup.verify.errors.invalidCode"));
      else setError(clerkMessage(verifyError));
      return;
    }
    if (signIn.status === "complete") return finish();
    setLoading(false);
    setError(t("auth.error.sessionMissing"));
  };

  const resend = async () => {
    clearMessages();
    if (stopIfOffline(setError)) return;
    setLoading(true);
    const { error: sendError } = await signIn.mfa.sendEmailCode();
    setLoading(false);
    if (!sendError) return setSuccess(t("signup.verify.resendSent"));
    setError(clerkCode(sendError) === "too_many_requests" ? t("signup.verify.errors.tooManyRequests") : clerkMessage(sendError));
  };

  const oauth = async (strategy: "oauth_apple" | "oauth_google") => {
    clearMessages();
    if (stopIfOffline(setError)) return;
    setLoading(true);
    const { error: ssoError } = await signIn.sso({ strategy, redirectUrl: "/", redirectCallbackUrl: "/sso-callback" });
    if (ssoError) {
      setLoading(false);
      setError(clerkMessage(ssoError));
    }
  };

  const messages = (
    <MessageSlot message={prompt ?? error ?? success}>
      {prompt && (
        <div role="alert" className="rounded-md border border-danger/30 bg-danger/15 p-4">
          <div className="flex items-start gap-3">
            <TriangleAlert className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden />
            <p className="flex-1 text-subheadline text-text">{prompt}</p>
            <button
              type="button"
              onClick={() => setPrompt(null)}
              aria-label={t("common.dismiss")}
              className="-m-3 grid size-11 shrink-0 place-items-center text-text-3 transition-colors hover:text-text"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
          <Button block className="mt-4" onClick={() => navigate({ to: "/sign-up" })}>
            {t("login.createAccount")}
          </Button>
        </div>
      )}
      {error && <ErrorBanner onDismiss={() => setError(null)}>{error}</ErrorBanner>}
      {success && <SuccessBanner onDismiss={() => setSuccess(null)}>{success}</SuccessBanner>}
    </MessageSlot>
  );

  return (
    <AuthScreen>
      <LoadingOverlay loading={loading} />
      {/* The code step replaces the form as a new screen, so the two crossfade. */}
      <Swap id={step}>
        {step === "code" ? (
          <div className="flex flex-col gap-6">
            <div className="text-center">
              <h1 className="text-title3 font-semibold text-text">{t("otp.title")}</h1>
              <p className="mt-2 text-body text-text-2">{t("otp.subtitle", email.trim())}</p>
            </div>
            {messages}
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                void verify();
              }}
            >
              <div className="flex flex-col gap-1.5">
                <CodeInput value={code} onChange={setCode} onComplete={(v) => void verify(v)} invalid={!!codeError} disabled={loading} />
                <FieldError field="code">{codeError}</FieldError>
              </div>
              <Button type="submit" block disabled={loading || code.length < 6}>
                {t("otp.submitButton")}
              </Button>
            </form>
            <div className="flex flex-col items-center">
              <Button variant="plain" disabled={loading} onClick={resend}>
                {t("otp.resendCode")}
              </Button>
              <Button
                variant="plain"
                onClick={() => {
                  setStep("input");
                  setCode("");
                  setCodeError(null);
                  clearMessages();
                }}
              >
                <ChevronLeft className="size-4 rtl:-scale-x-100" aria-hidden />
                {t("otp.backToLogin")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            <PreAuthBackButton />
            <AuthHero title="login.title" />
            {messages}
            <div className="flex flex-col gap-4">
              <OAuthButtons onSelect={oauth} disabled={loading} />
              <OrSeparator />
              {/* The button opens the form in its place; everything under it slides down. */}
              <Swap id={showEmailForm ? "form" : "reveal"}>
                {showEmailForm ? (
                  <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
                    <div className="flex flex-col gap-1.5">
                      <CredentialGroup>
                        <CredentialInput
                          type="email"
                          name="email"
                          autoComplete="username"
                          inputMode="email"
                          autoCapitalize="none"
                          spellCheck={false}
                          placeholder={t("signup.email.placeholder")}
                          aria-label={t("signup.email.reveal")}
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          invalid={!!fieldErrors.email}
                          autoFocus={!email}
                        />
                        <CredentialInput
                          type={showPassword ? "text" : "password"}
                          name="password"
                          autoComplete="current-password"
                          placeholder={t("login.passwordPlaceholder")}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          invalid={!!fieldErrors.password}
                          trailing={<PasswordToggle visible={showPassword} onToggle={() => setShowPassword((v) => !v)} />}
                        />
                      </CredentialGroup>
                      <FieldError field="email">{fieldErrors.email}</FieldError>
                      <FieldError field="password">{fieldErrors.password}</FieldError>
                    </div>
                    <Button type="submit" block disabled={loading}>
                      {t("login.submitButton")}
                    </Button>
                  </form>
                ) : (
                  <RevealEmailButton onClick={() => setShowEmailForm(true)} />
                )}
              </Swap>
            </div>
            <FooterLinks>
              <Link to="/sign-up" className={footerLink}>
                {t("login.createAccount")}
              </Link>
              <Link to="/reset-password" className={footerLink}>
                {t("login.forgotPassword")}
              </Link>
            </FooterLinks>
          </div>
        )}
      </Swap>
    </AuthScreen>
  );
}
