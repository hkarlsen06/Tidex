import { createFileRoute } from "@tanstack/react-router";
import { Stats } from "@/features/admin/Stats";

export const Route = createFileRoute("/_app/settings/admin/stats")({ component: Stats });
