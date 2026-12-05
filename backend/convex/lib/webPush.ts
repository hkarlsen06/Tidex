// Web Push in the default Convex runtime, with Web Crypto only: RFC 8291 message
// encryption (aes128gcm) and RFC 8292 VAPID. It sits next to the APNs sender in push.ts,
// which can't move to the Node runtime.

const enc = new TextEncoder();
type Bytes = Uint8Array<ArrayBuffer>;

export type WebPushSubscription = { endpoint: string; p256dh: string; auth: string };
/**
 * What the service worker shows. `url` is the web route a click opens. A message with an `id`
 * is shown once per browser, so a reminder sent again after a lost send doesn't come back.
 * `type` is the iOS notification type, which lets a page that is open handle chat and share
 * pushes itself. `badge` is the recipient's unread message count for the app icon. `icon` is the
 * sender's photo on chat messages; see `senderIconUrl`. `shift_ids` lists every shift a shared-shift
 * push covers, so the open app can tell which of them it already announced.
 */
export type WebPushMessage = {
  title: string;
  body: string;
  tag: string;
  url: string;
  id?: string;
  type?: string;
  message_id?: string;
  badge?: number;
  icon?: string;
  shift_ids?: string[];
};
export type WebPushOptions = { ttl: number; urgency: "very-low" | "low" | "normal" | "high"; topic?: string };
export type WebPushOutcome = "sent" | "gone" | "retryable" | "failed";
export type Vapid = { subject: string; publicKey: string; privateKey: string };

export const b64url = (bytes: Uint8Array) => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

export const unb64url = (value: string) =>
  Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4)), (c) =>
    c.charCodeAt(0),
  );

function concat(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

async function hmac(key: Bytes, data: Bytes) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}

// RFC 5869 with one output block, which covers every length here. Built on HMAC so it
// doesn't depend on the isolate's HKDF support.
const hkdf = async (salt: Bytes, ikm: Bytes, info: Bytes, length: number) =>
  (await hmac(await hmac(salt, ikm), concat(info, new Uint8Array([1])))).slice(0, length);

/** A P-256 key pair from a raw public point (65 bytes) and private scalar, both base64url. */
function jwk(publicKey: string, privateKey: string): JsonWebKey {
  const point = unb64url(publicKey);
  if (point.length !== 65 || point[0] !== 4) throw new Error("Expected an uncompressed P-256 public key");
  return { kty: "EC", crv: "P-256", x: b64url(point.slice(1, 33)), y: b64url(point.slice(33, 65)), d: privateKey, ext: true };
}

const RECORD_SIZE = 4096;
const HEADER_SIZE = 86;
/** Push services take at most 4096 bytes of body: header, payload, delimiter and tag. */
export const MAX_PAYLOAD_BYTES = RECORD_SIZE - HEADER_SIZE - 1 - 16;

// The hosts the web app's img-src allows: Clerk and Google profile photos, and Convex file storage.
const ICON_HOSTS = ["img.clerk.com", "lh3.googleusercontent.com", "convex.tidex.no", "actions.tidex.no"];

/** A sender's photo the notification may show: https, a trusted host, short enough to leave room for the body. */
export function senderIconUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 512) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const trusted = url.protocol === "https:" && url.port === "" && url.username === "" && url.password === "" && ICON_HOSTS.includes(url.hostname);
  return trusted ? url.href : null;
}

/**
 * Drops `shift_ids`, then shortens the body by whole characters, until the message fits in one
 * push. Without the IDs the app still shows the push.
 */
export function fitMessage(message: WebPushMessage): WebPushMessage {
  const size = (m: WebPushMessage) => enc.encode(JSON.stringify(m)).length;
  if (size(message) <= MAX_PAYLOAD_BYTES) return message;
  if (message.shift_ids !== undefined) {
    const { shift_ids: _, ...rest } = message;
    return fitMessage(rest);
  }
  const chars = [...message.body];
  let low = 0;
  let high = chars.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (size({ ...message, body: `${chars.slice(0, mid).join("")}…` }) <= MAX_PAYLOAD_BYTES) low = mid;
    else high = mid - 1;
  }
  return { ...message, body: `${chars.slice(0, low).join("")}…` };
}

/**
 * The aes128gcm body for one subscription. `sender` and `salt` are for the RFC test vector;
 * every real message gets a fresh key pair and salt.
 */
