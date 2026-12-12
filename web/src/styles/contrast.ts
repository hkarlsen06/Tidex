/**
 * WCAG 2.2 contrast of the colour tokens in app.css, in every theme, for the pairs the app draws.
 * Run `bun src/styles/contrast.ts` for the full table; contrast.test.ts fails on any pair below its minimum.
 *
 * Pairs come from two places. PAIRS lists the token pairs every screen relies on. The source scan
 * adds each `text-*` with a `bg-*` in the same class string, so a new tinted chip is checked too.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

type Rgba = { r: number; g: number; b: number; a: number };
export type Theme = "light" | "dark" | "light-more" | "dark-more";
type Kind = "text" | "large-text" | "non-text";

export type Pair = { fg: string; bg: string; kind: Kind; where: string; /** Set for a `dark:` class, which applies in the dark themes only. */ only?: "dark" };
export type Row = Pair & { theme: Theme; ratio: number; min: number };

const MIN: Record<Kind, number> = { text: 4.5, "large-text": 3, "non-text": 3 };
const THEMES: Theme[] = ["light", "dark", "light-more", "dark-more"];

/** Page backgrounds a token can sit on. */
const SURFACES = ["background", "surface", "surface-2"];
/** Where a tinted chip or banner (`bg-x/n`) sits: on the page or on a card. */
const TINT_BASES = ["background", "surface"];
/** Text colours. Brand is a fill under 4.5:1 on the dark surfaces, so text and focus rings use link. */
const TEXT = ["text", "text-2", "text-3", "link", "danger", "success", "warning", "purple", "employment"];

/** What every screen relies on, whether or not one class string holds both halves. */
export const PAIRS: Pair[] = [
  ...TEXT.flatMap((fg) => SURFACES.map((bg) => ({ fg, bg, kind: "text" as const, where: "text on a page, card or grouped row" }))),
  { fg: "on-brand", bg: "brand", kind: "text", where: "filled button" },
  { fg: "on-success", bg: "success", kind: "text", where: "success badge" },
  { fg: "on-warning", bg: "warning", kind: "text", where: "warning badge" },
  { fg: "on-danger", bg: "danger", kind: "text", where: "destructive button" },
  { fg: "text-reversed", bg: "text", kind: "text", where: "tooltip and inverted chip" },
  ...SURFACES.flatMap((bg) => [
    { fg: "border", bg, kind: "non-text" as const, where: "input and control boundary (1.4.11)" },
    { fg: "focus", bg, kind: "non-text" as const, where: "focus outline (1.4.11, 2.4.7)" },
    { fg: "ring", bg, kind: "non-text" as const, where: "@ui-sdk focus outline (--ui-ring)" },
    { fg: "text-3", bg, kind: "non-text" as const, where: "meaningful icon (1.4.11)" },
  ]),
  ...["background", "surface"].map((bg) => ({ fg: "brand", bg, kind: "non-text" as const, where: "selected border or check icon on a card" })),
];

