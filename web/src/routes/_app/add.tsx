import { createFileRoute } from "@tanstack/react-router";
import { AddScreen } from "@/features/add/AddScreen";

export const Route = createFileRoute("/_app/add")({
  component: AddScreen,
});
