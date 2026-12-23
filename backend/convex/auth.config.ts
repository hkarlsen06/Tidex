import type { AuthConfig } from "convex/server";

// Convex trusts only Clerk tokens. CLERK_JWT_ISSUER_DOMAIN is the Frontend API URL that
// Clerk shows when you activate its Convex integration. Set it per deployment with
// `convex env set`. The provider names Clerk's JWKS directly, so sign-in checks don't
// depend on Clerk's OIDC discovery document, which hung for Paeonia on 2026-12-23.
export default {
  providers: [
    {
      type: "customJwt",
      issuer: process.env.CLERK_JWT_ISSUER_DOMAIN!,
      jwks: `${process.env.CLERK_JWT_ISSUER_DOMAIN}/.well-known/jwks.json`,
      algorithm: "RS256",
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
