import { ArrowUpRight, Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { legalUrl } from "@/app/terms";
import { currentLanguage, t } from "@/i18n";
import { cn } from "@/ui/cn";
import { toast } from "@/ui/Toast";
import { type Assistant, ASSISTANTS, connectUrl, MCP_SERVER_URL } from "./assistants";
import { AssistantLogo } from "./AssistantLogo";
import { SettingsPage } from "./SettingsPage";
import { useAiListings } from "./useAiListings";

const card = "pressable flex min-h-40 min-w-0 flex-1 flex-col items-start gap-3 rounded-2xl bg-surface p-4 text-start wrap-anywhere shadow-subtle hover:shadow-card active:bg-surface-2";
const pill = "flex min-h-10 w-full items-center justify-center gap-1.5 rounded-full px-3 py-2 text-center text-subheadline font-semibold text-balance [&>svg]:shrink-0";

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
      setCopied(false);
      toast.error(t("web.copy.failed"));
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

        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(14rem,100%),1fr))] gap-3">
          {ASSISTANTS.map((assistant) => (
            <AssistantCard key={assistant.id} assistant={assistant} href={connectUrl(assistant, listings)} copied={copied} onCopy={() => void copy()} />
          ))}
        </div>

        <div className="flex flex-col items-center gap-1.5">
          <p className="text-footnote text-text-2">{t("settings.connectAI.otherAssistantsHeader")}</p>
          <button
            type="button"
            onClick={() => void copy()}
            className="press-control inline-flex min-h-11 max-w-full items-center gap-2 rounded-lg bg-surface px-4 py-2 shadow-subtle hover:bg-surface-2"
          >
            <span className="sr-only">{t(copied ? "settings.connectAI.copied" : "settings.connectAI.copyAddress")}, </span>
            <code className="min-w-0 font-mono text-caption break-all text-text select-all">{MCP_SERVER_URL}</code>
            <CopyIcon copied={copied} className="size-4 shrink-0 text-link" />
          </button>
          <span role="status" className="sr-only">{copied ? t("settings.connectAI.copied") : ""}</span>
        </div>

        <p className="flex flex-col items-center gap-0.5 text-center text-footnote text-text-2">
          {t("settings.connectAI.accessNote")}
          <a href={legalUrl("privacy", currentLanguage())} target="_blank" rel="noopener noreferrer" className="press-control inline-flex min-h-11 items-center rounded-sm text-link underline-offset-2 hover:underline">
            {t("settings.connectAI.privacyLink")}
          </a>
        </p>
      </div>
    </SettingsPage>
  );
}

/** The copy glyph, which shrinks away as a check grows in its place once the address is copied. */
function CopyIcon({ copied, className }: { copied: boolean; className: string }) {
  const glyph = "col-start-1 row-start-1 size-full transition-[opacity,scale] duration-200";
  return (
    <span className={cn("grid", className)} aria-hidden>
      <Copy className={cn(glyph, copied && "scale-50 opacity-0")} />
      <Check className={cn(glyph, "ease-spring", !copied && "scale-50 opacity-0")} />
    </span>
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
            <CopyIcon copied={copied} className="size-4" />
            {/* Both labels share one cell, so the pill keeps the longer one's width and doesn't re-centre. */}
            <span className="grid">
              <span className={cn("col-start-1 row-start-1 transition-[opacity,visibility] duration-200", copied ? "invisible opacity-0" : "visible opacity-100")}>
                {t("settings.connectAI.copyAddressButton")}
              </span>
              <span className={cn("col-start-1 row-start-1 transition-[opacity,visibility] duration-200", copied ? "visible opacity-100" : "invisible opacity-0")}>
                {t("settings.connectAI.copied")}
              </span>
            </span>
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
