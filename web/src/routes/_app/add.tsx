import { createFileRoute } from "@tanstack/react-router";
import { AddScreen } from "@/features/add/AddScreen";
import { parseAddSearch } from "@/features/schedule/linkSearch";

/** `date` (yyyy-MM-dd) opens Add on that day, as a smart prompt's push does, and `mode` on that mode. */
export const Route = createFileRoute("/_app/add")({
  validateSearch: parseAddSearch,
  component: Add,
});

function Add() {
  return <AddScreen link={Route.useSearch()} />;
}
