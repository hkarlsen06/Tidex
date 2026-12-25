import { expect, mock, test } from "bun:test";

mock.module("@/i18n", () => ({ currentLanguage: () => "en", currentLocale: () => "en-GB", t: (key: string) => key }));
const { previewKind } = await import("./format");

test("a shared shift without a caption previews as a shift, not as unsupported", () => {
  expect(previewKind({ body: null, attachments: [] }, true)).toBe("shift_snapshot");
  expect(previewKind({ body: " See you ", attachments: [] }, true)).toBe("text");
  expect(previewKind({ body: null, attachments: [{}] }, false)).toBe("image");
  expect(previewKind({ body: "", attachments: [] }, false)).toBe("unknown");
});
