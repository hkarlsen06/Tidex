import { createFileRoute } from "@tanstack/react-router";
import { t } from "@/i18n";
import { Placeholder } from "@/app/Placeholder";

export const Route = createFileRoute("/_app/settings/feedback")({
  component: () => <Placeholder title={t("feedback.title")} />,
});
