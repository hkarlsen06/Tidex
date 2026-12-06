import { relativeLuminance } from "@/ui/JobColor";

type Rgb = readonly [number, number, number];

const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as unknown as Rgb;
const hex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const over = (top: Rgb, alpha: number, below: Rgb) => mix(below, top, alpha);
const contrast = (a: string, b: string) => {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

/** The `--tx-*` values in app.css the cell tiles are drawn from, for each theme. */
export const TILE_TOKENS: Record<"light" | "dark", Record<"page" | "surface" | "text" | "brand" | "warning", string>> = {
  light: { page: "#f5f5f3", surface: "#ffffff", text: "#22262d", brand: "#2563eb", warning: "#8e5500" },
  dark: { page: "#070b12", surface: "#151d2a", text: "#f3f4f6", brand: "#2563eb", warning: "#fbbf24" },
};

type Theme = keyof typeof TILE_TOKENS;

/** The tiles that carry job-coloured text: the plain one, today's blue 20% and the conflict's warning 15%. */
function tiles(theme: Theme): string[] {
  const t = TILE_TOKENS[theme];
  return [t.surface, hex(over(rgb(t.brand), 0.2, rgb(t.page))), hex(over(rgb(t.warning), 0.15, rgb(t.page)))];
}

/**
 * A workplace colour moved toward the theme's text colour until it reads at 4.5:1 on every tile,
 * keeping as much of the hue as that allows. The bright presets would otherwise be 2 to 3:1 on white.
 */
export function legibleJobColor(color: string, theme: Theme): string {
  const target = rgb(TILE_TOKENS[theme].text);
  const backgrounds = tiles(theme);
  for (let step = 0; step <= 50; step++) {
    const candidate = hex(mix(rgb(color), target, step / 50));
    if (backgrounds.every((background) => contrast(candidate, background) >= 4.5)) return candidate;
  }
  return TILE_TOKENS[theme].text;
}

/**
 * The width of a cell's text in em, from the digit-heavy strings it holds, so the font can fill the
 * cell without running past it. iOS reaches the same fit by letting SwiftUI shrink the text.
 */
export function emWidth(text: string): number {
  let width = 0;
  for (const char of text) width += /\d/.test(char) ? 0.62 : /[:.,\s  ]/.test(char) ? 0.3 : 0.6;
  return width;
}
