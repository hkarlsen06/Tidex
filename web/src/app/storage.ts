// Device state kept across reloads, mirroring the iOS UserDefaults keys in ios-auth-onboarding.md section 5.

const local = {
  get: (key: string) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key: string, value: string | null) => {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {}
  },
};
const session = {
  get: (key: string) => {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key: string, value: string | null) => {
    try {
      if (value === null) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, value);
    } catch {}
  },
};

const DESTINATION = "tidex.destination";
const DESTINATION_OWNER = "tidex.destination.owner";
/**
 * Remembers where a signed-out visitor was going, so sign-in, terms and onboarding end there (ROUTE-10).
 * A place saved as someone's session ended has that `owner`, and only that user is taken back to it.
 */
export const destination = {
  save(href: string, owner: string | null = null) {
    if (href === "/" || href.startsWith("/?")) return;
    session.set(DESTINATION, href);
    session.set(DESTINATION_OWNER, owner);
  },
  take(viewerId: string): string | null {
    const href = session.get(DESTINATION);
    const owner = session.get(DESTINATION_OWNER);
    session.set(DESTINATION, null);
    session.set(DESTINATION_OWNER, null);
    return owner === null || owner === viewerId ? href : null;
  },
};

const SHARED_IMAGE = "tidex.sharedImage";
/** The id of the image another app shared in this tab (features/share/sharedImage.ts). */
export const sharedImageTab = {
  get: () => session.get(SHARED_IMAGE),
  set: (id: string | null) => session.set(SHARED_IMAGE, id),
};

const SIGNUP_TERMS = "tidex.recordTermsAfterSignup";
/** Set by Sign up before Clerk finishes, so the new account records the terms it agreed to (AUTH-15). */
export const signupTerms = {
  mark: () => session.set(SIGNUP_TERMS, "1"),
  isMarked: () => session.get(SIGNUP_TERMS) === "1",
  clear: () => session.set(SIGNUP_TERMS, null),
};

const INVITE = "friends.pendingInvite";
export type PendingInvite = { inviterId: string; openedBy: string | null };
/** A friend invite link opened on this device. Survives sign-in and onboarding (PendingInviteStore). */
export const pendingInvite = {
  save(invite: PendingInvite) {
    local.set(INVITE, JSON.stringify(invite));
  },
  /** The invite for this user; drops one another signed-in account opened. */
  for(userId: string): PendingInvite | null {
    const raw = local.get(INVITE);
    if (!raw) return null;
    try {
      const invite = JSON.parse(raw) as PendingInvite;
      if (invite.openedBy === null || invite.openedBy === userId) return invite;
    } catch {}
    local.set(INVITE, null);
    return null;
  },
  hasPending: () => local.get(INVITE) !== null,
  clear: () => local.set(INVITE, null),
};

export const THEME_KEY = "tidex.theme";
export const themeCache = {
  get: () => local.get(THEME_KEY),
  set: (value: string | null) => local.set(THEME_KEY, value),
};

const SIGNED_IN_USER = "tidex.signedInUser";
/** The Clerk user whose state this browser holds. clearSignedOutState removes it with that state. */
export const signedInUser = {
  get: () => local.get(SIGNED_IN_USER),
  set: (userId: string) => local.set(SIGNED_IN_USER, userId),
};

export const sentLocale = {
  get: (userId: string) => local.get(`tidex.sentLocale.${userId}`),
  set: (userId: string, value: string) => local.set(`tidex.sentLocale.${userId}`, value),
};

/** What sign-out clears (AppCoordinator.clearAllCachedData keeps only the pre-auth flags). */
export function clearSignedOutState() {
  const keep = new Set(["hasCompletedPreAuthOnboarding", "preAuthPreferredCurrency"]);
  try {
    for (const key of Object.keys(localStorage)) {
      if (!keep.has(key) && !/^_*clerk/i.test(key)) localStorage.removeItem(key);
    }
    // The place a session ended at is saved by the redirect that can run before or after this, and so
    // is a share this tab took at startup. settleSharedImages decides who gets the share.
    const keepInTab = new Set([DESTINATION, DESTINATION_OWNER, SHARED_IMAGE]);
    for (const key of Object.keys(sessionStorage)) {
      if (!keepInTab.has(key)) sessionStorage.removeItem(key);
    }
  } catch {}
}
