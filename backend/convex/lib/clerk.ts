// Clerk Backend API calls. Only actions can use these, because they call fetch.
// CLERK_SECRET_KEY is set per deployment with `convex env set`.

export type ClerkUser = {
  id: string;
  primary_email_address_id: string | null;
  email_addresses: {
    id: string;
    email_address: string;
    verification: { status: string } | null;
  }[];
  external_accounts: { provider: string; provider_user_id: string }[];
  first_name: string | null;
  last_name: string | null;
  image_url: string | null;
  has_image: boolean;
};

const RATE_LIMIT_ATTEMPTS = 3;
const REQUEST_TIMEOUT_MS = 10_000;

/** Clerk's Retry-After in ms, capped so a sign-in waits seconds, not minutes. */
function retryDelay(retryAfter: string | null, attempt: number) {
  const seconds = Number(retryAfter);
  return Math.min(Number.isFinite(seconds) && retryAfter !== null ? seconds * 1000 : 500 * 2 ** attempt, 5000);
}

async function clerkGet(path: string): Promise<unknown> {
  const key = process.env.CLERK_SECRET_KEY;
  if (!key) throw new Error("CLERK_SECRET_KEY is not set");
  const deadline = Date.now() + REQUEST_TIMEOUT_MS;
  const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(`https://api.clerk.com/v1${path}`, {
      signal,
      headers: { Authorization: `Bearer ${key}` },
    });
    if (response.ok) return await response.json();
    // Clerk rate-limits per instance, so a burst of sign-ins waits its turn instead of failing.
    if (response.status !== 429 || attempt === RATE_LIMIT_ATTEMPTS) {
      throw new Error(`Clerk GET ${path} failed with ${response.status}`);
    }
    const delay = retryDelay(response.headers.get("retry-after"), attempt);
    if (Date.now() + delay >= deadline) throw new Error("Clerk retry would exceed the sign-in deadline");
    await new Promise((done) => setTimeout(done, delay));
  }
}

export async function getClerkUser(id: string): Promise<ClerkUser> {
  return (await clerkGet(`/users/${encodeURIComponent(id)}`)) as ClerkUser;
}

/** Clerk users that have `email` as a verified address. */
export async function clerkUsersWithVerifiedEmail(email: string): Promise<ClerkUser[]> {
  const address = email.trim().toLowerCase();
  const users = (await clerkGet(
    `/users?email_address=${encodeURIComponent(address)}&limit=10`,
  )) as ClerkUser[];
  return users.filter((u) =>
    u.email_addresses.some(
      (e) => e.email_address.toLowerCase() === address && e.verification?.status === "verified",
    ),
  );
}

/** POST /users/<id>/ban or /unban. Banning also revokes the user's sessions. */
export async function setClerkBan(clerkUserId: string, banned: boolean): Promise<void> {
  const key = process.env.CLERK_SECRET_KEY;
  if (!key) throw new Error("CLERK_SECRET_KEY is not set");
  const path = `/users/${encodeURIComponent(clerkUserId)}/${banned ? "ban" : "unban"}`;
  const response = await fetch(`https://api.clerk.com/v1${path}`, {
    method: "POST",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: { Authorization: `Bearer ${key}` },
  });
  // A Clerk user already deleted has nothing left to ban.
  if (!response.ok && response.status !== 404) throw new Error(`Clerk POST ${path} failed with ${response.status}`);
}

/** DELETE /users/<id>. A Clerk user that is already gone counts as deleted. */
export async function deleteClerkUser(clerkUserId: string): Promise<void> {
  const key = process.env.CLERK_SECRET_KEY;
  if (!key) throw new Error("CLERK_SECRET_KEY is not set");
  const response = await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(clerkUserId)}`, {
    method: "DELETE",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: { Authorization: `Bearer ${key}` },
  });
  if (!response.ok && response.status !== 404) throw new Error(`Clerk DELETE user failed with ${response.status}`);
}

/** POST /sign_in_tokens: a one-time ticket the app redeems with Clerk's "ticket" strategy. */
export async function createSignInToken(clerkUserId: string): Promise<string> {
  const key = process.env.CLERK_SECRET_KEY;
  if (!key) throw new Error("CLERK_SECRET_KEY is not set");
  const response = await fetch("https://api.clerk.com/v1/sign_in_tokens", {
    method: "POST",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ user_id: clerkUserId, expires_in_seconds: 600 }),
  });
  if (!response.ok) throw new Error(`Clerk POST /sign_in_tokens failed with ${response.status}`);
  return ((await response.json()) as { token: string }).token;
}
