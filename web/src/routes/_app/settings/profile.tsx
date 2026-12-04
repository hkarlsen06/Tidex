import { createFileRoute } from "@tanstack/react-router";
import { t } from "@/i18n";
import { Placeholder } from "@/app/Placeholder";

export const Route = createFileRoute("/_app/settings/profile")({
  component: () => <Placeholder title={t("profile.title")} />,
});
