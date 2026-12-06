import { api } from "@convex/_generated/api";
import { useAction } from "convex/react";
import { useState } from "react";
import { useSignOut } from "@/app/session";
import { useViewer } from "@/data/viewer";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { TextField } from "@/ui/Field";
import { ListRow, ListSection } from "@/ui/List";
import { Sheet } from "@/ui/Sheet";

/** ProfileDangerZoneSection: delete the account after typing DELETE (SLETT in Norwegian). */
export function DeleteAccountSection() {
  const viewer = useViewer();
  const [open, setOpen] = useState(false);
  return (
    <>
      <ListSection
        footer={
          <>
            {t("profile.dangerZone.deleteAccount.description")}
            {viewer.is_impersonating && <span className="mt-1 block">{t("web.settings.impersonating")}</span>}
          </>
        }
      >
        <ListRow
          title={t("profile.dangerZone.deleteAccount.button")}
          destructive
          disabled={viewer.is_impersonating}
          onClick={() => setOpen(true)}
        />
      </ListSection>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title={t("profile.dangerZone.deleteAccount.dialogTitle")}
        description={t("profile.dangerZone.deleteAccount.dialogDescription")}
        size="sm"
        hideClose
      >
        {open && <Confirm close={() => setOpen(false)} />}
      </Sheet>
    </>
  );
}

function Confirm({ close }: { close: () => void }) {
  const deleteAccount = useAction(api.account.deleteAccount);
  const signOut = useSignOut();
  const expected = t("profile.dangerZone.deleteAccount.confirmText");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    if (text !== expected) return setError(t("profile.dangerZone.deleteAccount.errors.confirmMismatch"));
    setBusy(true);
    setError(null);
    try {
      const result = await deleteAccount({});
      if (!result.success) throw new Error("not deleted");
    } catch {
      setError(t("profile.dangerZone.deleteAccount.errors.deleteFailed"));
      setBusy(false);
      return;
    }
    // The account and its Clerk user are gone, so ending the session may fail; the gate shows Log in either way.
    await signOut().catch(() => window.location.assign("/sign-in"));
  };

  return (
    <form
      className="flex flex-col gap-4 pt-2"
      onSubmit={(event) => {
        event.preventDefault();
        void remove();
      }}
    >
      <TextField
        label={t("profile.dangerZone.deleteAccount.dialogTitle")}
        hideLabel
        placeholder={expected}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        autoComplete="off"
        value={text}
        error={error}
        autoFocus
        onChange={(event) => {
          setText(event.target.value);
          setError(null);
        }}
      />
      <div className="flex flex-col gap-2">
        <Button type="submit" variant="destructive" block loading={busy} disabled={text !== expected}>
          {t("profile.dangerZone.deleteAccount.button")}
        </Button>
        <Button variant="secondary" block disabled={busy} onClick={close}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}
