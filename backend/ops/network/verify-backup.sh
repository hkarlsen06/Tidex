#!/bin/bash
# Read the newest encrypted off-site snapshot, hash its contents in memory and
# check the installed files are covered. No file is extracted to a live path.
set -euo pipefail
umask 077
[[ $(stat -c '%u:%a' /srv/backups/network) == 0:700 ]]
[[ $(stat -c '%u:%a' /srv/backups/network/latest.tar.gz.bin) == 0:600 ]]
set -a
source /srv/backup/one-s-backup-crypt.env
set +a
export RCLONE_S3_NO_CHECK_BUCKET=true
latest=$(rclone lsf r2crypt:network/ --max-depth 1 | grep -E '^config-[0-9]{8}-[0-9]{6}\.tar\.gz$' | LC_ALL=C sort | tail -n1)
tmp=$(mktemp /run/netproof.XXXXXX)
trap 'rm -f -- "$tmp"' EXIT
rclone cat "r2crypt:network/$latest" > "$tmp"
python3 - "$tmp" "$latest" <<'PY'
import hashlib, pathlib, sys, tarfile
from pathlib import Path
expected = set("""
etc/hosts etc/nsswitch.conf etc/resolv.conf etc/netplan/00-installer-config.yaml
etc/host-dns.conf etc/host-dns-4.conf etc/host-dns-6.conf
etc/one-s-guard.nft etc/ssh/sshd_config
etc/apt/sources.list.d/cloudflared.list usr/share/keyrings/cloudflare-main.gpg
etc/caddy/Caddyfile etc/caddy/Caddyfile.private etc/caddy/cloudflare.env
etc/cloudflared/down-south.yml etc/cloudflared/down-south.json
etc/systemd/system/host-dns@.service etc/systemd/system/one-s-guard.service
etc/systemd/system/caddy-private.service etc/systemd/system/caddy.service
etc/systemd/system/down-south-tunnel@.service
usr/local/sbin/wait-one-s-tailnet
srv/backup/zone-inventory.json srv/backup/retired-tidex-20261212.json
srv/convex-runtime/source/release.json srv/convex-runtime/source/Dockerfile.backend
srv/convex-runtime/build/cf39368-amd64/images.json srv/convex-runtime/build/e48d3c8-amd64/images.json
srv/tidex/tidex-sb/compose-migration.json srv/tidex/tidex-sb/volumes/api/envoy/envoy.yaml
srv/paeonia/convex/docker-compose.yml srv/tidex/convex/docker-compose.yml
srv/backup/watchdog.sh srv/backup/watchdog_alerts.py srv/backup/send-alert
srv/backup/network_watch.py srv/backup/offsite_watch.py srv/backup/security-watch.conf
srv/backup/network-backup.sh srv/backup/network-restore.md software.txt SHA256SUMS
""".split())
bindings = {"var/lib/backend-watchdog/" + app + "-monitor.json" for app in ("paeonia", "tidex")}
for pattern in ("etc/cloudflared/**/*", "etc/systemd/system/caddy.service.d/*.conf", *bindings,
                "srv/backup/signed_in_probe.py", "srv/backup/signed_in_probe.cjs"):
    expected.update(str(p.relative_to('/')) for p in Path('/').glob(pattern) if p.is_file())
with tarfile.open(sys.argv[1]) as t:
    members = t.getmembers()
    names = {m.name for m in members}
    assert expected <= names, f"Missing required paths: {sorted(expected - names)}"
    assert len(names) == len(members)
    for m in members:
        p = pathlib.PurePosixPath(m.name)
        assert m.isfile() and not p.is_absolute() and '..' not in p.parts
        if m.name in bindings:
            assert m.uid == 0 and m.mode & 0o077 == 0
        else:
            assert not m.name.startswith(('var/', 'run/', 'root/', 'home/', 'srv/backups/'))
        assert not m.name.endswith(('.log','.state','.sqlite','.pyc','.db','.session'))
        assert p.name not in ('one-s-backup-crypt.env', 'rclone.conf', 'tailscaled.state')
    sums = t.extractfile('SHA256SUMS').read().decode().splitlines()
    hashed = set()
    for row in sums:
        h, p = row.split('  ', 1)
        assert p in names and p not in hashed
        assert hashlib.sha256(t.extractfile(p).read()).hexdigest() == h
        hashed.add(p)
    assert hashed == names - {'SHA256SUMS'}
    assert b'nameserver 127.0.0.1' in t.extractfile('etc/resolv.conf').read()
    assert b'nameserver ::1' in t.extractfile('etc/resolv.conf').read()
    print(sys.argv[2], len(sums), 'verified hashes, all requested paths present, no restore')
PY
