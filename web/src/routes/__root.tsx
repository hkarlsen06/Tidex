import { createRootRoute } from "@tanstack/react-router";
import { t } from "@/i18n";
import { useGate } from "@/app/gate";
import { Guard } from "@/app/Guard";
import { NotFound } from "@/app/screens/NotFound";
import { RouteAnnouncer } from "@/app/RouteAnnouncer";
import { useThemeSync } from "@/app/theme";
import { ConfirmHost } from "@/ui/Confirm";
import { ToastHost } from "@/ui/Toast";

export const Route = createRootRoute({
  component: Root,
  notFoundComponent: NotFound,
});

function Root() {
  const { gate } = useGate();
  useThemeSync("settings" in gate ? gate.settings?.theme : undefined);
  return (
    <>
      <a
        href="#main"
        className="fixed start-2 top-2 z-50 -translate-y-20 rounded-full bg-brand px-4 py-2 text-subheadline font-semibold text-on-brand focus:translate-y-0"
      >
        {t("web.a11y.skipToContent")}
      </a>
      <Guard />
      <RouteAnnouncer />
      <ToastHost />
      <ConfirmHost />
    </>
  );
}
