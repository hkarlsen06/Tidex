import claudeSpark from "./assets/claude-spark-clay.svg";
import openAiBlack from "./assets/openai-blossom-black.svg";
import openAiWhite from "./assets/openai-blossom-white.svg";

// AIAssistant.swift: the assistants a Tidex connector can be added to.
export type AssistantId = "claude" | "chatgpt";

export type Assistant = {
  id: AssistantId;
  name: string;
  /** The only host a listing link may point to. */
  host: string;
  logo: { light: string; dark: string };
  /** How much of the logo file's width the mark fills; OpenAI's file has clear space around it. */
  logoFill: number;
  connectLabel: "settings.connectAI.connectButton" | "settings.connectAI.connectChatGPTButton";
};

export const ASSISTANTS: readonly Assistant[] = [
  { id: "claude", name: "Claude", host: "claude.ai", logo: { light: claudeSpark, dark: claudeSpark }, logoFill: 1, connectLabel: "settings.connectAI.connectButton" },
  {
    id: "chatgpt",
    name: "ChatGPT",
    host: "chatgpt.com",
    logo: { light: openAiBlack, dark: openAiWhite },
    logoFill: 366 / 716,
    connectLabel: "settings.connectAI.connectChatGPTButton",
  },
];

/** The address of the Tidex MCP server, which an assistant connects to. */
export const MCP_SERVER_URL = `${import.meta.env.VITE_CONVEX_SITE_URL.replace(/\/$/, "")}/mcp`;

export type Listings = Partial<Record<AssistantId, string>>;

/** Keeps only https links on the assistant's own host. */
export function parseListings(raw: unknown): Listings {
  const listings: Listings = {};
  const source = (raw ?? {}) as Record<string, unknown>;
  for (const assistant of ASSISTANTS) {
    const value = source[assistant.id];
    if (typeof value !== "string") continue;
    try {
      const url = new URL(value);
      if (url.protocol === "https:" && url.hostname === assistant.host) listings[assistant.id] = url.toString();
    } catch {}
  }
  return listings;
}

/** Claude's form for adding a custom connector, filled in with the Tidex server. */
const claudeConnectorUrl = () =>
  `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Tidex&connectorUrl=${encodeURIComponent(MCP_SERVER_URL)}`;

/** The link that starts connecting Tidex to this assistant: its listing, else Claude's custom form. Null when the address must be added by hand. */
export function connectUrl(assistant: Assistant, listings: Listings): string | null {
  return listings[assistant.id] ?? (assistant.id === "claude" ? claudeConnectorUrl() : null);
}
