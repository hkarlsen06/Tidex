import { expect, test } from "bun:test";
import { buttonClass } from "./Button";

const classes = (s: string) => s.split(" ");

test("a caller's height, padding and text colour replace the variant's", () => {
  const compact = classes(buttonClass("secondary", { className: "min-h-11 px-5 flex-1" }));
  expect(compact).toContain("min-h-11");
  expect(compact).not.toContain("min-h-12");
  expect(compact).toContain("px-5");
  expect(compact).not.toContain("px-6");
  expect(compact).toContain("py-3");

  const trash = classes(buttonClass("icon", { className: "text-danger" }));
  expect(trash).toContain("text-danger");
  expect(trash).not.toContain("text-text-2");
});

test("a text size and a text colour don't replace each other", () => {
  const smaller = classes(buttonClass("secondary", { className: "text-subheadline" }));
  expect(smaller).toContain("text-subheadline");
  expect(smaller).not.toContain("text-callout");
  expect(smaller).toContain("text-text");
});

test("prefixed classes stay", () => {
  expect(classes(buttonClass("plain", { className: "text-danger" }))).toContain("disabled:text-text-3");
});

test("a caller's fill replaces the variant's fill and its hover fill", () => {
  const tinted = classes(buttonClass("icon", { className: "bg-brand/10" }));
  expect(tinted).toContain("bg-brand/10");
  expect(tinted.some((c) => c.startsWith("hover:") && c.includes("bg-"))).toBe(false);
});
