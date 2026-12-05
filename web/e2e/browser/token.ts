/**
 * The cookie that holds an e2e sign-in token. A cookie, because the app leaves cookies alone when
 * it clears its storage, and the test sets it from outside the page before the page loads.
 * vite.config.ts fails any build without E2E_AUTH=1 whose output contains this name.
 */
export const E2E_TOKEN_COOKIE = "tidex_e2e_token";
