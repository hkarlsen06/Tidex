import { expect, test } from "bun:test";
import { needsEmailCode } from "./secondFactor";

const email = [{ strategy: "totp" }, { strategy: "email_code" }];

test("a pending second factor or client trust check with an email code resumes at the code step", () => {
  expect(needsEmailCode("needs_second_factor", email)).toBe(true);
  expect(needsEmailCode("needs_client_trust", email)).toBe(true);
});

test("anything else stays on the credentials step", () => {
  expect(needsEmailCode("needs_second_factor", [{ strategy: "totp" }])).toBe(false);
  expect(needsEmailCode("needs_second_factor", null)).toBe(false);
  expect(needsEmailCode("needs_identifier", email)).toBe(false);
  expect(needsEmailCode("needs_first_factor", email)).toBe(false);
  expect(needsEmailCode("complete", email)).toBe(false);
  expect(needsEmailCode(null, email)).toBe(false);
});
