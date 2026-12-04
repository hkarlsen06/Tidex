import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Providers } from "./app/providers";
import { RouteError } from "./app/screens/RouteError";
import { startServiceWorker } from "./features/push";
import { initI18n } from "./i18n";
import { routeTree } from "./routeTree.gen";
import "./styles/app.css";

await initI18n();

// A deploy replaces the hashed chunks, so a tab opened before it can't load a lazy route
// any more. Loading the page again picks up the new build.
window.addEventListener("vite:preloadError", () => window.location.reload());

const router = createRouter({
  routeTree,
  defaultPreload: "intent",
  scrollRestoration: true,
  defaultErrorComponent: RouteError,
});

startServiceWorker((href) => router.navigate({ href }));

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
