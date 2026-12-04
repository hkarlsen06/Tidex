import { X } from "lucide-react";
import { useState } from "react";
import { t } from "@/i18n";
import { type Assistant, ASSISTANTS, connectUrl, type Listings } from "./assistants";
import { AssistantLogo } from "./AssistantLogo";
import { dismissedConnectAI } from "./connectAiDismissed";
import { buttonClass } from "@/ui/Button";
import { cn } from "@/ui/cn";

/** A Settings card that connects Tidex to an AI assistant in one tap, until the person closes it. */
export function ConnectAIPromoCard({ listings }: { listings: Listings }) {
  const [dismissed, setDismissed] = useState(dismissedConnectAI.get);
  const links = ASSISTANTS.flatMap((assistant) => {
    const url = connectUrl(assistant, listings);
    return url ? [{ assistant, url }] : [];
  });
  if (dismissed || links.length === 0) return null;
  return (
    <section className="mb-6 rounded-lg bg-surface p-4" aria-labelledby="connect-ai-card-title">
      <div className="flex items-start gap-2">
        <h2 id="connect-ai-card-title" className="min-w-0 flex-1 text-title3 font-semibold text-text">
          {t("settings.connectAI.heroTitle")}
        </h2>
        <button
          type="button"
          aria-label={t("common.dismiss")}
          onClick={() => {
            dismissedConnectAI.set();
            setDismissed(true);
          }}
          className="-m-2 grid size-11 shrink-0 place-items-center rounded-full text-text-2"
        >
          <span className="grid size-6 place-items-center rounded-full bg-background">
            <X className="size-3.5" aria-hidden />
          </span>
        </button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {links.map(({ assistant, url }) => (
          <ConnectLink key={assistant.id} assistant={assistant} url={url} />
        ))}
      </div>
    </section>
  );
}

function ConnectLink({ assistant, url }: { assistant: Assistant; url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(buttonClass("secondary"), "min-h-11 px-4 py-2 text-subheadline")}
    >
      <AssistantLogo assistant={assistant} size={20} />
      {t(assistant.connectLabel)}
    </a>
  );
}
