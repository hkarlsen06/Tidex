---
name: tidex-release
description: Tidex App Store and TestFlight release work. Use when the user asks for an App Store submission, a TestFlight build, a version tag, or App Store Connect (asc) access.
---

# Tidex release

1. Show the user the open items in `RELEASE_CHECKS.md` (device checks to try before the next release) and ask whether they have checked them.
   For an App Store submission, also run the full iOS suite with UI tests once, on a quiet Mac: `XCODE_TEST_AGENT_INCLUDE_UI_TESTS=1 ./scripts/xcode-test-agent.sh`.
2. Read [ios/app-store/README.md](../../../ios/app-store/README.md) before using the `asc` CLI, its credentials or uploading App Store assets. For the Duo device screenshot steps, see [docs/app-store-duo-screenshots.md](../../../docs/app-store-duo-screenshots.md). Release notes go through the `ios-whats-new` skill.
3. After the release ships, delete the items in `RELEASE_CHECKS.md` and keep the empty file.
