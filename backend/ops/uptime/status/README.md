# Tidex and Paeonia status pages

Open the [incident desk](https://depressed-louis.tail79489d.ts.net:8445/) from a device signed in to the owner's Tailscale account. Select a product and publish a new report or an update. **Resolved** closes the report. The status page and its RSS feed show the submitted text to everyone, normally within a minute.

These files extend the existing Kuma stack in `/srv/uptime` on depressed-louis. Keep the live service catalog, brand files and other products intact. Run `python3 -B tests/test_status.py` before installing. Copy changed source files to their matching paths. As the service owner run `umask 022` and `python3 -B scripts/build_status.py` after editing `web/`. The public proxy already mounts `assets/` read-only. Rebuild and validate its configuration with `scripts/render.py` only for route changes.

The system units in `systemd/` run as `administrator`. The editor reads the owner login from the root-only file `/etc/uptime-publisher/owner` and the `STATUS_HOST` setting from `/etc/uptime-publisher/host`. Tailscale Serve forwards HTTPS on port 8445 to `unix:/run/uptime-publisher/http.sock`. Preserve `data/notices/updates.sqlite` across upgrades. Restart `uptime-publisher.service` after changes to the Python handler.

`uptime-history.timer` exports read-only Kuma counts every 30 seconds. Availability is the fraction of successful observations. The separate signed-in check reads only per-app timestamps and pass or fail from `data/public-auth/auth-history.sqlite`. Missing periods stay gray. A monitor outage leaves the original observation times intact and the incident desk can keep publishing. An outage of the home machine or its internet connection takes down both pages.
