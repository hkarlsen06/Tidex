// TermsVersion.swift: the legal manifest decides whether the person must accept again.

export type LegalManifest = {
  termsVersionDate: string;
  privacyVersionDate: string;
  termsVersionAt?: string;
  privacyVersionAt?: string;
};

/** Used only while the manifest has not loaded yet (TermsVersion.fallbackVersionReference). */
export const FALLBACK_REFERENCE = Date.parse("2026-03-28T00:40:00Z");
const CACHE_MS = 60 * 60 * 1000;
const TIMEOUT_MS = 10_000;

/** An ISO timestamp, or `yyyy-MM-dd` as UTC midnight. NaN when neither. */
const parse = (value: string | undefined | null) => (value ? Date.parse(value) : Number.NaN);

/** The later of the terms and privacy versions; the terms date when either does not parse. */
export function referenceOf(manifest: LegalManifest): number {
  const terms = parse(manifest.termsVersionAt ?? manifest.termsVersionDate);
  const privacy = parse(manifest.privacyVersionAt ?? manifest.privacyVersionDate);
  if (Number.isNaN(terms) || Number.isNaN(privacy)) return parse(manifest.termsVersionDate);
  return Math.max(terms, privacy);
}

/** Missing or unreadable acceptance always needs acceptance; an unreadable reference never does. */
export function needsAcceptance(acceptedAt: string | null, reference: number): boolean {
  const accepted = parse(acceptedAt);
  if (Number.isNaN(accepted)) return true;
  if (Number.isNaN(reference)) return false;
  return accepted < reference;
}

let cached: { reference: number; at: number } | null = null;

/**
 * The current reference from tidex.no/legal/version.json, or null when unreachable.
 * Cloudflare Pages serves it with `access-control-allow-origin: *`.
 */
export async function fetchTermsReference(): Promise<number | null> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.reference;
  try {
    const response = await fetch("https://tidex.no/legal/version.json", {
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status !== 200) return null;
    const reference = referenceOf((await response.json()) as LegalManifest);
    cached = { reference, at: Date.now() };
    return reference;
  } catch {
    return null;
  }
}

export const legalLanguage = (language: string) => (["nb", "nn", "no"].includes(language) ? "no" : "en");
export const legalUrl = (doc: "terms" | "privacy", language: string) =>
  `https://tidex.no/${legalLanguage(language)}/${doc}`;

/**
 * Whether tidex.no/app-config.json says Tidex is down for maintenance (AppGate on iOS).
 * False when it can't be read, so an outage of tidex.no never locks people out.
 */
export async function fetchMaintenance(): Promise<boolean> {
  try {
    const response = await fetch("https://tidex.no/app-config.json", {
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status !== 200) return false;
    return ((await response.json()) as { maintenance?: unknown }).maintenance === true;
  } catch {
    return false;
  }
}
