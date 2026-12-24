import { looksLikeEmail } from "./clerkErrors";

/** Email and password carried between Log in and Create account (AuthNavigationView prefill). */
let draft = { email: "", password: "" };

export const authDraft = {
  set(email: string, password: string) {
    draft = { email, password };
  },
  /** Sign up keeps the login email only when it looks like an email; otherwise both are cleared. */
  forSignUp() {
    return looksLikeEmail(draft.email) ? draft : { email: "", password: "" };
  },
  forSignIn: () => draft,
  /** Called once a session exists, so a later sign-out never shows the last user's password. */
  clear() {
    draft = { email: "", password: "" };
  },
};

let notice: string | null = null;

/** A message for the next Log in or Create account screen, such as an Apple or Google attempt that did not finish. */
export const authNotice = {
  set(message: string) {
    notice = message;
  },
  take() {
    const message = notice;
    notice = null;
    return message;
  },
};
