import { Wrench } from "lucide-react";
import { useState } from "react";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { EmptyState } from "@/ui/EmptyState";
import { useGate } from "../gate";

/**
 * tidex.no/app-config.json has `maintenance: true` (AppGate's maintenance screen). `message` is the
 * operator's own text, or null for the standard one.
 */
export function Maintenance({ message }: { message: string | null }) {
  const { recheckMaintenance } = useGate();
  const [retrying, setRetrying] = useState(false);
  return (
    <main id="main" className="grid min-h-dvh place-items-center bg-background">
      <EmptyState
        icon={Wrench}
        heading="h1"
        title={t("appGate.maintenance.title")}
        message={message ?? t("appGate.maintenance.message")}
        action={
          <Button
            loading={retrying}
            onClick={() => {
              setRetrying(true);
              void recheckMaintenance().finally(() => setRetrying(false));
            }}
          >
            {t("common.retry")}
          </Button>
        }
      />
    </main>
  );
}
