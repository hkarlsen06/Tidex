import { createFileRoute } from "@tanstack/react-router";
import { ConnectAIScreen } from "@/features/settings/ConnectAIScreen";

export const Route = createFileRoute("/_app/settings/ai")({ component: ConnectAIScreen });
