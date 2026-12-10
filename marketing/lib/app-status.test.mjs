import { expect, test } from "bun:test";
import { applyLiveStatus, parseLiveStatus } from "./app-status.mjs";

const committed = { minimumVersion: "3.1.0", maintenance: false, aiListings: { chatgpt: "https://chatgpt.com/x" } };

test("no switch, or a bad one, leaves app-config.json as committed", () => {
  for (const text of [null, "", "not json", "[]", "{}", '{"maintenance": false}', '{"maintenance": "true"}']) {
    expect(applyLiveStatus(committed, parseLiveStatus(text))).toEqual(committed);
  }
});

test("the switch turns maintenance on and keeps the other fields", () => {
  expect(applyLiveStatus(committed, parseLiveStatus('{"maintenance": true}'))).toEqual({ ...committed, maintenance: true });
});

test("the switch's message replaces a committed one, and needs both languages", () => {
  const withMessage = { ...committed, maintenanceMessage: { en: "Old", nb: "Gammel" } };
  const both = '{"maintenance": true, "maintenanceMessage": {"en": "Back by 07:00", "nb": "Tilbake 07.00"}}';
  expect(applyLiveStatus(withMessage, parseLiveStatus(both))).toEqual({
    ...committed,
    maintenance: true,
    maintenanceMessage: { en: "Back by 07:00", nb: "Tilbake 07.00" },
  });
  const englishOnly = '{"maintenance": true, "maintenanceMessage": {"en": "Back soon", "nb": " "}}';
  expect(applyLiveStatus(withMessage, parseLiveStatus(englishOnly))).toEqual({ ...committed, maintenance: true });
});
