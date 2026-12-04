import { Wrench } from "lucide-react";
import { t } from "@/i18n";

/** tidex.no/app-config.json has `maintenance: true` (AppGate's maintenance screen). */
export function Maintenance() {
  return (
    <main id="main" className="grid min-h-dvh place-items-center bg-background px-6">
      <div className="flex max-w-sm flex-col items-center text-center">
        <Wrench className="mb-4 size-10 text-text-3" strokeWidth={1.5} aria-hidden />
        <h1 className="text-title3 font-semibold text-text">{t("appGate.maintenance.title")}</h1>
        <p className="mt-2 text-body text-text-2">{t("appGate.maintenance.message")}</p>
      </div>
    </main>
  );
}
