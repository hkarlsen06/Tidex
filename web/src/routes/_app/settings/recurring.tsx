import { createFileRoute } from "@tanstack/react-router";
import { RecurringSettings } from "@/features/add/RecurringSettings";

export const Route = createFileRoute("/_app/settings/recurring")({
  component: RecurringSettings,
});
