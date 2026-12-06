import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { JOB_COLORS, relativeLuminance } from "@/ui/JobColor";
import { emWidth, legibleJobColor, TILE_TOKENS } from "./cellColors";

const css = readFileSync(new URL("../../styles/app.css", import.meta.url), "utf8");
const block = (selector: string) => css.slice(css.indexOf(selector), css.indexOf("}", css.indexOf(selector)));
const token = (scope: string, name: string) => new RegExp(`--tx-${name}:\\s*(#[0-9a-f]{6})`, "i").exec(scope)?.[1]?.toLowerCase();

const contrast = (a: string, b: string) => {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

describe("tile tokens", () => {
  test("match the colours app.css draws the tiles with", () => {
    const light = block(":root {");
    const dark = block(':root[data-theme="dark"]');
    const names = { page: "background", surface: "surface", text: "text", brand: "brand", warning: "warning" } as const;
    for (const [key, name] of Object.entries(names) as [keyof typeof names, string][]) {
      expect(TILE_TOKENS.light[key], `light ${name}`).toBe(token(light, name)!);
      // The dark block repeats only what differs, so a value it leaves out is the light one.
      expect(TILE_TOKENS.dark[key], `dark ${name}`).toBe((token(dark, name) ?? token(light, name))!);
    }
  });
});

describe("legibleJobColor", () => {
  const surface = { light: TILE_TOKENS.light.surface, dark: TILE_TOKENS.dark.surface };

  test("reads at 4.5:1 on the plain tile for every workplace colour, in both themes", () => {
    for (const { hex } of JOB_COLORS) {
      for (const theme of ["light", "dark"] as const) {
        expect(contrast(legibleJobColor(hex, theme), surface[theme]), `${hex} ${theme}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  test("leaves a colour that already reads alone", () => {
    expect(legibleJobColor("#1D4ED8", "light")).toBe("#1d4ed8");
  });
});

describe("emWidth", () => {
  test("is wider for more digits and narrower for separators", () => {
    expect(emWidth("16:00")).toBeCloseTo(4 * 0.62 + 0.3);
    expect(emWidth("12,345")).toBeGreaterThan(emWidth("16:00"));
  });
});
