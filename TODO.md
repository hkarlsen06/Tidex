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
- [ ] Reproduce simultaneous `devices:registerPush` and
  `devices:registerLiveActivityDevice` calls on an isolated copy, then reduce
  contention in `backend/convex/devices.ts`. A post-upgrade burst exhausted retries
  for seven calls before both tokens persisted. Verify that reconnect bursts
  complete both registrations without retry exhaustion and preserve older iOS
  clients' contracts.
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
- [ ] `sessionExchange.exchange` doesn't record the GoTrue tokens it has exchanged, so a stolen access token can mint Clerk sessions until it expires.
- [ ] The app holds an impersonation's expiry only in memory. When the app reopens offline, the impersonation outlives its expiry.
- [ ] A new Google or Apple Clerk user can link to an account while that account is being deleted, and survive the deletion.
- [ ] A phone that stays offline for more than 30 days misses deletions whose tombstones the purge has already removed.
- [ ] `diagnostics:record` rate-limits anonymous events by reading every anonymous event from the past hour, so concurrent anonymous writes conflict ("Caught occ error" for `auth_diagnostic_events`). A per-install index for the limit would keep installs apart.
