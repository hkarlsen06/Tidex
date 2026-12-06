import { expect, test } from "bun:test";
import { audit, auditApp } from "./contrast";

test("every token pair the app draws meets WCAG 2.2 AA in light, dark and both Increase Contrast themes", () => {
  const failing = auditApp()
    .filter((r) => r.ratio < r.min)
    .map((r) => `${r.theme} ${r.fg} on ${r.bg}: ${r.ratio.toFixed(2)} < ${r.min} (${r.where})`);
  expect(failing).toEqual([]);
});

test("a translucent tint counts against the page under it", () => {
  const css = `:root { --tx-background: #ffffff; --tx-surface: #ffffff; --tx-surface-2: #ffffff; --tx-text: #767676; }
:root[data-theme="dark"] { --tx-text: #767676; }
@media (prefers-contrast: more) { :root { } :root[data-theme="dark"] { } }
@layer components { :root { --ui-ring: var(--tx-text); } }`;
  const [plain, tinted] = audit(css, [
    { fg: "text", bg: "surface", kind: "text", where: "" },
    { fg: "text", bg: "text/20", kind: "text", where: "" },
  ]);
  expect(plain.ratio).toBeCloseTo(4.54, 2);
  expect(tinted.ratio).toBeLessThan(4.5);
});
