---
name: tidex-ios-checks
description: How to build, test and check a Tidex change, and what the handoff reports. Use before an Xcode build or test run, any simulator or phone use, or handing off a change.
---

# Tidex iOS checks

Reading the code is not proof. Never hand the user a check you could run yourself. Run commands from the repository root.

## Who builds

In a thread that runs helpers (subagents or delegates), one agent builds and runs for all of them: the main agent, or one verifier it names. Every Xcode build on this Mac waits in one queue, so a build per helper makes every agent wait. A helper checks its change with `swiftlint --quiet` and the backend tests, commits, and reports what it left unchecked. It runs no Xcode wrapper or simulator unless its brief says so. The main agent brings the helpers' commits together one helper at a time, builds and tests once, drives the simulator, and sends each finding to the helper that owns that code.

## Run it

[ios/docs/AGENT_VERIFICATION.md](../../../ios/docs/AGENT_VERIFICATION.md) says how to read the wrappers' output, filter tests, check a screen without signing in, and check motion.

- Build and test only through `scripts/xcode-build-agent.sh` and `scripts/xcode-test-agent.sh`. Build and run every change before it reaches the user.
- Before a build, run `scripts/app-typecheck`. The test wrapper runs it for you. It checks the app files your worktree changed against the whole app in seconds, outside the queue. It needs one earlier wrapper run in the worktree. A changed signature needs `--all` (about 75 seconds), because the default reports errors only in the files you changed.
- Run a wrapper in the foreground with a 600000 ms timeout. Do not write `sleep` loops to poll one. If it needs longer, start it with your tool's background option, which wakes you when it ends, and do other work or end your turn.
- The wrappers compile through one machine-wide, first-come queue that `ios-agent` owns for every repo. The test wrapper waits in it only while it builds. Its test phase runs under a simulator lock outside the queue. `ios-agent status` lists who builds, who waits and who holds each simulator. If a run prints `queued for build: position 2 of 3; running now: ...` or `[lock] waiting.`, wait, and do not kill the other run. If a tool timeout ends your waiting run, start it again within 15 minutes and it keeps its place. A build or phone test run that holds the queue for more than 30 minutes while others wait is stopped and exits 124.
- If a wrapper hangs, investigate within scope and report a concrete blocker. Never fall back to raw `xcodebuild`.
- If a run fails with `build.db: database is locked`, Hjalmar is probably building in Xcode, which the lock cannot see. Wait a minute and retry.
- Run the smallest set of tests that proves the change, filtered with `-only-testing:<Target>/<Class>`. The test wrapper builds the app itself, so do not run the build wrapper first. The `tidex-tests` skill says when to write a test.
- Run UI tests (`TidexAppUITests`) sparingly: once, when the change is finished, and only the classes that walk through a screen whose behavior you changed. Changes to copy, color or spacing need no UI test run. Unfiltered runs skip them, so name the class. The full UI suite runs once before each App Store release, on a quiet Mac.
- A test that runs for more than five minutes fails. Give a test that needs longer its own `executionTimeAllowance`, as `testAppStoreScreenshots` has.
- `XCODE_AGENT_NICE`, `XCODE_AGENT_JOBS` and `IOS_AGENT_SIMULATORS` are for the user to set.

## Simulators and phones

Read [docs/agent-guides/simulators-and-locks.md](../../../docs/agent-guides/simulators-and-locks.md) before a test run on a phone, taking a simulator, or driving one by hand. Let the wrapper pick the approved spare phone for audited device-safe selections, with a shared simulator as fallback. Take simulators only through `scripts/lock`, close your T3 session with `device_close` before you release one, and never download simulator runtimes. Do not open Simulator.app.

## SwiftLint

Run `swiftlint --quiet` from the repository root, or the baseline is skipped. The baseline matches violations by content, so a file that grows can bring back its old length or complexity warnings. Only new rule hits on lines you changed are yours. Don't copy old file versions to temporary files to compare.

## Handoff

Name the builds and tests you ran and their results. List only the checks you could not run, such as a feature the simulator lacks, and say why. When the change needs a manual device check that the tests can't cover, add it to `RELEASE_CHECKS.md`.
