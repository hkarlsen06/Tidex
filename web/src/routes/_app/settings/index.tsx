import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { t } from "@/i18n";
import { Placeholder } from "@/app/Placeholder";
import { useSignOut } from "@/app/session";
import { Button } from "@/ui/Button";

export const Route = createFileRoute("/_app/settings/")({ component: Settings });

function Settings() {
  const signOut = useSignOut();
  const [busy, setBusy] = useState(false);
  return (
    <Placeholder title={t("settings.title")}>
      <Button
        variant="destructive"
        block
        loading={busy}
        onClick={() => {
          setBusy(true);
          void signOut().catch(() => setBusy(false));
        }}
      >
        {t("userMenu.logout")}
      </Button>
    </Placeholder>
  );
}
