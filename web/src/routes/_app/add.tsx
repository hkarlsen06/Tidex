import { createFileRoute } from "@tanstack/react-router";
import { AddScreen } from "@/features/add/AddScreen";
import { linkDates } from "@/features/schedule/linkSearch";

/** `date` (yyyy-MM-dd) opens Add on that day, as a smart prompt's push does. */
export const Route = createFileRoute("/_app/add")({
  validateSearch: (search: Record<string, unknown>): { date?: string } => {
    const [date] = linkDates(search.date);
    return date ? { date } : {};
  },
  component: Add,
});

function Add() {
  return <AddScreen linkDate={Route.useSearch().date} />;
}
