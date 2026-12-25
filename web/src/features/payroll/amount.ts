import { asciiDigits } from "@/ui/digits";

/**
 * Digits, a leading minus and one decimal separator. Separators followed by exactly three digits
 * are grouping when another separator comes after them, so a pasted 1.234,50 keeps its value and
 * a second separator typed by mistake is still ignored.
 */
export function sanitizeAmount(text: string): string {
  const plain = asciiDigits(text).replace(/\u066B/g, ".");
  const sign = /^[^\d.,]*-/.test(plain) ? "-" : "";
  const amount = plain.replace(/[^\d.,]/g, "");
  const grouped = /^\d+(?:[.,]\d{3})+(?=[.,])/.exec(amount)?.[0] ?? "";
  const rest = amount.slice(grouped.length);
  const separator = rest.search(/[.,]/);
  const decimals = separator < 0 ? "" : rest[separator] + rest.slice(separator).replace(/[.,]/g, "");
  return sign + grouped.replace(/[.,]/g, "") + (separator < 0 ? rest : rest.slice(0, separator) + decimals);
}

export function parseAmount(text: string): number | null {
  if (text === "" || text === "-") return null;
  const value = Number(text.replace(",", "."));
  return Number.isFinite(value) ? value : null;
}
