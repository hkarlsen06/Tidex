import { ArrowUpRight, Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { legalUrl } from "@/app/terms";
import { currentLanguage, t } from "@/i18n";
import { cn } from "@/ui/cn";
import { type Assistant, ASSISTANTS, connectUrl, MCP_SERVER_URL } from "./assistants";
import { AssistantLogo } from "./AssistantLogo";
import { SettingsPage } from "./SettingsPage";
import { useAiListings } from "./useAiListings";

const card = "flex min-h-40 flex-1 flex-col items-start gap-3 rounded-lg bg-surface p-4 text-start";
const pill = "flex min-h-9 w-full items-center justify-center gap-1.5 rounded-card px-3 text-subheadline font-semibold";

/** ConnectAISettingsView: how to connect an assistant to the Tidex MCP server. No backend call. */
export function ConnectAIScreen() {
  const listings = useAiListings();
  const [copied, setCopied] = useState(false);
  const reset = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(reset.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(MCP_SERVER_URL);
    } catch {
      return;
    }
    setCopied(true);
    clearTimeout(reset.current);
    reset.current = setTimeout(() => setCopied(false), 2000);
  };

  return (
    <SettingsPage title={t("settings.connectAI.label")}>
      <div className="flex flex-col gap-6 pt-2">
        <div className="flex flex-col gap-3 text-center">
          <Bubble align="start">{t("settings.connectAI.examplePromptSchedule")}</Bubble>
          <Bubble align="end">{t("settings.connectAI.examplePromptAddShift")}</Bubble>
          <h2 className="mt-3 text-title2 font-bold text-text text-balance">{t("settings.connectAI.heroTitle")}</h2>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row">
          {ASSISTANTS.map((assistant) => (
            <AssistantCard key={assistant.id} assistant={assistant} href={connectUrl(assistant, listings)} copied={copied} onCopy={() => void copy()} />
          ))}
        </div>

        <div className="flex flex-col items-center gap-1.5">
          <p className="text-footnote text-text-2">{t("settings.connectAI.otherAssistantsHeader")}</p>
          <button
            type="button"
            onClick={() => void copy()}
            className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-lg bg-surface px-4 py-2"
          >
            <span className="sr-only">{t(copied ? "settings.connectAI.copied" : "settings.connectAI.copyAddress")}, </span>
            <code className="min-w-0 break-all bg-transparent p-0 font-mono text-caption text-text">{MCP_SERVER_URL}</code>
            {copied ? <Check className="size-4 shrink-0 text-link" aria-hidden /> : <Copy className="size-4 shrink-0 text-link" aria-hidden />}
          </button>
        </div>

        <p className="flex flex-col items-center gap-0.5 text-center text-footnote text-text-2">
          {t("settings.connectAI.accessNote")}
          <a href={legalUrl("privacy", currentLanguage())} target="_blank" rel="noopener noreferrer" className="text-link">
            {t("settings.connectAI.privacyLink")}
          </a>
        </p>
      </div>
    </SettingsPage>
  );
}

function Bubble({ align, children }: { align: "start" | "end"; children: string }) {
  return (
    <p
      className={cn(
        "max-w-[85%] rounded-[18px] bg-surface px-4 py-2.5 text-body text-text",
        align === "start" ? "self-start rounded-bl-sm text-start" : "self-end rounded-br-sm text-end",
      )}
    >
      {children}
    </p>
  );
}

function AssistantCard({ assistant, href, copied, onCopy }: { assistant: Assistant; href: string | null; copied: boolean; onCopy: () => void }) {
  const inner = (
    <>
      <AssistantLogo assistant={assistant} size={36} />
      <span>
        <span className="block text-title3 font-semibold text-text">{assistant.name}</span>
        {!href && <span className="block text-footnote text-text-2">{t("settings.connectAI.customConnector")}</span>}
      </span>
      <span className={cn(pill, "mt-auto", href ? "bg-brand text-on-brand" : "bg-brand/16 text-link")}>
        {href ? (
          <>
            {t(assistant.connectLabel)}
            <ArrowUpRight className="size-4" aria-hidden />
          </>
        ) : (
          <>
            {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
            {t(copied ? "settings.connectAI.copied" : "settings.connectAI.copyAddressButton")}
          </>
        )}
      </span>
    </>
  );
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={card}>
      {inner}
    </a>
  ) : (
    <button type="button" onClick={onCopy} className={card}>
      {inner}
    </button>
  );
}
