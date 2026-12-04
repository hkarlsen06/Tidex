import { createFileRoute } from "@tanstack/react-router";
import { CalendarSync } from "@/features/calendar/CalendarSync";

export const Route = createFileRoute("/_app/settings/calendar-sync")({
  component: CalendarSync,
});
