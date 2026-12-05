import { describe, expect, test } from "bun:test";
import { createECDH } from "node:crypto";
import ece from "http_ece";
import { importJWK, jwtVerify } from "jose";
import {
  b64url,
  classifyWebPushStatus,
  encrypt,
  fitMessage,
  isAllowedPushEndpoint,
  senderIconUrl,
  topicFor,
  unb64url,
  validSubscriptionKeys,
  vapidAuthorization,
  webPushRequest,
} from "../convex/lib/webPush";

// RFC 8291 section 5 and appendix A.
const rfc = {
  plaintext: "When I grow up, I want to be a watermelon",
  sender: {
    publicKey: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
    privateKey: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  },
  receiver: {
    publicKey: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
    privateKey: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
  },
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  body:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml" +
    "mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT" +
    "pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

const text = (s: string) => new TextEncoder().encode(s);

/** A browser's side of a subscription, made with Node's crypto rather than the sender's code. */
function browser() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return {
    subscription: { endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: b64url(ecdh.getPublicKey()), auth: b64url(auth) },
    decrypt: (body: Uint8Array) =>
      new TextDecoder().decode(ece.decrypt(Buffer.from(body), { version: "aes128gcm", privateKey: ecdh, authSecret: b64url(auth) })),
  };
}

describe("RFC 8291 encryption", () => {
  test("the section 5 example's keys and salt give its exact body", async () => {
    const body = await encrypt({ p256dh: rfc.receiver.publicKey, auth: rfc.auth }, text(rfc.plaintext), {
      sender: rfc.sender,
      salt: unb64url(rfc.salt),
    });
    expect(b64url(body)).toBe(rfc.body);
  });

  test("an independent decrypter reads the example body with the receiver's private key", () => {
    const receiver = createECDH("prime256v1");
    receiver.setPrivateKey(Buffer.from(unb64url(rfc.receiver.privateKey)));
    const plain = ece.decrypt(Buffer.from(unb64url(rfc.body)), { version: "aes128gcm", privateKey: receiver, authSecret: rfc.auth });
    expect(new TextDecoder().decode(plain)).toBe(rfc.plaintext);
  });

  test("a message with fresh keys round-trips through http_ece", async () => {
    const b = browser();
    const message = JSON.stringify({ title: "Tidex", body: "Hei på deg 👋", tag: "t", url: "/friends" });
    const first = await encrypt(b.subscription, text(message));
    const second = await encrypt(b.subscription, text(message));
    expect(b.decrypt(first)).toBe(message);
    expect(b64url(first)).not.toBe(b64url(second));
  });

  test("a long message is shortened to fit one push, by whole characters", async () => {
    const b = browser();
    const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"])) as CryptoKeyPair;
    const vapid = {
      publicKey: b64url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))),
      privateKey: (await crypto.subtle.exportKey("jwk", pair.privateKey)).d!,
      subject: "https://tidex.no",
    };
    const body = "😀".repeat(1000) + "漢".repeat(1000);
    const request = await webPushRequest(b.subscription, { title: "Ada", body, tag: "t", url: "/" }, { ttl: 60, urgency: "high" }, vapid);
    expect(request.body.length).toBeLessThanOrEqual(4096);
    const read = JSON.parse(b.decrypt(request.body));
    expect(read.body.endsWith("…")).toBe(true);
    expect(body.startsWith(read.body.slice(0, -1))).toBe(true);
    expect(fitMessage({ title: "t", body: "short", tag: "x", url: "/" }).body).toBe("short");
  });

  test("a shared-shift push with more shift IDs than fit goes without them and keeps its body", () => {
    const message = { title: "Bea", body: "Added 200 shifts", tag: "x", url: "/friends/bea", shift_ids: Array.from({ length: 200 }, () => crypto.randomUUID()) };
    expect(fitMessage(message)).toEqual({ title: "Bea", body: "Added 200 shifts", tag: "x", url: "/friends/bea" });
    const few = { ...message, body: "Added 2 shifts", shift_ids: message.shift_ids.slice(0, 2) };
    expect(fitMessage(few)).toEqual(few);
  });

  test("payloads that wouldn't fit in one 4096-byte record are refused", async () => {
    const b = browser();
    const fits = await encrypt(b.subscription, new Uint8Array(3993));
    expect(fits.length).toBe(4096);
    await expect(encrypt(b.subscription, new Uint8Array(3994))).rejects.toThrow();
  });
});

