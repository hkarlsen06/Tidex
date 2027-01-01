import { useUser } from "@clerk/react";
import { useState } from "react";
import { clerkMessage } from "@/features/auth/clerkErrors";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { PasswordField } from "@/ui/Field";
import { Sheet } from "@/ui/Sheet";
import { toast } from "@/ui/Toast";

/** The set or change password sheet of SecuritySettingsView. */
export function PasswordSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { user } = useUser();
  const hasPassword = user?.passwordEnabled ?? false;
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={t(hasPassword ? "security.password.changeTitle" : "security.password.setTitle")}
      size="sm"
    >
      {open && <Form hasPassword={hasPassword} close={() => onOpenChange(false)} />}
    </Sheet>
  );
}

function Form({ hasPassword, close }: { hasPassword: boolean; close: () => void }) {
  const { user } = useUser();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const ready = next !== "" && confirm !== "" && (!hasPassword || current !== "");

  const submit = async () => {
    if (next === "" || confirm === "") return setError(t("security.password.errors.required"));
    if ([...next].length < 8) return setError(t("security.password.errors.tooShort"));
    if (next !== confirm) return setError(t("security.password.errors.mismatch"));
    if (!user) return;
    setBusy(true);
    setError(null);
    try {
      await user.updatePassword({ newPassword: next, ...(hasPassword ? { currentPassword: current } : {}) });
      close();
      // iOS plays a success haptic and shows the row as set; a toast is the closest cue here.
      toast.success(t("security.password.hasPassword"));
    } catch (failure) {
      setError(clerkMessage(failure));
      setBusy(false);
    }
  };

  const edit = (set: (value: string) => void) => (event: React.ChangeEvent<HTMLInputElement>) => {
    set(event.target.value);
    setError(null);
  };

  return (
    <form
      className="flex flex-col gap-4 pt-2"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <p className="label-inset-lg text-subheadline text-text-2">
        {t(hasPassword ? "security.password.changeInstructions" : "security.password.setInstructions")}
      </p>
      {hasPassword && (
        <PasswordField
          label={t("security.password.currentPasswordLabel")}
          autoComplete="current-password"
          value={current}
          onChange={edit(setCurrent)}
        />
      )}
      <PasswordField
        label={t(hasPassword ? "security.password.newPasswordLabel" : "security.password.passwordLabel")}
        autoComplete="new-password"
        value={next}
        onChange={edit(setNext)}
        hint={t("security.password.hint")}
      />
      <PasswordField
        label={t("security.password.confirmPasswordLabel")}
        autoComplete="new-password"
        value={confirm}
        error={error}
        onChange={edit(setConfirm)}
      />
      <Button type="submit" block loading={busy} disabled={!ready}>
        {t(hasPassword ? "security.password.update" : "security.password.set")}
      </Button>
    </form>
  );
}
