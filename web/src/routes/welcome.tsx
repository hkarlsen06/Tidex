import { createFileRoute } from "@tanstack/react-router";
import { PreAuthOnboarding } from "@/features/onboarding/Welcome";

/** What a signed-out visitor lands on: Welcome, then the add-shift demo (`?step=demo`). */
export const Route = createFileRoute("/welcome")({
  validateSearch: (search: Record<string, unknown>): { step?: "demo" } => (search.step === "demo" ? { step: "demo" } : {}),
  component: Welcome,
});

function Welcome() {
  const { step } = Route.useSearch();
  return <PreAuthOnboarding step={step ?? "welcome"} />;
}
