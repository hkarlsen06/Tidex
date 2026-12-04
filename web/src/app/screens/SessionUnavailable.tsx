import { WifiOff } from "lucide-react";
import { useState } from "react";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { useGate } from "../gate";
import { useSignOut } from "../session";

/** Clerk has a session but the Tidex user could not be loaded (RootView's sessionUnavailable). */
export function SessionUnavailable() {
  const { retry } = useGate();
  const signOut = useSignOut();
  const [signingOut, setSigningOut] = useState(false);
  return (
    <main id="main" className="grid min-h-dvh place-items-center bg-background px-6">
      <div className="flex max-w-sm flex-col items-center text-center">
        <WifiOff className="mb-4 size-10 text-text-3" strokeWidth={1.5} aria-hidden />
        <h1 className="text-title3 font-semibold text-text">{t("auth.error.sessionTimedOut")}</h1>
        <div className="mt-8 flex w-full flex-col gap-2">
          <Button block onClick={retry}>
            {t("common.retry")}
          </Button>
          <Button
            block
            variant="plain"
            loading={signingOut}
            onClick={() => {
              setSigningOut(true);
              void signOut().finally(() => setSigningOut(false));
            }}
          >
            {t("userMenu.logout")}
          </Button>
        </div>
      </div>
    </main>
  );
}
