import { createFileRoute } from "@tanstack/react-router";
import { NotificationsScreen } from "@/features/settings/NotificationsScreen";

export const Route = createFileRoute("/_app/settings/notifications")({ component: NotificationsScreen });
