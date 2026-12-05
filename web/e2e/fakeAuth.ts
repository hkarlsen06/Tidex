/**
 * Sign-in without Clerk, for the throwaway backend only. e2e/backend.ts deploys a second auth
 * provider there that trusts tokens signed with this key, and the e2e build's @clerk/react
 * (e2e/browser/clerk.tsx) hands such a token to Convex. The key lives in the owner's secrets
 * folder; no other deployment knows it.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject, randomUUID, sign } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { SECRETS_DIR } from "./env";

export const E2E_ISSUER = "https://e2e.tidex.invalid";
const KEY_FILE = `${SECRETS_DIR}/e2e-jwt-key.json`;
/** Long enough for any test, so no page ever refreshes its token. */
const LIFETIME_S = 4 * 60 * 60;

let cached: { privateKey: KeyObject; kid: string } | undefined;

function signingKey() {
  if (cached) return cached;
  if (!existsSync(KEY_FILE)) {
    const jwk = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" });
    writeFileSync(KEY_FILE, JSON.stringify({ kid: randomUUID(), jwk }), { mode: 0o600, flag: "wx" });
  }
  const { kid, jwk } = JSON.parse(readFileSync(KEY_FILE, "utf8")) as { kid: string; jwk: JsonWebKey };
  cached = { privateKey: createPrivateKey({ key: jwk, format: "jwk" }), kid };
  return cached;
}

/** The auth.config.ts provider that trusts these tokens, with the public key inlined. */
export function e2eAuthProvider() {
  const { privateKey, kid } = signingKey();
  const jwk = { ...createPublicKey(privateKey).export({ format: "jwk" }), kid, alg: "ES256", use: "sig" };
  return {
    type: "customJwt",
    applicationID: "convex",
    issuer: E2E_ISSUER,
    jwks: `data:text/plain;charset=utf-8;base64,${Buffer.from(JSON.stringify({ keys: [jwk] })).toString("base64")}`,
    algorithm: "ES256",
  };
}

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** A token like Clerk's session token, with the user in `sub` and the session in `sid`. */
export function mintToken(claims: { sub: string; sid: string; email?: string; name?: string }): string {
  const { privateKey, kid } = signingKey();
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: "ES256", typ: "JWT", kid })}.${b64({ ...claims, iss: E2E_ISSUER, aud: "convex", iat: now, nbf: now - 5, exp: now + LIFETIME_S })}`;
  const signature = sign("sha256", Buffer.from(body), { key: privateKey, dsaEncoding: "ieee-p1363" });
  return `${body}.${signature.toString("base64url")}`;
}

export const fakeUserId = () => `user_e2e${randomUUID().replaceAll("-", "")}`;
export const fakeSessionId = () => `sess_e2e${randomUUID().replaceAll("-", "")}`;
