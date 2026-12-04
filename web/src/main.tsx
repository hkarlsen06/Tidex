import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Providers } from "./app/providers";
import { initI18n } from "./i18n";
import { routeTree } from "./routeTree.gen";
import "./styles/app.css";

await initI18n();

const router = createRouter({ routeTree, defaultPreload: "intent", scrollRestoration: true });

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
