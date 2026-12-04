import { Wrench } from "lucide-react";
import { useState } from "react";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { useGate } from "../gate";

/** tidex.no/app-config.json has `maintenance: true` (AppGate's maintenance screen). */
export function Maintenance() {
  const { recheckMaintenance } = useGate();
  const [retrying, setRetrying] = useState(false);
  return (
    <main id="main" className="grid min-h-dvh place-items-center bg-background px-6">
      <div className="flex max-w-sm flex-col items-center text-center">
        <Wrench className="mb-4 size-10 text-text-3" strokeWidth={1.5} aria-hidden />
        <h1 className="text-title3 font-semibold text-text">{t("appGate.maintenance.title")}</h1>
        <p className="mt-2 text-body text-text-2">{t("appGate.maintenance.message")}</p>
        <Button
          className="mt-8"
          loading={retrying}
          onClick={() => {
            setRetrying(true);
            void recheckMaintenance().finally(() => setRetrying(false));
          }}
        >
          {t("common.retry")}
        </Button>
      </div>
    </main>
  );
}
