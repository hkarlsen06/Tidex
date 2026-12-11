import { createRootRoute } from "@tanstack/react-router";
import { useGate } from "@/app/gate";
import { Guard } from "@/app/Guard";
import { NotFound } from "@/app/screens/NotFound";
import { RouteAnnouncer } from "@/app/RouteAnnouncer";
import { SkipLink } from "@/app/SkipLink";
import { SplashHost } from "@/app/screens/Splash";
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
      <SkipLink />
      <Guard />
      <SplashHost />
      <RouteAnnouncer />
      <ToastHost />
      <ConfirmHost />
    </>
  );
}
