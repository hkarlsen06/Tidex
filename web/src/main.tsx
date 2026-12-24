import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { trackAppHistory } from "./app/appHistory";
import { navTransition } from "./app/navTransition";
import { Providers } from "./app/providers";
import { RouteError } from "./app/screens/RouteError";
import { startServiceWorker } from "./features/push/serviceWorker";
import { startShareWorker, takeSharedImage } from "./features/share/sharedImage";
import { initI18n } from "./i18n";
import { routeTree } from "./routeTree.gen";
import "./styles/app.css";

await initI18n();

void takeSharedImage();

const router = createRouter({
  routeTree,
  defaultPreload: "intent",
  scrollRestoration: true,
  defaultErrorComponent: RouteError,
  defaultViewTransition: navTransition(),
});

// A deploy replaces the hashed chunks, so a tab opened before it can't load a lazy route
// any more. Loading the page again picks up the new build, but only when the person is going
// somewhere: links preload their code on hover (defaultPreload), and that failing must not
// reload the page under an open form. Offline, a reload would swap the working app for the
// browser's error page, and a chunk that never loads would reload forever, so each build
// reloads once (the entry script's hashed URL names the build).
window.addEventListener("vite:preloadError", () => {
  if (!router.state.isLoading || !navigator.onLine) return;
  try {
    if (sessionStorage.getItem("tidex.preloadReload") === import.meta.url) return;
    sessionStorage.setItem("tidex.preloadReload", import.meta.url);
  } catch {}
  window.location.reload();
});

trackAppHistory(router);
startServiceWorker((href) => router.navigate({ href }));
startShareWorker();

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

// Matches the address itself, which needs no route chunk, so it answers before the first screen's code loads.
const onAppRoute = () => {
  const [routes] = router.getMatchedRoutes(router.latestLocation.pathname);
  return routes.some((route) => route.id.startsWith("/_app"));
};

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Providers navigate={(href, replace) => router.navigate({ href, replace })} onAppRoute={onAppRoute}>
      <RouterProvider router={router} />
    </Providers>
  </StrictMode>,
);