describe("VAPID", () => {
  test("the JWT is ES256, signed by the key in k, for the endpoint's origin", async () => {
    const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const publicKey = b64url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)));
    const privateKey = (await crypto.subtle.exportKey("jwk", pair.privateKey)).d!;
    const now = 1_800_000_000;
    const header = await vapidAuthorization(
      "https://web.push.apple.com/QGuQyavXutnMH_cFHvjeVXzT/abc?x=1",
      { publicKey, privateKey, subject: "https://tidex.no" },
      now,
    );
    const match = header.match(/^vapid t=([^,]+), k=(.+)$/)!;
    expect(match[2]).toBe(publicKey);
    const point = unb64url(match[2]!);
    const verifyKey = await importJWK(
      { kty: "EC", crv: "P-256", x: b64url(point.slice(1, 33)), y: b64url(point.slice(33)) },
      "ES256",
    );
    const { payload, protectedHeader } = await jwtVerify(match[1]!, verifyKey, { currentDate: new Date(now * 1000) });
    expect(protectedHeader.alg).toBe("ES256");
    expect(payload).toEqual({ aud: "https://web.push.apple.com", exp: now + 12 * 3600, sub: "https://tidex.no" });
  });
});

describe("requests and responses", () => {
  test("the outgoing request carries the RFC 8030 headers and a body the browser can read", async () => {
    const b = browser();
    const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"])) as CryptoKeyPair;
    const vapid = {
      publicKey: b64url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))),
      privateKey: (await crypto.subtle.exportKey("jwk", pair.privateKey)).d!,
      subject: "https://tidex.no",
    };
    const message = { title: "5 hours until next shift", body: "Today at 09:00-17:00", tag: "shift-reminder:s:300", url: "/schedule" };
    const request = await webPushRequest(b.subscription, message, { ttl: 900, urgency: "high", topic: await topicFor("x") }, vapid);
    expect(request.url).toBe(b.subscription.endpoint);
    expect(request.headers).toMatchObject({
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: "900",
      Urgency: "high",
    });
    expect(request.headers.Authorization).toStartWith("vapid t=");
    expect(request.headers.Topic).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(JSON.parse(b.decrypt(request.body))).toEqual(message);
  });

  test("gone subscriptions are told apart from ones worth retrying", () => {
    expect(classifyWebPushStatus(201)).toBe("sent");
    expect(classifyWebPushStatus(404)).toBe("gone");
    expect(classifyWebPushStatus(410)).toBe("gone");
    expect(classifyWebPushStatus(429)).toBe("retryable");
    expect(classifyWebPushStatus(503)).toBe("retryable");
    expect(classifyWebPushStatus(403)).toBe("failed");
    expect(classifyWebPushStatus(413)).toBe("failed");
  });
});

describe("subscriptions", () => {
  test("only the browsers' push services over https are accepted", () => {
    for (const ok of [
      "https://fcm.googleapis.com/fcm/send/abc:def",
      "https://updates.push.services.mozilla.com/wpush/v2/gAAA",
      "https://web.push.apple.com/QGuQyavXutnMH_cFHvjeVXzT",
      "https://api.push.apple.com/x",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
    ]) {
      expect(isAllowedPushEndpoint(ok)).toBe(true);
    }
    for (const bad of [
      "http://fcm.googleapis.com/fcm/send/abc",
      "https://fcm.googleapis.com:8443/fcm/send/abc",
      "https://user@fcm.googleapis.com/fcm/send/abc",
      "https://fcm.googleapis.com.evil.example/x",
      "https://evilpush.apple.com/x",
      "https://push.apple.com/x",
      "https://notify.windows.com/x",
      "https://169.254.169.254/latest/meta-data",
      "https://localhost/x",
      "not a url",
      `https://fcm.googleapis.com/${"a".repeat(2048)}`,
    ]) {
      expect(isAllowedPushEndpoint(bad)).toBe(false);
    }
  });

  test("keys must be a P-256 point and a 16-byte secret", () => {
    const b = browser().subscription;
    expect(validSubscriptionKeys(b.p256dh, b.auth)).toBe(true);
    expect(validSubscriptionKeys(b.p256dh.slice(2), b.auth)).toBe(false);
    expect(validSubscriptionKeys(b.p256dh, b64url(new Uint8Array(15)))).toBe(false);
    expect(validSubscriptionKeys("not base64!", b.auth)).toBe(false);
  });
});

describe("sender photo", () => {
  test("only https photos from hosts the app already trusts reach the notification", () => {
    expect(senderIconUrl("https://img.clerk.com/abc")).toBe("https://img.clerk.com/abc");
    expect(senderIconUrl("https://lh3.googleusercontent.com/a/x=s96")).not.toBeNull();
    expect(senderIconUrl("https://convex.tidex.no/api/storage/1")).not.toBeNull();
    expect(senderIconUrl("http://img.clerk.com/abc")).toBeNull();
    expect(senderIconUrl("https://evil.example/a.png")).toBeNull();
    expect(senderIconUrl("https://img.clerk.com.evil.example/a.png")).toBeNull();
    expect(senderIconUrl("https://img.clerk.com@evil.example/a.png")).toBeNull();
    expect(senderIconUrl(`https://img.clerk.com/${"a".repeat(600)}`)).toBeNull();
    expect(senderIconUrl(null)).toBeNull();
  });
});
