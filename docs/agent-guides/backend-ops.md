# Production server and Convex operations

Read this guide before accessing `down-south`, deploying Convex or touching dev Convex.

Agents may access production directly with `ssh down-south` (`one-s` in `~/.ssh/config` points to the same host). Always use that alias.
`~/.ssh/config` sets the user to `administrator` and sets
`HostKeyAlias 45.88.202.72`, which is the name the host key is stored under in
`known_hosts`. Connecting to the raw Tailscale IP (`100.121.85.42`) skips both
settings and fails with "Permission denied" or "Host key verification failed".
Use passwordless `sudo` for stack operations.

Both production APIs use one Cloudflare tunnel with independent IPv4 and IPv6
connections. Restart `down-south-tunnel@4` and `down-south-tunnel@6` one at a
time. Check `/ready` on loopback ports 20244 and 20246 before proceeding.
Public Caddy accepts tunnel traffic over HTTPS on loopback. Only
`caddy-private` waits for Tailscale.
The two host DNS caches resolve public names independently of MagicDNS.
Keep Tailscale DNS management off. See `/srv/backup/network-restore.md` for recovery.

After changing Caddy, the tunnels or Compose, run
`ssh down-south sudo python3 /srv/tidex/healthcheck.py`. It checks Convex, Clerk and the
saved calendar addresses, and prints nothing when all is well. The source is
`backend/ops/healthcheck.py`.

Tidex retired its Supabase stack on 2026-12-24. Two things in Caddy still serve people who used
it. Calendar addresses saved on `api.tidex.no` and `identity.tidex.no` go to Convex, and
`POST /auth/v1/token` answers `refresh_token_not_found`, so an iPhone app that still holds an old
session drops it and shows the sign-in screen. Without that answer it retries every 15 seconds.

For the 45-second checks and alert queue, see [network checks](../../backend/ops/CHECKS.md).
The host watchdog runs every five minutes and queues failures for email. Its source is
`backend/ops/one-s-watchdog.sh`, deployed as `/srv/backup/watchdog.sh`.
It checks both production Convex backends, backup freshness and host capacity.
Its units are `backend-watchdog.service` and `backend-watchdog.timer`. Keep Paeonia's
checks intact.

The Paeonia capacity alert counts memory outside disk file cache, including
shared memory. It also alerts on out-of-memory events and when Linux reports
that tasks stalled on memory for at least 1% of the time between checks.
The journal records memory-limit hits alongside those pressure counters.

down-south has 4 vCPU and 8 GB RAM. Tidex and Paeonia share the host with agent
sessions.

Tidex's production Convex deployment runs in `/srv/tidex/convex`
on down-south, with the Compose project name `tidex-convex`. Keep that name, because
Paeonia's stack is also in a folder called `convex`. The API is
`convex.tidex.no` on port 3220, HTTP actions are on `actions.tidex.no` on 3221,
and the dashboard is on the tailnet-only `convex-dashboard.tidex.no` on 6792.
`/srv/backup/tidex-convex-backup.sh` backs it up to `/srv/tidex/convex-backups`
and R2, and the watchdog checks it. Deploy from `backend/` on `main`
with `bun run deploy`, which reads the URL and admin key from the
gitignored `backend/.env.production`.

For hosted Convex runtime upgrades, allocator changes, or rollback, use `/srv/convex-runtime/source`
on `down-south`, which is shared with Paeonia. Its `README.md` has the steps, and edits go to the
server copy. [`backend/ops/convex-runtime/`](../../backend/ops/convex-runtime/README.md) mirrors
it, so copy the server directory back into the repo after a change. Production uses the pinned
November 30, 2026 release with packaged jemalloc. Keep its build source and image manifest in
recovery config archives.

The dev deployment runs in Docker on `depressed-louis`, from
`~/code/Tidex/backend/dev/compose.yml`, to keep its CPU and memory off the Mac.
The Mac's `no.hkarlsen06.tidex-dev-tunnel` launch agent forwards
`127.0.0.1:3210`, 3211 and the dashboard on 6791 to it, so the Mac,
simulators and `backend/.env.local` use the same addresses as before. Manage it
with `ssh depressed-louis 'cd ~/code/Tidex/backend && docker compose -f
dev/compose.yml --env-file dev/.env <cmd>'`; a `docker compose up` on the Mac
would take the tunnel's ports. That clone doesn't track the Mac's `main`, so
after changing `dev/compose.yml`, copy it over with `scp backend/dev/compose.yml
depressed-louis:code/Tidex/backend/dev/` and run `up -d` there.
The gitignored `backend/.env.local` points at it, so `bunx convex dev` never
touches production. It trusts the development Clerk instance. The development
Clerk secret key is in `Secrets/Tidex/clerk-dev.env` next to `asc.env`.
Convex publishes its images under `ghcr.io/convex/`. The old
`ghcr.io/get-convex/` path refuses pulls.

The HTTP routes are in `backend/convex/http.ts`: `/health`, message images
(`/attachments`), profile pictures (`/profile-picture`), the calendar feed
(`/calendar-feed/<token>.ics`), Clerk's webhook (`/clerk-webhook`) and the MCP
server for AI agents (`/mcp`, see [docs/mcp-server.md](../mcp-server.md)). The
webhook drops the browser push subscriptions of a Clerk session that ended. Each
Clerk instance needs an endpoint on its deployment's HTTP actions host
(`https://actions.tidex.no/clerk-webhook` in production) for `session.ended`,
`session.removed` and `session.revoked`, and its signing secret (`whsec_...`) in
the deployment's `CLERK_WEBHOOK_SECRET`. Without the secret the route answers
503. The push and Live Activity
senders in `push.ts` and `liveActivities.ts` must stay in Convex's default
runtime, because APNs needs HTTP/2 and fetch in the Node runtime (`"use node"`)
can't speak it. Each deployment's environment holds `CLERK_JWT_ISSUER_DOMAIN`,
`CLERK_SECRET_KEY` and the `APNS_*` keys. Web Push to browsers
(`webPush.ts`, `webReminders.ts`) also needs `VAPID_PUBLIC_KEY`,
`VAPID_PRIVATE_KEY` (both base64url) and `VAPID_SUBJECT` (`https://tidex.no`);
without all three it sends nothing. The development keys are in
`Secrets/Tidex/vapid-dev.env`. Set them with
`bunx convex env set` and pipe secrets in on stdin, so they never reach the
shell history or the chat. `APNS_RECIPIENTS` decides who a deployment may push
to, browsers included: `all`, or user IDs separated by commas. Unset sends nothing. Production uses
`all`. Development must
stay unset or restricted to a test account because it holds copies of real
device tokens. `AGREEMENT_UPKEEP_USERS` decides whose pay entries the nightly agreement upkeep may change, in the same form, and unset changes nothing ([payroll-history.md](../payroll-history.md#the-agreement-upkeep)). APNs provider tokens persist in the internal-only
`apns_provider_tokens` table; action-local memory does not preserve them between
invocations.

Uptime Kuma on `depressed-louis` checks the website, the Convex API, `actions.tidex.no/health` and
Clerk. The monitoring service runs from `/srv/uptime` there, and [CHECKS.md](../../backend/ops/CHECKS.md)
covers its scripts. Its relay reads Hjalmar's iPhone registrations through the internal
`monitoring:uptimeDevices` query, over SSH to down-south's tailnet address on port 2222 as
`uptime-token`. That key can run only `/usr/local/libexec/uptime-export-tidex-devices`.
