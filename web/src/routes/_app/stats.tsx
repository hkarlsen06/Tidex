import { createFileRoute } from "@tanstack/react-router";
import { t } from "@/i18n";
import { Placeholder } from "@/app/Placeholder";
import { MonthPager } from "@/features/month/MonthPager";

export const Route = createFileRoute("/_app/stats")({
  component: () => (
    <Placeholder title={t("tabs.stats")}>
      <MonthPager className="mx-auto" />
    </Placeholder>
  ),
});
