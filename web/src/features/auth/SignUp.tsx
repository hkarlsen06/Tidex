import { useSignUp } from "@clerk/react";
import { Link } from "@tanstack/react-router";
import { type FormEvent, useEffect, useState } from "react";
import { t } from "@/i18n";
import { signupTerms } from "@/app/storage";
import { ErrorBanner, SuccessBanner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { LoadingOverlay } from "@/ui/LoadingOverlay";
import { Swap } from "@/ui/Swap";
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
  MessageSlot,
  OrSeparator,
  RevealEmailButton,
  TermsAgreement,
  useStepStartsAtTop,
} from "./components";
import { carriedShift } from "@/features/onboarding/storage";
import { authDraft } from "./draft";
import { useFunnel } from "@/features/onboarding/useFunnel";
import { PasswordToggle } from "./PasswordToggle";
import { useCooldown } from "./useCooldown";

type FieldErrors = Partial<Record<"firstName" | "lastName" | "email" | "password", string>>;

/** SignupView: Apple, Google, or name + email + password, then the emailed code. Records the terms. */
export function SignUp() {
  const { signUp } = useSignUp();
  const initial = authDraft.forSignUp();
  const [demoShift] = useState(() => carriedShift.read());
  const [step, setStep] = useState<"form" | "verify">("form");
  useStepStartsAtTop(step);
  const [showEmailForm, setShowEmailForm] = useState(initial.email !== "");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState(initial.email);
  const [password, setPassword] = useState(initial.password);
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const cooldown = useCooldown();

  const funnel = useFunnel();
  useEffect(() => funnel.recordPreAuth("signup_screen"), [funnel]);
  useEffect(() => authDraft.set(email, password), [email, password]);

  const clearMessages = () => {
    setError(null);
    setSuccess(null);
  };

  const finish = async () => {
    signupTerms.mark();
    const { error: finalizeError } = await signUp.finalize({ navigate: finalizeNavigate });
    if (finalizeError) {
      signupTerms.clear();
      setError(clerkMessage(finalizeError));
      setLoading(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    clearMessages();
    const trimmedEmail = email.trim();
    const errors: FieldErrors = {};
    if (!firstName.trim()) errors.firstName = t("signup.errors.firstNameRequired");
    if (!lastName.trim()) errors.lastName = t("signup.errors.lastNameRequired");
    if (!trimmedEmail) errors.email = t("signup.errors.emailRequired");
    else if (!looksLikeEmail(trimmedEmail)) errors.email = t("signup.errors.invalidEmail");
    if (!password) errors.password = t("signup.errors.passwordRequired");
    else if ([...password].length < 8) errors.password = t("signup.errors.passwordTooShort");
    setFieldErrors(errors);
    if (Object.keys(errors).length || stopIfOffline(setError)) return;

    setLoading(true);
    const { error: signUpError } = await signUp.password({
      emailAddress: trimmedEmail,
      password,
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      legalAccepted: true,
    });
    if (signUpError) {
      setLoading(false);
      setError(clerkMessage(signUpError));
      return;
    }
    if (signUp.status === "complete") return finish();
    const { error: sendError } = await signUp.verifications.sendEmailCode();
    setLoading(false);
    if (sendError) return setError(clerkMessage(sendError));
    setCode("");
    setStep("verify");
    cooldown.start();
  };

  const verify = async (value = code) => {
    clearMessages();
    setCodeError(null);
    if (value.length === 0) return setCodeError(t("otp.errors.codeRequired"));
    if (value.length !== 6) return setCodeError(t("otp.errors.codeInvalid"));
    if (stopIfOffline(setError)) return;
    setLoading(true);
    const { error: verifyError } = await signUp.verifications.verifyEmailCode({ code: value });
    if (verifyError) {
      setLoading(false);
      setCode("");
      const code = clerkCode(verifyError);
      if (isWrongCode(code)) setCodeError(t("signup.verify.errors.invalidCode"));
      else if (code === "too_many_requests") setError(t("signup.verify.errors.tooManyRequests"));
      else setError(clerkMessage(verifyError));
      return;
    }
    if (signUp.status === "complete") return finish();
    setLoading(false);
    setError(t("auth.error.sessionMissing"));
  };

  const resend = async () => {
    clearMessages();
    if (stopIfOffline(setError)) return;
    setLoading(true);
    const { error: sendError } = await signUp.verifications.sendEmailCode();
    setLoading(false);
    if (!sendError) {
      cooldown.start();
      return setSuccess(t("signup.verify.resendSent"));
    }
    if (clerkCode(sendError) === "too_many_requests") {
      cooldown.start();
      return setError(t("signup.verify.errors.tooManyRequests"));
    }
    setError(clerkMessage(sendError));
  };

  const oauth = async (strategy: "oauth_apple" | "oauth_google") => {
    clearMessages();
    if (stopIfOffline(setError)) return;
    setLoading(true);
    signupTerms.mark();
    const { error: ssoError } = await signUp.sso({ strategy, redirectUrl: "/", redirectCallbackUrl: "/sso-callback" });
    if (ssoError) {
      signupTerms.clear();
      setLoading(false);
      setError(clerkMessage(ssoError));
    }
  };

  const messages = (
    <MessageSlot message={error ?? success}>
      {error && <ErrorBanner onDismiss={() => setError(null)}>{error}</ErrorBanner>}
      {success && <SuccessBanner onDismiss={() => setSuccess(null)}>{success}</SuccessBanner>}
    </MessageSlot>
  );

  return (
    <AuthScreen>
      <LoadingOverlay loading={loading} />
      {/* The code step replaces the form as a new screen, so the two crossfade. */}
      <Swap id={step}>
        {step === "verify" ? (
          <div className="flex flex-col gap-6">
            <div className="text-center">
              <h1 className="text-title3 font-semibold text-text">{t("signup.verify.title")}</h1>
              <p className="mt-2 text-body text-text-2">{t("signup.verify.subtitle", email.trim())}</p>
              <p className="mt-2 text-footnote text-text-3">{t("signup.verify.hint")}</p>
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
              <Button variant="plain" disabled={loading || cooldown.secondsLeft > 0} onClick={resend} className="tabular">
                {cooldown.secondsLeft > 0 ? t("signup.verify.resendIn", cooldown.secondsLeft) : t("otp.resendCode")}
              </Button>
              <Button
                variant="plain"
                onClick={() => {
                  setStep("form");
                  setCode("");
                  setCodeError(null);
                  clearMessages();
                }}
              >
                {t("signup.verify.back")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            <PreAuthBackButton />
            <AuthHero title="signup.title" subtitle={demoShift ? t(demoShift.dates.length > 1 ? "signup.demoShift.many" : "signup.demoShift.one") : t("signup.subtitle")} />
            {messages}
            <div className="flex flex-col gap-4">
              <OAuthButtons onSelect={oauth} disabled={loading} />
              <OrSeparator />
              {/* The button opens the form in its place; everything under it slides down. */}
              <Swap id={showEmailForm ? "form" : "reveal"}>
                {showEmailForm ? (
                  <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="flex flex-col gap-1.5">
                        <CredentialGroup>
                          <CredentialInput
                            name="given-name"
                            autoComplete="given-name"
                            autoCapitalize="words"
                            placeholder={t("signup.firstNamePlaceholder")}
                            value={firstName}
                            onChange={(e) => setFirstName(e.target.value)}
                            invalid={!!fieldErrors.firstName}
                            autoFocus
                          />
                        </CredentialGroup>
                        <FieldError field="given-name">{fieldErrors.firstName}</FieldError>
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <CredentialGroup>
                          <CredentialInput
                            name="family-name"
                            autoComplete="family-name"
                            autoCapitalize="words"
                            placeholder={t("signup.lastNamePlaceholder")}
                            value={lastName}
                            onChange={(e) => setLastName(e.target.value)}
                            invalid={!!fieldErrors.lastName}
                          />
                        </CredentialGroup>
                        <FieldError field="family-name">{fieldErrors.lastName}</FieldError>
                      </div>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <CredentialGroup>
                        <CredentialInput
                          type="email"
                          name="email"
                          autoComplete="email"
                          inputMode="email"
                          autoCapitalize="none"
                          spellCheck={false}
                          placeholder={t("signup.email.placeholder")}
                          aria-label={t("signup.email.reveal")}
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          invalid={!!fieldErrors.email}
                        />
                        <CredentialInput
                          type={showPassword ? "text" : "password"}
                          name="new-password"
                          autoComplete="new-password"
                          placeholder={t("signup.passwordPlaceholder")}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          invalid={!!fieldErrors.password}
                          trailing={<PasswordToggle visible={showPassword} onToggle={() => setShowPassword((v) => !v)} />}
                        />
                      </CredentialGroup>
                      <FieldError field="email">{fieldErrors.email}</FieldError>
                      <FieldError field="new-password">{fieldErrors.password}</FieldError>
                    </div>
                    <div id="clerk-captcha" />
                    <Button type="submit" block disabled={loading}>
                      {t("signup.submitButton")}
                    </Button>
                  </form>
                ) : (
                  <RevealEmailButton onClick={() => setShowEmailForm(true)} />
                )}
              </Swap>
              <TermsAgreement />
            </div>
            <FooterLinks>
              <Link to="/sign-in" className={footerLink}>
                {t("signup.login")}
              </Link>
            </FooterLinks>
          </div>
        )}
      </Swap>
    </AuthScreen>
  );
}
