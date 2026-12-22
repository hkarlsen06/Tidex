---
name: tidex-ios
description: "Tidex iOS app rules and code map. Use before changing Swift or SwiftUI code in ios/: persisted models, state, colors, accessibility, user-visible strings, backend calls, or project.pbxproj."
---

# Tidex iOS

[code-map.md](code-map.md) maps screens and features to files, with the rules that go with them. Read it before you search for where something lives. `ios/docs/LIQUID_GLASS_FINDINGS.md` has what was learned about Liquid Glass. Paths below are under `ios/TidexApp/` unless they start with `ios/`.

Every target deploys to iOS 26.0, because many active users are still on iOS 26. An API newer than iOS 26.0 needs an `#available` check and an iOS 26 fallback. The compiler names each one while the deployment target is right, and pre-commit rejects a `project.pbxproj` that raises `IPHONEOS_DEPLOYMENT_TARGET` above 26.0.

## Local storage

`Storage/LocalStoreSchema.swift` defines the versioned schemas and `LocalStoreMigrationPlan`. `LocalStore` opens the store with the last schema in the plan. Before changing a persisted model, keep its released definition as a frozen copy under the current schema, as `SchemaV1.LocalJob` is, add the next version, and append a stage from the current version to the plan. Keep the released entity names and stored properties unchanged. Every persisted schema change needs a version and stage, including additive fields, renames, type or optionality changes, constraints and relationships. Use a lightweight stage when SwiftData can preserve the data itself, and a custom stage when values need conversion or backfilling. `LocalStoreUpgradeTests` opens every schema archived in `ios/TidexAppTests/LocalStoreSchemas/` and fails when a value has nowhere to go. When it records the new schema, commit the file. Test an on-disk upgrade with dirty rows, pending deletes and queued messages. A failed store must stay on disk, with editing and sync blocked until it opens again.

## State

Model a lifecycle as one enum whose cases carry their data, so contradictory flag combinations cannot exist. When a new `Bool` or optional would have to change together with an existing one, write the enum instead. Copy these:

- `SyncOutcome` in `Storage/Sync/SyncResultModels.swift` says how an operation ended. Callers switch on it instead of comparing error strings.
- `Presentation` in `Features/Celebration/ShiftCompletionCelebrationManager.swift` holds a sheet's idle, showing and dismissing states. Dismissing exists because a sheet binding turns false before its `onDismiss` runs.
- `LoadState` in `Features/Schedule/Components/SendShiftToChatSheet.swift` separates a failed load from an empty one.
- `SyncStateStore` with `SyncStartDecision` is an actor with a generation counter, for work an account switch must cancel.

A singleton that holds per-user state gets a `resetForUserChange()` that `clearAllCachedData` in `App/AppCoordinator.swift` calls.

## Project file

App and extension folders are synchronized groups. `ios/Shared` is synchronized into the app, share extension and Siri target. The widget and notification service include selected Shared files through per-target `membershipExceptions` lists in `project.pbxproj`, so add a new dependency there explicitly. The test targets are not synchronized; the `tidex-tests` skill says what a new test file needs.

## Backend access

Use the existing `ConvexAPI` client for queries, mutations and actions, and `ConvexRealtime` for subscriptions. Clerk provides the session token. Keep authorization and privileged operations in `backend/convex/`. Inspect the affected service and handler before choosing a route. Administrative deployment keys stay out of the app. Supabase remains only for the legacy GoTrue session refresh, so new features use Convex.

Debug and Release builds share one app identity, the production Clerk instance and the production Convex backend (`ios/production-backend.xcconfig`), so a Debug build run from Xcode changes your real account and data. The production Clerk instance has no maximum session lifetime and a one-year inactivity timeout since 2026-11-14, so the Xcode build configuration does not affect session lifetime.

## Localization

Localize every user-visible string with generated `LocalizedStringResource` symbols, not raw string keys. Use the repository catalog helper and include English, Norwegian and translator context. Read [ios/docs/AGENT_LOCALIZATION.md](../../../ios/docs/AGENT_LOCALIZATION.md) before editing strings or catalogs. Preserve the system locale and use FormatStyle for numbers, dates and currency.

## Layout

A screen's horizontal page margin comes from `.tidexContainerMargins()`, never a hardcoded `.padding(.horizontal, Spacing.md)`. From iOS 27.1 it is the system container margin, `.contentMargins(for: .container, edges: .horizontal)`, and on iOS 26 it is a 16pt padding. The system margin lines up with the navigation title and changes with the window. It is 16pt on an iPhone 17 Pro and 20pt on the iPhone Duo, folded or open. Inside a sheet it is measured from the sheet's own edge, 16pt on the Duo. The modifier only adds what a view's distance from that edge lacks, so it never stacks with an outer padding, and inside an inset card it adds nothing. The iOS 26 padding always adds its 16pt, so check there that it doesn't stack with an outer padding. Replace the old padding rather than adding the modifier beside it. Where the system margin is 0, such as beside the folded Duo's status column, a view reaches the safe-area edge and its `.background(Color)` stretches into the safe area, so pass `ignoresSafeAreaEdges: []`. Plain and inset-grouped `List` rows already use the system margin, so set only vertical `listRowInsets`. Check a layout change on the Duo, folded and unfolded, with `scripts/verify-duo-screens.py` (`--help` lists poses, themes and screens). The simulator is `scripts/lock acquire "Shared iPhone Duo"`.

## Colors

Use the semantic Tidex colors (`Color.tidexSurfacePrimary`, `Color.tidexTextSecondary` and the rest of the `Tidex*` color sets in the asset catalog, plus `Shared/Extensions/Color+Tidex.swift`). Never hardcode a color. Use `tidexBlueText` for blue text, links and small blue icons. `tidexBlue` is a fill, and as text it fails 4.5:1 contrast in dark mode.

iOS's grouped grey (about `#1C1C1E` in dark mode) looks brown next to the navy palette, so never let it show:

- Don't use `Color(.systemGroupedBackground)`, `Color(.secondarySystemGroupedBackground)`, `Color(.tertiarySystemGroupedBackground)`, `Color(.systemBackground)`, `Color(.secondarySystemBackground)` or `Color(.systemGray*)` for backgrounds or fills.
- A `List` or `Form` draws its rows in that grey even with the scroll background hidden. Put `.listRowBackground(Color.tidexSurfacePrimary)` on a `Group` around its sections and `.tidexListBackground()` on the list, as `Features/Settings/SettingsView.swift` does. A section that should show the page background, such as a header or footer, can use `.listRowBackground(Color.clear)`.

App extensions can't read the app's color assets. Code in `ios/Shared` that runs in the share extension uses `SharedPalette`, and the widget uses `WidgetPalette`.

## Accessibility

Tidex claims the Dark Interface and Reduced Motion accessibility labels in App Store Connect, and Hjalmar reviews those claims. Keep new work inside them:

- Gate movement animations on `accessibilityReduceMotion` through `MotionTokens`.
- Check a changed animation with `scripts/motion-check report`, as the Motion section of `ios/docs/AGENT_VERIFICATION.md` describes.
- `SemanticColorContrastTests` checks that text colors pass 4.5:1. Add a new text color pair there.
- Calendar month grids cap their text at `.xxxLarge`, as the system Calendar does. At accessibility text sizes the Shifts tab defaults to list view.
- A trailing `.accessibilityHidden(true)` does not hide a view that makes itself an element with `.accessibilityElement(children: .ignore)`. Use `.calendarDayAccessibility(isHidden:)` from `Shared/Components/Calendar/CalendarGridHelper.swift`, or skip the element setup when the view is hidden.
