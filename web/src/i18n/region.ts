import { currentLanguage } from "@/i18n";

const NORWEGIAN = new Set(["nb", "nn", "no"]);
export const inNorwegian = () => NORWEGIAN.has(currentLanguage().split("-")[0]!.toLowerCase());

function browserRegion(): string | undefined {
  try {
    return new Intl.Locale(navigator.language).maximize().region;
  } catch {
    return undefined;
  }
}

/** Locale.isNorwegianUser: a Norwegian region, or the app in Norwegian. */
export const isNorwegianUser = () => browserRegion() === "NO" || inNorwegian();
