import { createFileRoute } from "@tanstack/react-router";
import { t } from "@/i18n";
import { Placeholder } from "@/app/Placeholder";

export const Route = createFileRoute("/onboarding")({ component: Onboarding });

function Onboarding() {
  return (
    <main id="main" className="min-h-dvh bg-background pt-8">
      <Placeholder title={t("onboarding.post_auth.purpose.title")} />
    </main>
  );
}
