import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/app/Shell";

/** Signed-in screens inside the tab bar or sidebar. The guard in __root keeps others out. */
export const Route = createFileRoute("/_app")({ component: Shell });
