---
name: tidex-tests
description: When a Tidex change gets a test, which kind, and what to do when one fails. Use before adding, changing, skipping or deleting a test, and when a test fails.
---

# Tidex tests

Most of the test weight sits on end-to-end and integration tests that walk real user journeys and the backend contract. Unit tests are a thin layer for pure logic. Tests an agent writes for its own change mostly restate its own reading of the task, so they cost time and catch little.

## When to add a test

Add or extend a test when the user asks for one, or when a change touches one of the unit-test areas below and no existing test would go red if the change were reverted. A bug fix in those areas gets a test that reproduces the bug. Every other change ships with the tests that already exist, and the handoff says so in one line.

## Which kind

Pick the first kind that can see the behavior:

1. An end-to-end UI test in `ios/TidexAppUITests/` that walks a journey through the real app, such as `ShiftJourneyUITests`, within the budget below.
2. An integration test in `ios/TidexAppTests/` that drives real collaborators together: the in-memory `LocalStore`, repositories, the sync merge, view models with only the network edge faked. `SyncOfflineBehaviorTests` and `FriendsMessageOutboxTests` are examples.
3. A backend test in `backend/scripts/*.test.ts` for Convex handlers and payload contracts.
4. A unit test, for pure logic where a bug costs money, data or privacy and is hard to see on screen:
   - parsers and decoders for server, calendar (ICS) and file formats
   - date, time zone, pay period, cross-midnight and DST math
   - pay, overtime, tax, supplement and currency rules
   - security and authorization checks: who sees whose shifts, earnings and messages, user isolation, admin gating, auth routing
   - sync, merge, conflict, outbox and dedup logic

**UI test budget: 10 to 15 long journeys for the whole iOS app.** Each one launches the app once and walks through several screens, because launches and waits are what make UI tests slow. They cover what must never break: signing in, adding and editing a shift, pay, sending a message, buying, and the like. Extend a journey that already passes through the screen before you add one. A bug on any other screen is fixed and checked in the running app, without a new test.

**Keep unit tests lean.** Before writing one, name the real mistake it would catch and check that no existing test catches it. Add a case to an existing test when one fits. Pick the few inputs where the logic can go wrong, such as a boundary, a clock change or a conflict, and work out the expected result by hand instead of copying the code's output. Then break the code on purpose and see the test fail. A test that stays green is worthless, so delete it.

A test earns its place by checking an outcome a user would notice. Assertions on constants, enum raw values, mapping tables copied from the code, localized copy, mock call counts, layout, focus, gesture thresholds or animation restate the implementation, so leave those out.

## iOS test targets

- `TidexAppUITests` holds the end-to-end journeys. Launch with `-ui-testing` and `TIDEX_UI_TEST_SCENARIO=app-store-screenshots` to get the real `MainTabView` on an in-memory store that `AppStoreScreenshotFixture` seeds, with Convex pointed at an unreachable address. `design-review` opens single screens (`TIDEX_DESIGN_SCREEN`), and `friends-chat` opens a thread with the real repository and a fake service. The fixture seeds shifts in the current month, so derive dates from today. A month name written into a test breaks the next month.
- `TidexAppTests` holds the integration tests and the unit layer. `TestSupport/TestFixtures.swift` builds wage snapshots, shifts, jobs and computed shifts.
- Unlike the app folders, the test targets are not synchronized groups. A new test file needs a `PBXBuildFile`, a `PBXFileReference`, a group child and a Sources entry in `ios/Tidex.xcodeproj/project.pbxproj`; copy an existing test file's entries. Without them the file never compiles or runs, and nothing warns you. This prints any test file missing from its target:

```bash
for f in ios/TidexAppTests/*.swift ios/TidexAppTests/*/*.swift ios/TidexAppUITests/*.swift; do grep -q "/\* ${f##*/} in Sources \*/" ios/Tidex.xcodeproj/project.pbxproj || echo "$f"; done
```

## Failing tests

A red test means the code or the test has a bug. Fix the code, or stop and report the failure with its output. Never delete, skip or loosen a failing test to get a green run, and never add `XCTSkip` or `XCTExpectFailure` for that purpose. Delete a test only when the user asks, or when the behavior it checks was removed on purpose.

## Handoff

Name any test you added and the rule above that called for it, and confirm a new test file's `project.pbxproj` entries.
