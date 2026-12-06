import { Link } from "@tanstack/react-router";
import { CircleAlert } from "lucide-react";
import { t } from "@/i18n";
import { buttonClass } from "@/ui/Button";
import { EmptyState } from "@/ui/EmptyState";

export function NotFound() {
  return (
    <div className="grid min-h-[60dvh] place-items-center">
      <EmptyState
        icon={CircleAlert}
        heading="h1"
        title={t("web.notFound.title")}
        action={
          <Link to="/" className={buttonClass("primary")}>
            {t("tabs.home")}
          </Link>
        }
      />
    </div>
  );
}
