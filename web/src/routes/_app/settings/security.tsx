import { createFileRoute } from "@tanstack/react-router";
import { SecurityScreen } from "@/features/settings/SecurityScreen";

export const Route = createFileRoute("/_app/settings/security")({ component: SecurityScreen });
