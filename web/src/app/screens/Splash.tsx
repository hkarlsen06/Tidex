import { t } from "@/i18n";
import { Logo } from "@/ui/Logo";
import { Spinner } from "@/ui/Spinner";

/** LoadingView: logo and spinner while Clerk and the Tidex user resolve. */
export function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center bg-background" role="status" aria-label={t("common.loading")}>
      <div className="flex flex-col items-center gap-6">
        <Logo size={72} />
        <Spinner className="text-text-3" />
      </div>
    </div>
  );
}
