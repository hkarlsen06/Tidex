import { useAuth } from "@clerk/react";
import { WifiOff } from "lucide-react";
import { useState } from "react";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { EmptyState } from "@/ui/EmptyState";
import { useGate } from "../gate";
import { useSignOut } from "../session";

/** Sign-in or the Tidex profile took too long to load. */
export function SessionUnavailable() {
  const { retry } = useGate();
  const { isLoaded, isSignedIn } = useAuth();
  const signOut = useSignOut();
  const [signingOut, setSigningOut] = useState(false);
  return (
    <main id="main" className="grid min-h-dvh place-items-center bg-background">
      <EmptyState
        icon={WifiOff}
        heading="h1"
        title={t("auth.error.sessionTimedOut")}
        action={
          <div className="flex flex-col items-center gap-2">
            <Button onClick={retry}>{t("common.retry")}</Button>
            {isLoaded && isSignedIn && (
              <Button
                variant="plain"
                loading={signingOut}
                onClick={() => {
                  setSigningOut(true);
                  void signOut().finally(() => setSigningOut(false));
                }}
              >
                {t("userMenu.logout")}
              </Button>
            )}
          </div>
        }
      />
    </main>
  );
}
