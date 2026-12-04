import { createFileRoute, Outlet } from "@tanstack/react-router";

/** Layout for the settings screens, so the feature can add a two-pane layout on wide screens. */
export const Route = createFileRoute("/_app/settings")({ component: Outlet });
