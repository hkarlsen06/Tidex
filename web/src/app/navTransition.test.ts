import { expect, test } from "bun:test";
import { navDirection } from "./navTransition";

test("opening a screen from a tab pushes it, and leaving it for its tab pops it", () => {
  expect(navDirection("/", "/add", 1)).toBe("push");
  expect(navDirection("/friends", "/friends/chat/t1", 1)).toBe("push");
  expect(navDirection("/settings", "/settings/jobs", 1)).toBe("push");
  expect(navDirection("/settings/jobs", "/settings/jobs/j1", 1)).toBe("push");
  expect(navDirection("/friends/chat/t1", "/friends/u1", 1)).toBe("push");

  expect(navDirection("/friends/chat/t1", "/friends", 1)).toBe("pop");
  expect(navDirection("/settings/jobs/j1", "/settings/jobs/", 1)).toBe("pop");
  expect(navDirection("/add", "/schedule", 1)).toBe("pop");
});

test("Back pops a pushed screen", () => {
  expect(navDirection("/friends/u1", "/friends", -1)).toBe("pop");
  expect(navDirection("/add", "/", -1)).toBe("pop");
  expect(navDirection("/friends/u1", "/friends/chat/t1", -1)).toBe("pop");
});

test("moves between tab roots, replaces and same-screen changes don't slide", () => {
  expect(navDirection("/", "/schedule", 1)).toBeNull();
  expect(navDirection("/schedule", "/friends/chat/t1", -1)).toBeNull();
  expect(navDirection("/settings/admin", "/settings/admin/users", 0)).toBeNull();
  expect(navDirection("/friends/u1", "/friends/u1/", 1)).toBeNull();
  expect(navDirection("/settings/admin/users", "/settings/admin/stats", 1)).toBeNull();
});
