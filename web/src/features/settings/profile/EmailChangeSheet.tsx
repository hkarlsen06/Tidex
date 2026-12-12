import { useClerk, useUser } from "@clerk/react";
import { api } from "@convex/_generated/api";
import { useAction } from "convex/react";
import { useState } from "react";
import { clerkCode, clerkMessage, isWrongCode } from "@/features/auth/clerkErrors";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { TextField } from "@/ui/Field";
import { Sheet } from "@/ui/Sheet";
import { Swap } from "@/ui/Swap";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** ProfileEmailChangeSheet: a new address, confirmed with a code Clerk emails to it. */
export function EmailChangeSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t("profile.emailChange.title")} size="sm">
      {open && <Flow close={() => onOpenChange(false)} />}
    </Sheet>
  );
}

type Pending = { id: string; address: string; verify: (code: string) => Promise<unknown> };

function Flow({ close }: { close: () => void }) {
  const clerk = useClerk();
  const { user } = useUser();
  const syncFromClerk = useAction(api.users.syncFromClerk);
  const current = user?.primaryEmailAddress?.emailAddress ?? "";
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async () => {
    const address = email.trim();
    if (!EMAIL.test(address)) return setError(t("profile.emailChange.errors.invalidEmail"));
    if (address.toLowerCase() === current.toLowerCase()) return setError(t("profile.emailChange.errors.sameEmail"));
    if (!user) return;
    setBusy(true);
    setError(null);
    try {
      const created = await user.createEmailAddress({ email: address });
      await created.prepareVerification({ strategy: "email_code" });
      setPending({ id: created.id, address, verify: (value) => created.attemptVerification({ code: value }) });
    } catch (failure) {
      setError(clerkMessage(failure));
    }
    setBusy(false);
  };

  const confirmCode = async () => {
    if (!pending || !user) return;
    setBusy(true);
    setError(null);
    try {
      const previous = user.primaryEmailAddress;
      await pending.verify(code.trim());
      await user.update({ primaryEmailAddressId: pending.id });
      await previous?.destroy().catch(() => {});
      await syncFromClerk({});
      await clerk.session?.getToken({ skipCache: true }).catch(() => null);
      close();
    } catch (failure) {
      if (isWrongCode(clerkCode(failure))) {
        setError(t("signup.verify.errors.invalidCode"));
        setCode("");
      } else {
        setError(clerkMessage(failure));
      }
      setBusy(false);
    }
  };

  // The code step replaces the address step, and the sheet glides to its height.
  return (
    <Swap id={pending ? "code" : "address"} resize={false}>
      {pending ? (
        <form
          className="flex flex-col gap-4 pt-2"
          onSubmit={(event) => {
            event.preventDefault();
            void confirmCode();
          }}
        >
          <p className="text-subheadline wrap-anywhere text-text-2">{t("otp.subtitle", pending.address)}</p>
          <TextField
            label={t("profile.emailChange.codePlaceholder")}
            hideLabel
            placeholder={t("profile.emailChange.codePlaceholder")}
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            error={error}
            autoFocus
            onChange={(event) => {
              setCode(event.target.value);
              setError(null);
            }}
          />
          <Button type="submit" block loading={busy} disabled={code.trim() === ""}>
            {t("otp.submitButton")}
          </Button>
        </form>
      ) : (
        <form
          className="flex flex-col gap-4 pt-2"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <TextField label={t("profile.emailChange.currentEmailLabel")} value={current} readOnly disabled />
          <TextField
            label={t("profile.emailChange.newEmailLabel")}
            placeholder={t("profile.emailChange.newEmailPlaceholder")}
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            value={email}
            error={error}
            hint={t("profile.emailChange.codeInstructions")}
            onChange={(event) => {
              setEmail(event.target.value);
              setError(null);
            }}
          />
          <Button type="submit" block loading={busy} disabled={email.trim() === ""}>
            {busy ? t("profile.emailChange.sending") : t("profile.emailChange.sendConfirmation")}
          </Button>
        </form>
      )}
    </Swap>
  );
}
