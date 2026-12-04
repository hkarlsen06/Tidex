/**
 * Whether a sign-in attempt waits for the emailed code, as AuthService.signInWithPassword
 * reads it on iOS. Clerk leaves an Apple or Google attempt in this state when the account
 * needs another factor, and the sign-in screen finishes it.
 */
export const needsEmailCode = (status: string | null, factors: { strategy: string }[] | null) =>
  (status === "needs_second_factor" || status === "needs_client_trust") && !!factors?.some((f) => f.strategy === "email_code");
