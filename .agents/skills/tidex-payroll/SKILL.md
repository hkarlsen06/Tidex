---
name: tidex-payroll
description: Payroll recalculation contract for Tidex. Use before changing the payroll engines (Swift or `@payroll`), the tariff catalogue, agreement upkeep, or saved pay entries.
---

# Tidex payroll

Past earnings are recalculated, not frozen. Tidex keeps what the user entered or chose and recalculates everything derived from it with the best logic it has. Read [docs/payroll-history.md](../../../docs/payroll-history.md) first. It lists what stays as saved, what is recalculated, and the six rules for engine fixes, new agreement rules, corrected definitions, agreement periods, user confirmation and older builds.

The Swift engines and the shared TypeScript engine `@payroll` (`backend/convex/lib/shared/payroll`) must give the same figures. `ios/TidexAppTests/PayEngineVectorTests` locks `@payroll` to the Swift code, so change both together and run it. Describe an engine change in `docs/PAYROLL_ENGINE_SPEC.md`.
