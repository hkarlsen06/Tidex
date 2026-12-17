---
name: tidex-backend
description: Tidex backend layout and production rules: Convex, Clerk, the retained Supabase bridge and the down-south server. Use before changing backend/ or supabase/, deploying, using ssh down-south, or reading or changing production data.
---

# Tidex backend

The iOS app uses Convex in `backend/` with Clerk authentication. The production cutover and the manual release of 3.1.0 took place on 2026-10-29. Before migration or retirement work, read the [live cutover checkpoint](../../../docs/convex-cutover-checklist.md#current-checkpoint-2026-10-29).

Supabase retains only Postgres, GoTrue and Envoy on `down-south`, for source data and legacy session refresh. Before changing that bridge, read [the aftercare record](../../../docs/convex-aftercare.md). Public API writes and Supabase cron jobs are disabled. Caddy routes saved calendar URLs on `api.tidex.no` and `identity.tidex.no` to Convex. The former `mdr` and `one-s` hosts and the hosted Supabase project are retired. `app.tidex.no` serves the web app in `web/`, not the old compatibility routes.

Read [docs/agent-guides/backend-and-supabase-ops.md](../../../docs/agent-guides/backend-and-supabase-ops.md) before accessing `down-south`, deploying Convex, touching the dev Convex deployment, or making a legacy Supabase or SQL change. Use the `supabase-postgres-best-practices` skill for a substantive Postgres query, schema or RLS change.

- On `down-south`, add `</dev/null` or `-T` when `docker compose exec` should not read your stdin, and don't `pkill -f` a pattern that also matches your own ssh command.
- Admin functions and admin screens need no backwards compatibility, because admins always run the latest build. Endpoints that regular users call do.
- Hjalmar's account, user ID `032d8c2a-9af6-4777-99f0-24e2c4058bf3`, is the one to use for testing and debugging.
- The Apple App Review account has the jobs "Harbor Café" and "City Library" in `$` on a Norwegian device. That is demo data on purpose. Leave the account out of production data audits and cleanups, and change its data only when Hjalmar asks.
