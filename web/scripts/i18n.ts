// Builds the web app's message files from the iOS string catalog plus the web catalog.
// Output (gitignored): src/i18n/generated/<lang>.json and keys.ts with the typed key list.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const CATALOGS = [
  here("../../ios/Resources/Localization/App/Localizable.xcstrings"),
  here("../src/i18n/Web.xcstrings"),
];
const WEB_CATALOG = CATALOGS[1];
const OUT = here("../src/i18n/generated");
// Copy that only Siri, widgets and Live Activities show.
const DROP_PREFIXES = ["widget.", "salute.", "assistant.", "siriWidgets.", "liveActivity."];
const SHIPPED_STATES = new Set(["translated", "needs_review"]);

type StringUnit = { state?: string; value: string };
type Localization = {
  stringUnit?: StringUnit;
  variations?: { plural?: Record<string, { stringUnit?: StringUnit }> };
};
type Entry = {
  shouldTranslate?: boolean;
  extractionState?: string;
  localizations?: Record<string, Localization>;
};
type Catalog = { sourceLanguage: string; strings: Record<string, Entry> };

/** A plural message: "$n" is the 0-based index of the argument that picks the form. */
export type PluralMessage = { $n: number } & Partial<Record<Intl.LDMLPluralRule, string>>;
type Message = string | PluralMessage;
type ArgKind = "s" | "n";

const SPECIFIER = /%(?:(\d+)\$)?(?:l{1,2}|h{1,2}|z|q)?([@dfsu%])/g;

/** Argument kinds by position, read from a printf-style value. */
function argKinds(value: string): ArgKind[] {
  const kinds: ArgKind[] = [];
  let next = 0;
  for (const match of value.matchAll(SPECIFIER)) {
    const [, position, conversion] = match;
    if (conversion === "%") continue;
    const index = position === undefined ? next++ : Number(position) - 1;
    kinds[index] = conversion === "@" || conversion === "s" ? "s" : "n";
  }
  return Array.from(kinds, (k) => k ?? "s");
}

function firstNumberArg(value: string): number {
  const kinds = argKinds(value);
  const index = kinds.indexOf("n");
  return index === -1 ? 0 : index;
}

function readMessage(loc: Localization): Message | null {
  const unit = loc.stringUnit;
  if (unit !== undefined) return SHIPPED_STATES.has(unit.state ?? "translated") ? unit.value : null;
  const plural = loc.variations?.plural;
  if (plural === undefined) return null;
  const forms: Partial<Record<Intl.LDMLPluralRule, string>> = {};
  for (const [category, form] of Object.entries(plural)) {
    const value = form.stringUnit;
    if (value && SHIPPED_STATES.has(value.state ?? "translated")) {
      forms[category as Intl.LDMLPluralRule] = value.value;
    }
  }
  const other = forms.other ?? Object.values(forms)[0];
  if (other === undefined) return null;
  return { $n: firstNumberArg(other), ...forms };
}

const messages = new Map<string, Map<string, Message>>();
const specs = new Map<string, ArgKind[]>();
const warnings: string[] = [];
const errors: string[] = [];

for (const path of CATALOGS) {
  const catalog = JSON.parse(readFileSync(path, "utf8")) as Catalog;
  for (const [key, entry] of Object.entries(catalog.strings)) {
    if (entry.shouldTranslate === false || entry.extractionState === "stale") continue;
    if (path === WEB_CATALOG) {
      if (!key.startsWith("web.")) errors.push(`${key}: keys in Web.xcstrings start with "web."`);
      for (const lang of ["en", "nb"]) {
        if (!entry.localizations?.[lang]) errors.push(`${key}: no ${lang} value (Web.xcstrings needs en and nb)`);
      }
    }
    if (!entry.localizations || DROP_PREFIXES.some((p) => key.startsWith(p))) continue;
    if (specs.has(key)) throw new Error(`${key} is in more than one catalog`);
    const source = entry.localizations[catalog.sourceLanguage] ?? entry.localizations.en;
    const sourceMessage = source && readMessage(source);
    if (!sourceMessage) {
      warnings.push(`${key}: no ${catalog.sourceLanguage} value`);
      continue;
    }
    const sourceText = typeof sourceMessage === "string" ? sourceMessage : (sourceMessage.other ?? "");
    specs.set(key, argKinds(sourceText));
    for (const [lang, loc] of Object.entries(entry.localizations)) {
      const message = readMessage(loc);
      if (message === null) continue;
      if (loc.stringUnit?.state === "needs_review") warnings.push(`${key} (${lang}) needs review`);
      if (!messages.has(lang)) messages.set(lang, new Map());
      messages.get(lang)!.set(key, message);
    }
  }
}

if (errors.length > 0) throw new Error(errors.join("\n"));

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const languages = [...messages.keys()].sort();
for (const lang of languages) {
  const entries = [...messages.get(lang)!].sort(([a], [b]) => (a < b ? -1 : 1));
  writeFileSync(`${OUT}/${lang}.json`, JSON.stringify(Object.fromEntries(entries)));
}

const keys = [...specs.keys()].sort();
const specLines = keys.map((k) => `  ${JSON.stringify(k)}: [${specs.get(k)!.map((s) => `"${s}"`).join(", ")}];`);
writeFileSync(
  `${OUT}/keys.ts`,
  [
    "// Generated by scripts/i18n.ts. Do not edit.",
    "/** Argument kinds per message key: \"s\" is a string or node (%@), \"n\" a number (%lld, %d). */",
    "export interface MessageSpec {",
    ...specLines,
    "}",
    "export type MessageKey = keyof MessageSpec;",
    `export const languages = ${JSON.stringify(languages)} as const;`,
    "export type Language = (typeof languages)[number];",
    "",
  ].join("\n"),
);

for (const w of warnings.slice(0, 20)) console.warn(`i18n: ${w}`);
console.log(`i18n: ${keys.length} keys, ${languages.length} languages`);
