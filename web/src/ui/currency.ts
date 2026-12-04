// CurrencyConfig (ios/TidexApp/Models/Currency.swift) and OnboardingCurrencyResolver.

export type WageTier = "high" | "medium" | "low" | "veryLow" | "ultraLow";
export type CurrencyOption = {
  /** The symbol stored on jobs and settings, such as "kr" or "$". */
  value: string;
  /** Picker label. English on iOS too. */
  label: string;
  display: "prefix" | "suffix";
  tier: WageTier;
};

export const WAGE_TIERS: Record<WageTier, { min: number; max: number; defaultValue: number }> = {
  high: { min: 150, max: 550, defaultValue: 200 },
  medium: { min: 15, max: 75, defaultValue: 25 },
  low: { min: 100, max: 1000, defaultValue: 300 },
  veryLow: { min: 1000, max: 5000, defaultValue: 2000 },
  ultraLow: { min: 10000, max: 100000, defaultValue: 30000 },
};

const option = (value: string, label: string, display: "prefix" | "suffix", tier: WageTier): CurrencyOption => ({
  value,
  label,
  display,
  tier,
});

export const CURRENCY_GROUPS = [
  { label: "common.currency_group_krone", options: [option("kr", "kr", "suffix", "high")] },
  {
    label: "common.currency_group_popular",
    options: [
      option("$", "Dollar ($)", "prefix", "medium"),
      option("€", "Euro (€)", "prefix", "medium"),
      option("£", "Pound (£)", "prefix", "medium"),
      option("¥", "Yen (¥)", "prefix", "veryLow"),
    ],
  },
  {
    label: "common.currency_group_other",
    options: [
      option("C$", "C$", "prefix", "medium"),
      option("A$", "A$", "prefix", "medium"),
      option("S$", "S$", "prefix", "medium"),
      option("R$", "R$", "prefix", "low"),
      option("zł", "Zloty (zł)", "suffix", "low"),
      option("Kč", "Koruna (Kč)", "suffix", "high"),
      option("₹", "Rupee (₹)", "prefix", "low"),
      option("₽", "Ruble (₽)", "suffix", "high"),
      option("₩", "Won (₩)", "prefix", "veryLow"),
      option("R", "Rand (R)", "prefix", "low"),
      option("฿", "Baht (฿)", "prefix", "low"),
      option("NT$", "NT$", "prefix", "low"),
      option("₺", "Lira (₺)", "prefix", "low"),
      option("₴", "Hryvnia (₴)", "suffix", "low"),
      option("₪", "Shekel (₪)", "suffix", "medium"),
      option("ر.س", "Riyal (ر.س)", "suffix", "medium"),
      option("lei", "Leu (lei)", "suffix", "medium"),
      option("Ft", "Forint (Ft)", "suffix", "veryLow"),
      option("Rp", "Rupiah (Rp)", "prefix", "ultraLow"),
      option("₫", "Dong (₫)", "suffix", "ultraLow"),
    ],
  },
] as const;

export const CURRENCIES: readonly CurrencyOption[] = CURRENCY_GROUPS.flatMap((g) => g.options);
export const DEFAULT_CURRENCY = CURRENCIES[0];

/** The option for a stored symbol, falling back to kr like CurrencyConfig.get. */
export function currencyOption(value: string | null | undefined): CurrencyOption {
  return CURRENCIES.find((c) => c.value === value) ?? DEFAULT_CURRENCY;
}

export const defaultHourlyWage = (currency: string) => WAGE_TIERS[currencyOption(currency).tier].defaultValue;

const EURO_REGIONS = "AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK".split(" ");
const BY_REGION: Record<string, string> = {
  NO: "kr", SE: "kr", DK: "kr", US: "$", CA: "C$", AU: "A$", SG: "S$", GB: "£", JP: "¥", KR: "₩",
  IN: "₹", CZ: "Kč", PL: "zł", RU: "₽", BR: "R$", ZA: "R", TH: "฿", TW: "NT$", TR: "₺", UA: "₴",
  IL: "₪", SA: "ر.س", RO: "lei", HU: "Ft", ID: "Rp", VN: "₫",
  ...Object.fromEntries(EURO_REGIONS.map((r) => [r, "€"])),
};

/**
 * detectDefaultCurrency: the browser's region decides (browsers expose no currency
 * preference), then Norwegian language means kr, else $.
 */
export function detectDefaultCurrency(tags: readonly string[] = navigator.languages): string {
  for (const tag of tags) {
    const region = new Intl.Locale(tag).maximize().region;
    if (region && BY_REGION[region]) return BY_REGION[region];
  }
  const language = new Intl.Locale(tags[0] ?? "en").language;
  return ["nb", "nn", "no"].includes(language) ? "kr" : "$";
}
