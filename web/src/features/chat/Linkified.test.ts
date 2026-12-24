import { expect, test } from "bun:test";
import { linksIn } from "./Linkified";

const urls = (text: string) => linksIn(text).map((link) => link.url);

test("a domain with æ, ø or å links as a whole, never its ASCII tail", () => {
  expect(urls("sjømat.no")).toEqual(["https://sjømat.no"]);
  expect(urls("se blåbær.no i dag")).toEqual(["https://blåbær.no"]);
  expect(urls("www.smørbrød.no/meny.")).toEqual(["https://www.smørbrød.no/meny"]);
});

test("an email address stays text, also with a dot before the @", () => {
  expect(urls("skriv til ola.nordmann@firma.no")).toEqual([]);
  expect(urls("ola@firma.no og kari.æøå@blåbær.no")).toEqual([]);
});

test("plain domains and addresses with a scheme still link", () => {
  expect(urls("tidex.no, https://example.com/a?b=1.")).toEqual(["https://tidex.no", "https://example.com/a?b=1"]);
  expect(urls("javascript:alert(1) data:text/html,x")).toEqual([]);
});
