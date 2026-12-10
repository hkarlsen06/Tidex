import { applyLiveStatus, parseLiveStatus } from "../lib/app-status.mjs";

// _headers does not reach a Function's response, so these repeat what it gives the static file.
// The web app at app.tidex.no reads this file cross-origin.
const HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "X-Content-Type-Options": "nosniff",
};

/** The committed app-config.json with the live maintenance switch from KV on top. */
export async function onRequestGet({ env, next }) {
  const file = await next();
  if (!file.ok) return file;
  const text = await file.text();
  // Without the binding, the committed file still works, and scripts/app-status reports that its switch never went live.
  if (!env.APP_STATUS) return new Response(text, { headers: HEADERS });
  let live;
  try {
    live = parseLiveStatus(await env.APP_STATUS.get("status"));
  } catch {
    // The apps keep their last answer after a failed check, so a KV outage neither starts nor ends maintenance.
    return new Response("APP_STATUS unavailable", { status: 503, headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" } });
  }
  if (!live) return new Response(text, { headers: HEADERS });
  return Response.json(applyLiveStatus(JSON.parse(text), live), { headers: HEADERS });
}
