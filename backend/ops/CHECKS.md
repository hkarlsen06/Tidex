# Network checks

The backend-network timer on down-south samples every 45 seconds. It checks Clerk discovery and keys from each Convex container, a signed HeadBucket request to Paeonia’s R2 files bucket and the age of each Kuma heartbeat feed and published history snapshot. It checks IPv4 and IPv6 separately and verifies both origin tunnel connections through their local readiness endpoints. Two consecutive failures or responses taking 3 seconds trigger an alert. Two queries or mutations taking at least 10 seconds in the last 100 seconds trigger an alert at the next sample. The journal records timings, HTTP status and curl exit code, without request bodies.

The five-minute host watchdog verifies the six origin certificates with 14 days of renewal margin. It also checks for complete encrypted application and network backup sets in R2 every 30 minutes and flags sets older than 26 hours. This checks expected names and nonzero sizes. An actual restore is a separate test.

Both watchdogs save changes and outgoing mail in the same transaction in `/var/lib/backend-watchdog/queue.sqlite`. The security and backup alerts also use the queue through `/srv/backup/send-alert`. The backend-alerts timer sends pending messages oldest first, with a retry delay from 30 seconds up to 15 minutes. A successful enqueue means the message is durable. An interrupted SMTP confirmation can result in a duplicate.

The fixed exporter includes only the last sample and success times, current problem flags, incident counters, signed-in check results and oldest unsent mail time with the existing private snapshot. Nothing from an app request enters those fields. On depressed-louis the uptime-network timer checks the heartbeat, alert delivery, sign-in discovery and keys, the Tidex web app and config and the Paeonia relay and map. Alerts use the private relay. The server also checks that Kuma heartbeats are fresh, so it can report a home outage.

Each 45-second sample also runs a read-only sign-in check from down-south over the public route. It expects `monitoring:authenticated` to return false anonymously and true with a real Clerk JWT, over HTTP and on a live WebSocket subscription. The server uses one dedicated passwordless [Clerk production test account](https://clerk.com/docs/guides/development/testing/test-against-production) per app at example.com. It verifies that identity and reuses its active session, requesting a new sign-in ticket only when none is active. Tidex uses its native JWT with the Convex audience. Paeonia uses the convex template. The checks do not write application data or exercise a browser login screen.

Restore both root-only `/var/lib/backend-watchdog/*-monitor.json` bindings from the encrypted network snapshot. They contain the test user IDs, random address suffixes and renewal cooldown times. No Clerk keys, tickets, sessions or JWTs are persisted by these probes. The timer never provisions accounts. For a fresh installation only, run `python3 /srv/backup/signed_in_probe.py APP provision` as root with APP set to tidex or paeonia. It refuses to adopt existing users. Use `check` in place of `provision` for a single probe without alerts.

The public [status pages](uptime/status/README.md) get only the timestamp and outcome of each signed-in check. The home monitor copies a rolling 15 minutes of these samples from the private heartbeat. Only those results go into `data/public-auth/auth-history.sqlite`, which keeps 90 days. Missing samples stay unknown.

## Automatic investigations

On depressed-louis the user timer `uptime-investigate.timer` reads the home watchdog and Kuma every 20 seconds. One GPT-6.3 Astra thread leads the response for both apps. Only the lead repairs production and publishes updates. It can delegate independent read-only checks. It inherits the local T3 scratch project's full access and SSH access to down-south. Confirm both after a host migration.

New failures join that thread until the checks clear and T3 finishes the work. T3 queues messages to a busy lead for its next turn. When T3 is waiting for an answer, the watchdog holds messages locally. Run `python3 -B /srv/uptime/scripts/investigate.py --brief` to see current checks, queued alerts and recent deliveries. If T3 cannot confirm the lead's status, the watchdog retries without opening a competing investigation. Public status content and log text never enter the launch command.

Run `python3 /srv/uptime/scripts/investigate.py --check` as the T3 service owner to check the sources without opening a thread. The queue and the last 100 receipts are in `~/.local/state/uptime-investigations/events.json`. Pause new investigations with `systemctl --user stop uptime-investigate.timer`. This leaves monitoring and notifications running.

For problems that affect customers the agent posts progress and recovery to each affected status page and its RSS feed. It uses `operator/announce.py` on depressed-louis and the incident desk's validation. The owner can add updates in the desk. Internal alerts stay private.

To run a live drill, start `python3 -B /srv/uptime/scripts/outage_drill.py` as the T3 service owner. **This publishes test messages on both public pages and feeds.** The private HTTP service returns 503 until the agent clears its fault. The normal timers confirm the outage and start a separate investigation. Only the drill skips push notifications. The service exits after 15 minutes or three minutes after repair. Test posts stay visible for review.

## Installing the home monitor

The existing relay runs from `/srv/uptime/relay.py`. Apply `uptime/relay.patch` once to the original installation. Run `uptime/verify_relay.py` inside the candidate image with networking disabled before replacing the relay container. If the Tidex device query fails, the exporter keeps sending the independent checks. The relay retains the previous devices and their original verification time.

Install `home_watch.py`, `sync_history.py`, `investigate.py` and `outage_drill.py` in `/srv/uptime/scripts`. Install `status/operator/announce.py` beside `/srv/uptime/operator/publish.py`. The network timer runs as a system unit. Install the investigation timer under the T3 service owner's user manager. Keep the public data directory separate from the relay's private state.
