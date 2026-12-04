import { createFileRoute, Outlet } from "@tanstack/react-router";

/** Layout for the friends screens, so the feature can add a two-pane layout on wide screens. */
export const Route = createFileRoute("/_app/friends")({ component: Outlet });
