import { expect, test } from "bun:test";
import { maintenanceText, parseMaintenance } from "./maintenance";

const shown = (config: unknown, language: string) => {
  const maintenance = parseMaintenance(config);
  return maintenance && maintenanceText(maintenance, language);
};

test("Tidex is open unless maintenance is exactly true", () => {
  expect(parseMaintenance({})).toBeNull();
  expect(parseMaintenance({ maintenance: false, maintenanceMessage: { en: "Back soon", nb: "Straks tilbake" } })).toBeNull();
  expect(parseMaintenance({ maintenance: "true" })).toBeNull();
  expect(parseMaintenance(null)).toBeNull();
});

test("maintenance shows the operator's text in the app's language", () => {
  const config = { maintenance: true, maintenanceMessage: { en: " Back by 07:00 ", nb: "Tilbake 07.00" } };
  expect(shown(config, "en")).toBe("Back by 07:00");
  expect(shown(config, "de")).toBe("Back by 07:00");
  expect(shown(config, "nb")).toBe("Tilbake 07.00");
  expect(shown(config, "nn")).toBe("Tilbake 07.00");
});

test("a missing text falls back to the other language, then to the standard text", () => {
  expect(shown({ maintenance: true, maintenanceMessage: { en: "Back soon", nb: " " } }, "nb")).toBe("Back soon");
  expect(shown({ maintenance: true, maintenanceMessage: { nb: "Straks tilbake" } }, "en")).toBe("Straks tilbake");
  expect(shown({ maintenance: true }, "en")).toBeNull();
});

test("a malformed message still shows maintenance", () => {
  expect(shown({ maintenance: true, maintenanceMessage: "Back soon" }, "en")).toBeNull();
  expect(shown({ maintenance: true, maintenanceMessage: { en: 5, nb: "Straks tilbake" } }, "en")).toBe("Straks tilbake");
});
