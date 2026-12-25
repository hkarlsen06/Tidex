// HourlyRateInputFormatter (Onboarding/Components/OnboardingRateSlider.swift): reading a typed hourly rate.

import { asciiDigits } from "@/ui/digits";

const MAX_RATE = 10_000;

/** Reads "1 234,5", "1,234.5", "200" or "1.500" as a rate. A lone separator followed by exactly three digits is grouping. */
export function parseHourlyRate(text: string): number | null {
  let compact = asciiDigits(text).replace(/[\s'\u066C]/g, "");
  // The Arabic decimal separator is never grouping, so the others around it are.
  if (compact.includes("\u066B")) {
    compact = compact.replace(/[,.]/g, "").replace("\u066B", ".");
    return /^[+-]?\d+\.\d*$/.test(compact) ? Number(compact) : null;
  }
  if (compact === "") return null;
  const lastComma = compact.lastIndexOf(",");
  const lastPeriod = compact.lastIndexOf(".");
  let normalized: string;
  if (lastComma !== -1 && lastPeriod !== -1) {
    normalized = lastComma > lastPeriod ? compact.replaceAll(".", "").replace(",", ".") : compact.replaceAll(",", "");
  } else if (lastComma !== -1) {
    normalized = isSingleGrouping(",", compact) ? compact.replace(",", "") : compact.replace(",", ".");
  } else if (lastPeriod !== -1 && isSingleGrouping(".", compact)) {
    normalized = compact.replace(".", "");
  } else {
    normalized = compact;
  }
  if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(normalized)) return Number(normalized);
  // "1,234,567" and "1.234.567": the separator repeats, so it can only be grouping.
  const grouped = /^\d{1,3}([,.])\d{3}(\1\d{3})+$/.exec(compact);
  return grouped ? Number(compact.replaceAll(grouped[1], "")) : null;
}

function isSingleGrouping(separator: string, text: string): boolean {
  const parts = text.split(separator);
  return parts.length === 2 && parts[0].length >= 1 && parts[1].length === 3 && parts.every((part) => /^\d+$/.test(part));
}

export const roundedToCents = (amount: number) => Math.round(amount * 100) / 100;

/** What a manually typed rate becomes: clamped to 0-10000, rounded to cents. Null when the text is not a number. */
export function typedHourlyRate(text: string): number | null {
  const parsed = parseHourlyRate(text);
  return parsed === null ? null : roundedToCents(Math.min(Math.max(parsed, 0), MAX_RATE));
}
