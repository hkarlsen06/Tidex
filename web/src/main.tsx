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

// A deploy replaces the hashed chunks, so a tab opened before it can't load a lazy route
// any more. Loading the page again picks up the new build. Offline, a reload would swap the
// working app for the browser's error page, and a chunk that never loads would reload forever,
// so each build reloads once (the entry script's hashed URL names the build).
window.addEventListener("vite:preloadError", () => {
  if (!navigator.onLine) return;
  try {
    if (sessionStorage.getItem("tidex.preloadReload") === import.meta.url) return;
    sessionStorage.setItem("tidex.preloadReload", import.meta.url);
  } catch {}
  window.location.reload();
});

void takeSharedImage();

const router = createRouter({
  routeTree,
  defaultPreload: "intent",
  scrollRestoration: true,
  defaultErrorComponent: RouteError,
  defaultViewTransition: navTransition(),
});

trackAppHistory(router);
startServiceWorker((href) => router.navigate({ href }));
startShareWorker();

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Providers navigate={(href, replace) => router.navigate({ href, replace })}>
      <RouterProvider router={router} />
    </Providers>
  </StrictMode>,
);
