## Convex runtime follow-up

The hosted backend and dashboard use `precompiled-2026-11-30-e48d3c8` with packaged jemalloc
(Tidex since December 2, 2026; `backend/ops/convex-runtime/release.json` pins it). Upstream marks it
stable. See [the runtime procedure](backend/ops/convex-runtime/README.md), which mirrors `/srv/convex-runtime/source` on `down-south`.

- [ ] Observe Tidex on `one-s` for at least 48 hours of normal traffic and backup
  cycles. Record working memory excluding inactive file cache, process RSS,
  container and host swap, memory-limit/OOM events, CPU and request errors.
  Check whether memory settles after bursts. The immediate post-restart snapshot
  does not establish long-term retention or production capacity.
- [ ] Verify ordinary APNs notifications and Live Activity start, update and end
  delivery on the developer's own device after the runtime upgrade. Cover
  foreground, background and terminated-app behavior. Backend subscription tests
  did not verify phone delivery; do not use customer accounts for test messages.
- [x] Coalesce duplicate push and Live Activity registrations on reconnect.
  In local Convex, one of 64 simultaneous calls exhausted retries before the fix.
  All 64 then succeeded and both rotated tokens persisted on one row. Deploy
  the `push_devices.by_user_device` index with the handlers. No data rewrite.
- [ ] Trace the `usage_tracking` message `Failed to find component path despite
  thresholds being exceeded` to the operation that emits it and check for an
  upstream fix. It appeared around successful exports and exists in the old
  source too. Its lack of application impact is inferred from source and the
  passing checks, rather than a dedicated telemetry test.
- [ ] Set retention for the shared `/srv/convex-runtime/checkpoints` directory,
  old runtime images and offsite `convex-upgrades/` copies after the observation
  period. These upgrade copies currently have no automatic pruning. Preserve
  verified recovery data, source and manifests for both apps, and obtain approval
  before deleting retained data.

## Security items from the Convex migration review

Each was accepted as lower risk when the migration finished.

- [ ] A Clerk alias user, created when Google or Apple sign-in can't link by email, keeps its own password, email and sessions. Changing the password or the email, or signing out everywhere, doesn't reach it.
- [x] `sessionExchange.exchange` claims each verified GoTrue access token once
  before requesting a Clerk ticket. Deploy `exchanged_gotrue_tokens`, both indexes,
  the exchange and the daily expiry purge together. No backfill is possible for
  earlier exchanges. An unexpired token first used before rollout can still be
  exchanged once after rollout.
  - iOS 3.1.0 through current can resend the same body on HTTP 401. A replay gets
    a message without an error code so `LegacySessionExchange` keeps the stored
    session. `AppCoordinator` retries after 15 seconds on the login screen and
    the next attempt refreshes GoTrue before requesting another ticket.
- [ ] The app holds an impersonation's expiry only in memory. When the app reopens offline, the impersonation outlives its expiry.
- [x] Self-service deletion now snapshots Clerk identities in the transaction
  that starts deletion. Apple and Google sign-ins cannot link to a user with a
  pending job. Deploy `account` and `users` together. This prevents new races
  and cannot recover missing identities from already completed deletions.
- [ ] A phone that stays offline for more than 30 days misses deletions whose tombstones the purge has already removed.
- [x] `diagnostics:recordAuthEvent` counts signed-out events by install and shares
  a rolling 3,000/hour cap across all supplied ids. Changing ids can still bypass
  the 120/hour per-id limit because anonymous clients supply no trusted identity.
  Deploy the new install index and `anonymous_diagnostic_limits` table with the
  handler. The first accepted anonymous event seeds the shards from the previous
  hour automatically. Keep all shards together on restore.
