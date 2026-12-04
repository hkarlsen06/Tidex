// Clerk sends webhooks through Svix, which signs each one: an HMAC-SHA256 of
// `<svix-id>.<svix-timestamp>.<body>` keyed with the endpoint's `whsec_<base64>` secret, sent as
// space-separated `v1,<base64 signature>` entries in `svix-signature`.

/** How far the signed timestamp may be from now, which stops a recorded request being replayed later. */
const TOLERANCE_SECONDS = 5 * 60;

const bytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

/** True when `body` came from Clerk with these headers. */
export async function isSignedByClerk(secret: string, headers: Headers, body: string, now = Date.now()): Promise<boolean> {
  const id = headers.get("svix-id");
  const timestamp = headers.get("svix-timestamp");
  const signatures = headers.get("svix-signature");
  if (!id || !timestamp || !signatures || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) return false;
  const key = await crypto.subtle.importKey("raw", bytes(secret.replace(/^whsec_/, "")), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const signed = new TextEncoder().encode(`${id}.${timestamp}.${body}`);
  for (const entry of signatures.split(" ")) {
    const [version, signature] = entry.split(",");
    if (version !== "v1" || !signature) continue;
    try {
      if (await crypto.subtle.verify("HMAC", key, bytes(signature), signed)) return true;
    } catch {}
  }
  return false;
}
