---
name: tidex-release
description: Tidex App Store and TestFlight release work. Use when the user asks for an App Store submission, a TestFlight build, a version tag, or App Store Connect (asc) access.
---

# Tidex release

1. Show the user the open items in `RELEASE_CHECKS.md` (device checks to try before the next release) and ask whether they have checked them.
2. Read [docs/agent-guides/app-store-connect.md](../../../docs/agent-guides/app-store-connect.md) before using the `asc` CLI or its credentials. Release notes go through the `ios-whats-new` skill.
3. After the release ships, delete the items in `RELEASE_CHECKS.md` and keep the empty file.
