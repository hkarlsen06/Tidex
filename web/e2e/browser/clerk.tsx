/**
 * The e2e build's @clerk/react. vite.config.ts points the app's imports here only with E2E_AUTH=1.
 * A page that loads with an e2e token cookie, which accounts.signIn in e2e/fixtures.ts sets, is
 * signed in as the token's subject without loading clerk-js or calling Clerk.
 * Convex checks the token against the e2e provider on the throwaway backend. Any other page gets
 * the real Clerk.
 */
import {
  ClerkProvider as RealClerkProvider,
  useAuth as realUseAuth,
  useClerk as realUseClerk,
  useUser as realUseUser,
} from "@clerk/react";
import type { ReactNode } from "react";
import { E2E_TOKEN_COOKIE } from "./token";

export * from "@clerk/react";

const token =
  document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${E2E_TOKEN_COOKIE}=`))
    ?.slice(E2E_TOKEN_COOKIE.length + 1) ?? null;

type Claims = { sub: string; sid: string; email?: string; name?: string };
const claims: Claims | null = token
  ? (JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))) as Claims)
  : null;

function unsupported(what: string): never {
  throw new Error(`${what} needs the real Clerk: tag the test @clerk`);
}

const [firstName = "", ...rest] = (claims?.name ?? "").split(" ");
const email = claims?.email ? { id: "e2e-email", emailAddress: claims.email, verification: { status: "verified" } } : null;

/** The fields the settings screens read. Anything that would change the Clerk user throws. */
const user = claims && {
  id: claims.sub,
  firstName,
  lastName: rest.join(" "),
  fullName: claims.name ?? null,
  primaryEmailAddress: email,
  primaryEmailAddressId: email?.id ?? null,
  emailAddresses: email ? [email] : [],
  passwordEnabled: true,
  externalAccounts: [],
  verifiedExternalAccounts: [],
  hasImage: false,
  imageUrl: "",
  update: () => unsupported("Changing the Clerk user"),
  updatePassword: () => unsupported("Changing the password"),
  createEmailAddress: () => unsupported("Adding an email address"),
  createExternalAccount: () => unsupported("Connecting an account"),
  getSessions: () => unsupported("Listing sessions"),
};

const session = claims && { id: claims.sid, getToken: async () => token };

/** Ends the e2e session; the page reloads into the signed-out app, which uses the real Clerk. */
async function signOut() {
  document.cookie = `${E2E_TOKEN_COOKIE}=; path=/; max-age=0`;
  location.assign("/sign-in");
  await new Promise(() => {});
}

const auth = claims && {
  isLoaded: true,
  isSignedIn: true,
  userId: claims.sub,
  sessionId: claims.sid,
  getToken: async () => token,
  signOut,
};

const clerk = claims && { loaded: true, user, session, signOut };
const userState = { isLoaded: true, isSignedIn: true, user };

function FakeClerkProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export const ClerkProvider = (claims ? FakeClerkProvider : RealClerkProvider) as typeof RealClerkProvider;
export const useAuth = (claims ? () => auth : realUseAuth) as typeof realUseAuth;
export const useClerk = (claims ? () => clerk : realUseClerk) as typeof realUseClerk;
export const useUser = (claims ? () => userState : realUseUser) as typeof realUseUser;
