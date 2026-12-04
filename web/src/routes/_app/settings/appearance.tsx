import { createFileRoute } from "@tanstack/react-router";
import { AppearanceScreen } from "@/features/settings/AppearanceScreen";

export const Route = createFileRoute("/_app/settings/appearance")({ component: AppearanceScreen });
