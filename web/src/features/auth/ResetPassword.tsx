import { useSignIn } from "@clerk/react";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, KeyRound } from "lucide-react";
import { type FormEvent, useState } from "react";
import { t } from "@/i18n";
import { ErrorBanner, SuccessBanner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { LoadingOverlay } from "@/ui/LoadingOverlay";
import { Swap } from "@/ui/Swap";
import { clerkCode, clerkMessage, finalizeNavigate, isWrongCode, looksLikeEmail, stopIfOffline } from "./clerkErrors";
import { CodeInput, CredentialGroup, CredentialInput, FieldError, FooterLinks, footerLink, MessageSlot, useStepStartsAtTop } from "./components";
import { authDraft } from "./draft";
import { PasswordToggle } from "./PasswordToggle";

type Step = "email" | "code" | "newPassword";

/** ResetPasswordView: email, emailed code, new password; Clerk signs the person in at the end. */
export function ResetPassword() {
  const { signIn } = useSignIn();
  const [step, setStep] = useState<Step>("email");
  useStepStartsAtTop(step);
  const [email, setEmail] = useState(() => authDraft.forSignUp().email);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const clearMessages = () => {
    setError(null);
    setSuccess(null);
    setFieldError(null);
    setConfirmError(null);
  };

  const sendCode = async (e?: FormEvent) => {
    e?.preventDefault();
    clearMessages();
    const trimmed = email.trim();
    if (!trimmed) return setFieldError(t("signup.errors.emailRequired"));
    if (!looksLikeEmail(trimmed)) return setFieldError(t("signup.errors.invalidEmail"));
    if (stopIfOffline(setError)) return;
    setLoading(true);
    const created = await signIn.create({ identifier: trimmed });
    const sent = created.error ? created : await signIn.resetPasswordEmailCode.sendCode();
    setLoading(false);
    if (sent.error) return setError(clerkMessage(sent.error));
    setCode("");
    setStep("code");
  };

  const resend = async () => {
    clearMessages();
    if (stopIfOffline(setError)) return;
    setLoading(true);
    const { error: sendError } = await signIn.resetPasswordEmailCode.sendCode();
    setLoading(false);
    if (!sendError) return setSuccess(t("resetPassword.success.otpResent"));
    setError(clerkCode(sendError) === "too_many_requests" ? t("signup.verify.errors.tooManyRequests") : clerkMessage(sendError));
  };

  const verify = async (value = code) => {
    clearMessages();
    if (value.length === 0) return setFieldError(t("otp.errors.codeRequired"));
    if (value.length !== 6) return setFieldError(t("otp.errors.codeInvalid"));
    if (stopIfOffline(setError)) return;
    setLoading(true);
    const { error: verifyError } = await signIn.resetPasswordEmailCode.verifyCode({ code: value });
    setLoading(false);
    if (verifyError) {
      setCode("");
      if (isWrongCode(clerkCode(verifyError))) setFieldError(t("signup.verify.errors.invalidCode"));
      else setError(clerkMessage(verifyError));
      return;
    }
    if (signIn.status === "needs_new_password") setStep("newPassword");
    else setError(t("auth.error.sessionMissing"));
  };

  const submitPassword = async (e: FormEvent) => {
    e.preventDefault();
    clearMessages();
    let invalid = false;
    if (!password) {
      setFieldError(t("resetPassword.errors.passwordRequired"));
      invalid = true;
    } else if ([...password].length < 8) {
      setFieldError(t("resetPassword.errors.passwordTooShort"));
      invalid = true;
    }
    if (!confirmPassword) {
      setConfirmError(t("resetPassword.errors.confirmPasswordRequired"));
      invalid = true;
    } else if (password && confirmPassword !== password) {
      setConfirmError(t("resetPassword.errors.passwordMismatch"));
      invalid = true;
    }
    if (invalid || stopIfOffline(setError)) return;
    setLoading(true);
    const { error: submitError } = await signIn.resetPasswordEmailCode.submitPassword({ password });
    if (submitError) {
      setLoading(false);
      return setError(clerkMessage(submitError));
    }
    if (signIn.status !== "complete") {
      setLoading(false);
      return setError(t("auth.error.sessionMissing"));
    }
    const { error: finalizeError } = await signIn.finalize({ navigate: finalizeNavigate });
    if (finalizeError) {
      setLoading(false);
      setError(clerkMessage(finalizeError));
    }
  };

  const back = () => {
    clearMessages();
    setCode("");
    setPassword("");
    setConfirmPassword("");
    setStep("email");
  };

  const backButton = (
    <Button variant="plain" onClick={back} className="self-center">
      <ChevronLeft className="size-4 rtl:-scale-x-100" aria-hidden />
      {t("common.back")}
    </Button>
  );

  return (
    <div className="flex flex-col gap-6">
      <LoadingOverlay loading={loading} />
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="grid size-20 place-items-center rounded-full bg-brand/12">
          <KeyRound className="size-9 text-link" aria-hidden />
        </div>
        <p className="text-headline font-semibold text-text-2">Tidex</p>
      </div>
      <MessageSlot message={error ?? success}>
        {error && <ErrorBanner onDismiss={() => setError(null)}>{error}</ErrorBanner>}
        {success && <SuccessBanner onDismiss={() => setSuccess(null)}>{success}</SuccessBanner>}
      </MessageSlot>

      {/* Each step replaces the last under the same header, so they crossfade. */}
      <Swap id={step}>
        {step === "email" && (
          <div className="flex flex-col gap-6">
            <form className="flex flex-col gap-4" onSubmit={sendCode} noValidate>
              <div className="text-center">
                <h1 className="text-title3 font-semibold text-text">{t("resetPassword.title")}</h1>
                <p className="mt-2 text-body text-text-2">{t("resetPassword.emailSubtitle")}</p>
              </div>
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
                    invalid={!!fieldError}
                    autoFocus
                  />
                </CredentialGroup>
                <FieldError field="email">{fieldError}</FieldError>
              </div>
              <p className="text-center text-footnote text-text-3">{t("resetPassword.codeHint")}</p>
              <Button type="submit" block disabled={loading}>
                {t("resetPassword.submitButton")}
              </Button>
            </form>
            <FooterLinks>
              <Link to="/sign-in" className={footerLink}>
                {t("resetPassword.backToLogin")}
              </Link>
            </FooterLinks>
          </div>
        )}

        {step === "code" && (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void verify();
            }}
          >
            <div className="text-center">
              <h1 className="text-title3 font-semibold text-text">{t("otp.title")}</h1>
              <p className="mt-2 text-body text-text-2">{t("otp.subtitle", email.trim())}</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <CodeInput value={code} onChange={setCode} onComplete={(v) => void verify(v)} invalid={!!fieldError} disabled={loading} />
              <FieldError field="code">{fieldError}</FieldError>
            </div>
            <Button type="submit" block disabled={loading || code.length < 6}>
              {t("otp.submitButton")}
            </Button>
            <Button variant="plain" disabled={loading} onClick={resend} className="self-center">
              {t("otp.resendCode")}
            </Button>
            {backButton}
          </form>
        )}

        {step === "newPassword" && (
          <form className="flex flex-col gap-4" onSubmit={submitPassword} noValidate>
            <div className="text-center">
              <h1 className="text-title3 font-semibold text-text">{t("resetPassword.newPassword.title")}</h1>
              <p className="mt-2 text-body text-text-2">{t("resetPassword.newPassword.subtitle")}</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <CredentialGroup>
                <CredentialInput
                  type={showPassword ? "text" : "password"}
                  name="new-password"
                  autoComplete="new-password"
                  placeholder={t("resetPassword.newPasswordPlaceholder")}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  invalid={!!fieldError}
                  autoFocus
                  trailing={<PasswordToggle visible={showPassword} onToggle={() => setShowPassword((v) => !v)} />}
                />
                <CredentialInput
                  type={showPassword ? "text" : "password"}
                  name="confirm-password"
                  autoComplete="new-password"
                  placeholder={t("resetPassword.confirmPasswordPlaceholder")}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  invalid={!!confirmError}
                />
              </CredentialGroup>
              <FieldError field="new-password">{fieldError}</FieldError>
              <FieldError field="confirm-password">{confirmError}</FieldError>
            </div>
            <p className="text-center text-footnote text-text-3">{t("resetPassword.passwordHint")}</p>
            <Button type="submit" block disabled={loading}>
              {t("resetPassword.updatePasswordButton")}
            </Button>
            {backButton}
          </form>
        )}
      </Swap>
    </div>
  );
}
