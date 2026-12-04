import { createFileRoute } from "@tanstack/react-router";
import { SettingsRoot } from "@/features/settings/SettingsRoot";

export const Route = createFileRoute("/_app/settings/")({ component: SettingsRoot });