export async function encrypt(
  subscription: Pick<WebPushSubscription, "p256dh" | "auth">,
  payload: Bytes,
  fixed: { sender?: { publicKey: string; privateKey: string }; salt?: Bytes } = {},
) {
  if (payload.length > MAX_PAYLOAD_BYTES) throw new Error(`Web push payload is ${payload.length} bytes`);
  const uaPublic = unb64url(subscription.p256dh);
  const authSecret = unb64url(subscription.auth);
  const ecdh = { name: "ECDH", namedCurve: "P-256" } as const;
  let senderPrivate: CryptoKey;
  let asPublic: Bytes;
  if (fixed.sender === undefined) {
    const pair = (await crypto.subtle.generateKey(ecdh, true, ["deriveBits"])) as CryptoKeyPair;
    senderPrivate = pair.privateKey;
    asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  } else {
    senderPrivate = await crypto.subtle.importKey("jwk", jwk(fixed.sender.publicKey, fixed.sender.privateKey), ecdh, false, ["deriveBits"]);
    asPublic = unb64url(fixed.sender.publicKey);
  }
  const receiver = await crypto.subtle.importKey("raw", uaPublic, ecdh, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: receiver }, senderPrivate, 256));
  const ikm = await hkdf(authSecret, shared, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const salt = fixed.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  // One record, so the padding delimiter is 0x02 (last record).
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, concat(payload, new Uint8Array([2]))));
  const header = new Uint8Array(HEADER_SIZE);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = asPublic.length;
  header.set(asPublic, 21);
  return concat(header, ciphertext);
}

const signingKeys = new Map<string, Promise<CryptoKey>>();

/** The `Authorization` header: an ES256 JWT for the push service's origin, valid 12 hours. */
export async function vapidAuthorization(endpoint: string, vapid: Vapid, nowSeconds = Math.floor(Date.now() / 1000)) {
  const cacheKey = `${vapid.publicKey}:${vapid.privateKey}`;
  let key = signingKeys.get(cacheKey);
  if (key === undefined) {
    key = crypto.subtle.importKey("jwk", jwk(vapid.publicKey, vapid.privateKey), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    signingKeys.set(cacheKey, key);
  }
  const part = (o: object) => b64url(enc.encode(JSON.stringify(o)));
  const input = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: nowSeconds + 12 * 3600, sub: vapid.subject })}`;
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, await key, enc.encode(input)));
  if (signature.length !== 64) throw new Error(`Unexpected ECDSA signature length ${signature.length}`);
  return `vapid t=${input}.${b64url(signature)}, k=${vapid.publicKey}`;
}

export function vapidFromEnv(): Vapid | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim() ?? "";
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() ?? "";
  const subject = process.env.VAPID_SUBJECT?.trim() ?? "";
  return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null;
}

export const webPushConfigured = () => vapidFromEnv() !== null;

/** 404 and 410 mean the browser dropped the subscription. 413 and the 4xx key errors won't fix themselves. */
export function classifyWebPushStatus(status: number): WebPushOutcome {
  if (status >= 200 && status < 300) return "sent";
  if (status === 404 || status === 410) return "gone";
  if (status === 429 || status >= 500) return "retryable";
  return "failed";
}

/** A Topic header (at most 32 URL-safe characters) from any collapse key. */
export async function topicFor(key: string) {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(key)))).slice(0, 32);
}

/** The request a push service gets for one message. */
export async function webPushRequest(subscription: WebPushSubscription, message: WebPushMessage, options: WebPushOptions, vapid: Vapid) {
  const headers: Record<string, string> = {
    Authorization: await vapidAuthorization(subscription.endpoint, vapid),
    "Content-Encoding": "aes128gcm",
    "Content-Type": "application/octet-stream",
    TTL: String(Math.max(0, Math.floor(options.ttl))),
    Urgency: options.urgency,
  };
  if (options.topic !== undefined) headers.Topic = options.topic;
  return { url: subscription.endpoint, headers, body: await encrypt(subscription, enc.encode(JSON.stringify(fitMessage(message)))) };
}

const FETCH_TIMEOUT_MS = 15_000;

export async function sendWebPush(
  subscription: WebPushSubscription,
  message: WebPushMessage,
  options: WebPushOptions,
  vapid: Vapid,
): Promise<WebPushOutcome> {
  const request = await webPushRequest(subscription, message, options, vapid);
  const response = await fetch(request.url, {
    method: "POST",
    headers: request.headers,
    body: request.body,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const outcome = classifyWebPushStatus(response.status);
  if (outcome !== "sent") {
    console.error(`Web push ${response.status} via ${new URL(subscription.endpoint).host}: ${(await response.text()).slice(0, 300)}`);
  }
  return outcome;
}

// ---------- Subscriptions ----------

const PUSH_HOSTS = ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"];
const PUSH_HOST_SUFFIXES = [".push.apple.com", ".notify.windows.com"];

/** The server POSTs to this URL, so only the browsers' own push services are allowed. */
export function isAllowedPushEndpoint(endpoint: string) {
  if (endpoint.length > 2048) return false;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOSTS.includes(host) || PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);
}

/** A subscription's keys: a 65-byte uncompressed P-256 point and a 16-byte auth secret. */
export function validSubscriptionKeys(p256dh: string, auth: string) {
  const b64 = /^[A-Za-z0-9_-]+={0,2}$/;
  if (!b64.test(p256dh) || !b64.test(auth)) return false;
  try {
    const point = unb64url(p256dh.replace(/=+$/, ""));
    return point.length === 65 && point[0] === 4 && unb64url(auth.replace(/=+$/, "")).length === 16;
  } catch {
    return false;
  }
}
