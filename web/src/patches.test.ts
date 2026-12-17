import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  dependencies: Record<string, string>;
  patchedDependencies: Record<string, string>;
};

// bun applies a patch only to the exact version in its key, so an upgrade drops it without a warning.
test("the @ui-sdk/core patch matches the pinned version", () => {
  expect(Object.keys(pkg.patchedDependencies)).toEqual([`@ui-sdk/core@${pkg.dependencies["@ui-sdk/core"]}`]);
});
