import { createElement, Fragment, type ReactNode } from "react";
import en from "./generated/en.json";
import { type Language, languages, type MessageKey, type MessageSpec } from "./generated/keys";

export type { Language, MessageKey };

type PluralMessage = { $n: number } & Partial<Record<Intl.LDMLPluralRule, string>>;
type Catalog = Record<string, string | PluralMessage>;

/** Arguments for a key: `%@` takes `S`, `%lld` and `%d` take a number. */
export type MessageArgs<K extends MessageKey, S> = ArgList<MessageSpec[K], S>;
type ArgList<T extends readonly unknown[], S> = { [I in keyof T]: T[I] extends "n" ? number : S };

const english = en as Catalog;
const loaders = import.meta.glob<{ default: Catalog }>(["./generated/*.json", "!./generated/en.json"]);
const RTL = new Set(["ar", "fa", "he", "ur"]);
// Browser tags whose base language is not a catalog language, or needs a script.
const ALIASES: Record<string, Language> = {
  no: "nb",
  pt: "pt-BR",
  zh: "zh-Hans",
  "zh-cn": "zh-Hans",
  "zh-sg": "zh-Hans",
  "zh-tw": "zh-Hant",
  "zh-hk": "zh-Hant",
  "zh-mo": "zh-Hant",
};

let state = {
  language: "en" as Language,
  locale: "en",
  messages: english,
  plural: new Intl.PluralRules("en"),
};

/** The catalog language for a browser language tag: exact, then base language, else null. */
export function matchLanguage(tag: string): Language | null {
  const lower = tag.toLowerCase();
  const exact = languages.find((l) => l.toLowerCase() === lower);
  if (exact) return exact;
  if (lower.startsWith("zh")) {
    if (lower.includes("hant")) return "zh-Hant";
    if (lower.includes("hans")) return "zh-Hans";
  }
  if (ALIASES[lower]) return ALIASES[lower];
  const base = lower.split("-")[0];
  return languages.find((l) => l.toLowerCase() === base) ?? ALIASES[base] ?? null;
}

/** Like iOS: the first preferred browser language the app has, else English. */
export function detectLanguage(preferred: readonly string[]): { language: Language; locale: string } {
  for (const tag of preferred) {
    const language = matchLanguage(tag);
    if (language) return { language, locale: Intl.NumberFormat.supportedLocalesOf([tag])[0] ?? language };
  }
  return { language: "en", locale: "en" };
}

/** Loads the browser's language before the first render, and sets `<html lang dir>`. */
export async function initI18n(preferred: readonly string[] = navigator.languages) {
  let { language, locale } = detectLanguage(preferred.length ? preferred : [navigator.language]);
  const load = loaders[`./generated/${language}.json`];
  let messages = english;
  try {
    if (load) messages = (await load()).default;
  } catch (error) {
    // The app starts in English when the language's chunk can't be downloaded.
    console.error(error);
    ({ language, locale } = { language: "en", locale: "en" });
  }
  state = { language, locale, messages, plural: new Intl.PluralRules(locale) };
  document.documentElement.lang = language;
  document.documentElement.dir = textDirection();
}

export const currentLanguage = () => state.language;
/** BCP 47 tag for `Intl` formatters, with the browser's region when it has one. */
export const currentLocale = () => state.locale;
export const textDirection = (): "ltr" | "rtl" => (RTL.has(state.language) ? "rtl" : "ltr");

function template(key: MessageKey, args: readonly unknown[]): string {
  const message = state.messages[key] ?? english[key];
  if (message === undefined) {
    if (import.meta.env.DEV) console.warn(`i18n: missing key ${key}`);
    return key;
  }
  if (typeof message === "string") return message;
  const category = state.plural.select(Number(args[message.$n] ?? 0));
  return message[category] ?? message.other ?? Object.values(message).find((v) => typeof v === "string") ?? key;
}

const SPECIFIER = /%(?:(\d+)\$)?(?:l{1,2}|h{1,2}|z|q)?([@dfsu%])/g;

/** Splits a template into text and argument slots, honoring `%1$@` numbering. */
function substitute<T>(text: string, args: readonly T[], next: { index: number }): (string | T)[] {
  const parts: (string | T)[] = [];
  let last = 0;
  for (const match of text.matchAll(SPECIFIER)) {
    parts.push(text.slice(last, match.index));
    last = match.index + match[0].length;
    if (match[2] === "%") {
      parts.push("%");
      continue;
    }
    const index = match[1] === undefined ? next.index++ : Number(match[1]) - 1;
    const arg = args[index];
    parts.push(typeof arg === "number" ? (String(arg) as T | string) : (arg ?? ""));
  }
  parts.push(text.slice(last));
  return parts;
}

/** The message as plain text. Markdown bold markers are dropped. */
export function t<K extends MessageKey>(key: K, ...args: MessageArgs<K, string | number>): string {
  const list = args as readonly (string | number)[];
  return substitute(template(key, list).replaceAll("**", ""), list, { index: 0 }).join("");
}

/** The message as React nodes: arguments may be nodes, and `**bold**` becomes `<strong>`. */
export function tx<K extends MessageKey>(key: K, ...args: MessageArgs<K, ReactNode>): ReactNode {
  const list = args as readonly ReactNode[];
  const segments = template(key, list).split("**");
  const next = { index: 0 };
  const children = segments.flatMap((segment, i): ReactNode[] => {
    const parts: ReactNode[] = substitute(segment, list, next).filter((p) => p !== "");
    if (i % 2 === 0) return parts.map((p, j) => createElement(Fragment, { key: `${i}.${j}` }, p));
    return [createElement("strong", { key: i }, ...parts)];
  });
  return createElement(Fragment, null, ...children);
}