function parseColor(value: string, token: (name: string) => Rgba): Rgba {
  const v = value.trim();
  const ref = /^var\(--tx-([\w-]+)\)$/.exec(v);
  if (ref) return token(ref[1]);
  const hex = /^#([0-9a-f]{6})$/i.exec(v);
  if (hex) {
    const n = Number.parseInt(hex[1], 16);
    return { r: n >> 16, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  const rgb = /^rgb\((\d+) (\d+) (\d+)(?: \/ ([\d.]+))?\)$/.exec(v);
  if (rgb) return { r: +rgb[1], g: +rgb[2], b: +rgb[3], a: rgb[4] === undefined ? 1 : +rgb[4] };
  const mix = /^color-mix\(in srgb, (.+) (\d+)%, transparent\)$/.exec(v);
  if (mix) {
    const c = parseColor(mix[1], token);
    return { ...c, a: (c.a * +mix[2]) / 100 };
  }
  throw new Error(`contrast.ts cannot read the colour ${v}`);
}

function lookup(tokens: Map<string, Rgba>, name: string): Rgba {
  const c = tokens.get(name);
  if (!c) throw new Error(`no --tx-${name} token`);
  return c;
}

/** The `--tx-*` colours and `--ui-ring` a block declares, named without the `tx-` prefix. */
function declarations(block: string): [string, string][] {
  return [...block.matchAll(/--(tx-|ui-ring)([\w-]*):\s*([^;]+);/g)]
    .filter((m) => m[1] === "tx-" || m[2] === "")
    .filter((m) => !m[2].startsWith("shadow-"))
    .map((m) => [m[1] === "ui-ring" ? "ring" : m[2], m[3]]);
}

/**
 * Every `--tx-*` colour per theme, plus `ring` (the @ui-sdk focus colour), white and black. As in
 * the browser, a `var()` resolves after the theme's blocks merge, so a dark override reaches it.
 */
export function readTokens(css: string): Record<Theme, Map<string, Rgba>> {
  const block = (selector: RegExp, from = 0) => {
    const at = css.slice(from).search(selector);
    if (at < 0) throw new Error(`app.css has no ${selector}`);
    const start = css.indexOf("{", from + at) + 1;
    return css.slice(start, css.indexOf("}", start));
  };
  const more = css.indexOf("@media (prefers-contrast: more)");
  const base = [block(/:root \{/), block(/@layer components \{\s*:root \{/)];
  const dark = block(/:root\[data-theme="dark"\] \{/);
  const layers: Record<Theme, string[]> = {
    light: base,
    dark: [...base, dark],
    "light-more": [...base, block(/:root \{/, more)],
    "dark-more": [...base, dark, block(/:root\[data-theme="dark"\] \{/, more)],
  };
  const result = {} as Record<Theme, Map<string, Rgba>>;
  for (const theme of THEMES) {
    const raw = new Map(layers[theme].flatMap(declarations));
    const tokens = new Map<string, Rgba>([
      ["white", { r: 255, g: 255, b: 255, a: 1 }],
      ["black", { r: 0, g: 0, b: 0, a: 1 }],
    ]);
    const token = (name: string): Rgba => {
      if (!tokens.has(name)) {
        const value = raw.get(name);
        if (value === undefined) throw new Error(`no --tx-${name} token`);
        tokens.set(name, parseColor(value, token));
      }
      return tokens.get(name)!;
    };
    for (const name of raw.keys()) token(name);
    result[theme] = tokens;
  }
  return result;
}

const over = (top: Rgba, under: Rgba): Rgba => ({
  r: top.r * top.a + under.r * (1 - top.a),
  g: top.g * top.a + under.g * (1 - top.a),
  b: top.b * top.a + under.b * (1 - top.a),
  a: 1,
});

function luminance({ r, g, b }: Rgba) {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function ratio(fg: Rgba, bg: Rgba) {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `name` or `name/alpha` as a colour; a translucent one is laid over `under`. */
function resolve(tokens: Map<string, Rgba>, spec: string, under: Rgba): Rgba {
  const [name, alpha] = spec.split("/");
  const c = lookup(tokens, name);
  return over({ ...c, a: c.a * (alpha === undefined ? 1 : +alpha / 100) }, under);
}

/** The lowest ratio of a pair: a translucent background can sit on any page surface. */
function evaluate(tokens: Map<string, Rgba>, pair: Pair): number {
  const bases = pair.bg.includes("/") || lookup(tokens, pair.bg.split("/")[0]).a < 1 ? TINT_BASES : [pair.bg];
  return Math.min(
    ...bases.map((base) => {
      const page = lookup(tokens, base.split("/")[0]);
      const bg = resolve(tokens, pair.bg, page);
      return ratio(resolve(tokens, pair.fg, bg), bg);
    }),
  );
}

const COLOR = "(background|surface-2|surface|text-reversed|text-2|text-3|text|link|on-brand|brand|on-success|success|on-warning|warning|on-danger|danger|purple|employment|white|black)(?:/(\\d+))?";
const CLASS = new RegExp(`^((?:[\\w\\-\\[\\]=&>*:.()]+:)*)(text|bg|placeholder:text)-${COLOR}$`);
const LARGE = /\btext-(large-title|title|amount|amount-display|stat|hero)\b/;
const LARGE_IF_BOLD = /\btext-(title2|title3)\b/;
const BOLD = /\bfont-(semibold|bold|heavy|black)\b/;

/**
 * Background classes that sit on a photo or a job colour, where the page token under them is not
 * what the reader sees. axe checks those on the rendered page.
 */
const OVER_MEDIA = /\bbg-black\/\d+|\bbg-white\/\d+/;

/** Each `text-*` with a `bg-*` of the same variant (or the base `bg-*`) in one string literal. */
export function scanSource(root: string): Pair[] {
  const pairs: Pair[] = [];
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !e.name.includes(".test.") ? [join(dir, e.name)] : []));
  for (const file of walk(root)) {
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, i) => {
      for (const literal of line.match(/"[^"]*"|`[^`]*`|'[^']*'/g) ?? []) {
        if (OVER_MEDIA.test(literal)) continue;
        const fgs = new Map<string, string>();
        const bgs = new Map<string, string>();
        for (const word of literal.slice(1, -1).split(/\s+/)) {
          const m = CLASS.exec(word);
          if (!m) continue;
          const variant = m[1];
          const color = m[4] ? `${m[3]}/${m[4]}` : m[3];
          if (m[2] === "bg") bgs.set(variant, color);
          else fgs.set(m[2] === "placeholder:text" ? `${variant}placeholder:` : variant, color);
        }
        if (bgs.size === 0 || fgs.size === 0) continue;
        const large = LARGE.test(literal) || (LARGE_IF_BOLD.test(literal) && BOLD.test(literal));
        const where = `${relative(join(root, ".."), file)}:${i + 1}`;
        for (const [variant, fg] of fgs) {
          const bg = bgs.get(variant) ?? bgs.get(variant.replace("placeholder:", "")) ?? bgs.get("");
          if (!bg) continue;
          const only = variant.includes("dark:") ? ("dark" as const) : undefined;
          pairs.push({ fg, bg, kind: large ? "large-text" : "text", where, only });
        }
        for (const [variant, bg] of bgs) {
          if (fgs.has(variant) || variant === "") continue;
          const fg = fgs.get("");
          if (fg) pairs.push({ fg, bg, kind: large ? "large-text" : "text", where: `${where} (${variant.slice(0, -1)})`, only: variant.includes("dark:") ? "dark" : undefined });
        }
      }
    });
  }
  return pairs;
}

export function audit(css: string, pairs: Pair[]): Row[] {
  const themes = readTokens(css);
  return THEMES.flatMap((theme) =>
    pairs
      .filter((p) => !p.only || theme.startsWith(p.only))
      .map((p) => ({ ...p, theme, ratio: evaluate(themes[theme], p), min: MIN[p.kind] })),
  );
}

export function auditApp(): Row[] {
  const src = join(import.meta.dir, "..");
  const css = readFileSync(join(import.meta.dir, "app.css"), "utf8");
  return audit(css, [...PAIRS, ...scanSource(src)]);
}

if (import.meta.main) {
  const rows = auditApp();
  const seen = new Set<string>();
  const failing = rows.filter((r) => r.ratio < r.min);
  console.log("theme\tfg\tbg\tkind\tratio\tmin\twhere");
  for (const r of [...failing, ...rows.filter((r) => r.ratio >= r.min)]) {
    const key = `${r.theme} ${r.fg} ${r.bg} ${r.kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    console.log(`${r.theme}\t${r.fg}\t${r.bg}\t${r.kind}\t${r.ratio.toFixed(2)}${r.ratio < r.min ? " FAIL" : ""}\t${r.min}\t${r.where}`);
  }
  console.log(`\n${failing.length} failing of ${rows.length} checked pairs`);
}
