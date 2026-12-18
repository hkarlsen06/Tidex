import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import services from "../services.json" with { type: "json" };
import worker from "./worker.js";

const get = (url, headers = {}) => new Request(url, { headers });

async function withOrigin(respond, run) {
  const original = globalThis.fetch;
  globalThis.fetch = async (request) => respond(request);
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
}

test("passes healthy and client-error origin responses through", async () => {
  for (const status of [200, 302, 404, 405]) {
    const response = await withOrigin(
      () => new Response("origin", { status }),
      () => worker.fetch(get("https://status.tidex.no/")),
    );
    assert.equal(response.status, status);
    assert.equal(await response.text(), "origin");
  }
});

test("serves the notice when the tunnel is down or the origin fails", async () => {
  for (const respond of [
    () => new Response("", { status: 530 }),
    () => new Response("", { status: 502 }),
    () => Promise.reject(new Error("timeout")),
  ]) {
    const response = await withOrigin(respond, () => worker.fetch(get("https://status.tidex.no/")));
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    const html = await response.text();
    assert.match(html, /Status updates are paused/);
    assert.match(html, /href="https:\/\/tidex\.no\/"/);
  }
});

test("speaks Norwegian only where the page does", async () => {
  const down = () => new Response("", { status: 530 });
  const nb = { "Accept-Language": "nb-NO,nb;q=0.9,en;q=0.8" };
  const paeonia = await withOrigin(down, () => worker.fetch(get("https://status.paeonia.no/", nb)));
  assert.match(await paeonia.text(), /satt på pause/);
  const lyriclint = await withOrigin(down, () =>
    worker.fetch(get("https://status.lyriclint.com/", nb)),
  );
  assert.match(await lyriclint.text(), /Status updates are paused/);
});

test("answers data and asset paths with plain 503s", async () => {
  const response = await withOrigin(
    () => new Response("", { status: 530 }),
    () => worker.fetch(get("https://status.tidex.no/availability.json")),
  );
  assert.equal(response.status, 503);
  assert.match(response.headers.get("Content-Type"), /text\/plain/);
});

test("routes every status domain in the catalog", () => {
  const config = readFileSync(new URL("./wrangler.jsonc", import.meta.url), "utf8");
  for (const { domain } of services) assert.match(config, new RegExp(`"${domain}/\\*"`));
});
