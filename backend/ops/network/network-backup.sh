#!/bin/bash
# Keep plaintext on tmpfs and verify both encrypted copies before pruning.
set -euo pipefail
umask 077
exec 9>/run/network-backup.lock
flock -n 9
dest=/srv/backups/network
install -d -m700 "$dest"
work=$(mktemp -d /run/network-backup.XXXXXXXX)
trap 'rm -rf -- "$work"' EXIT
stamp=$(date -u +%Y%m%d-%H%M%S)
archive="config-$stamp.tar.gz"
cd /
unit=etc/systemd/system
envoy=srv/tidex/tidex-sb/volumes/api/envoy
files=(
  etc/hosts etc/nsswitch.conf etc/resolv.conf etc/netplan/00-installer-config.yaml
  etc/host-dns{,-4,-6}.conf etc/one-s-guard.nft
  etc/ssh/sshd_config
  srv/backup/{zone-inventory,retired-tidex-20261212}.json
  srv/convex-runtime/source/{release.json,Dockerfile.backend,Dockerfile.dashboard,build.py}
  srv/convex-runtime/build/{cf39368,e48d3c8}-amd64/images.json
  etc/caddy/{Caddyfile,Caddyfile.private,cloudflare.env,norskenavn-mail.caddy}
  etc/cloudflared/down-south.{json,yml}
  etc/apt/sources.list.d/cloudflared.list usr/share/keyrings/cloudflare-main.gpg
  etc/apt/sources.list.d/tailscale.list usr/share/keyrings/tailscale-archive-keyring.gpg
  usr/local/sbin/wait-one-s-tailnet usr/local/libexec/uptime-export-tidex-devices
  "$unit"/{host-dns@,one-s-guard,caddy,caddy-private,down-south-tunnel@,backup-failed@}.service
  "$unit"/{network-backup,backend-network,backend-alerts,supabase-watchdog}.{service,timer}
  srv/backup/{alert.env,send-alert,watchdog.sh,watchdog_alerts.py,network_watch.py,offsite_watch.py}
  srv/backup/{security-watch.conf,security-watch.py,network-backup.sh,network-restore.md}
  srv/tidex/{auth-smoke.sh,healthcheck.py}
  srv/{paeonia,tidex}/convex/docker-compose.yml
  srv/tidex/tidex-sb/compose-migration.json
  "$envoy"/{cds.yaml,envoy.yaml,lds.template.yaml,docker-entrypoint.sh}
)
shopt -s nullglob
for path in srv/backup/signed_in_probe.{py,cjs} var/lib/backend-watchdog/{paeonia,tidex}-monitor.json \
  etc/ssh/sshd_config.d/*.conf etc/netplan/*.yaml etc/docker/daemon.json \
  etc/resolv.pre-tailscale-backup.conf etc/systemd/resolved.conf.d/*.conf \
  etc/cloudflared/*.{json,yml,yaml,env,pem,crt,key,conf} etc/caddy/*.{conf,caddy} usr/local/sbin/wait-caddy-* \
  "$unit"/{ssh,docker,caddy,caddy-private,host-dns@,down-south-tunnel@,one-s-guard,supabase-watchdog,backend-*}.service.d/*.conf; do
  [[ ! -f "$path" ]] || files+=("$path")
done
printf '%s\n' "${files[@]}" | LC_ALL=C sort -u > "$work/list"
while IFS= read -r path; do
  [[ -f "$path" && ! -L "$path" && -s "$path" ]] || { echo "Missing regular configuration file $path" >&2; exit 1; }
done < "$work/list"
xargs -d '\n' sha256sum < "$work/list" > "$work/SHA256SUMS"
{
  dpkg-query -W dnsmasq-base nftables tailscale cloudflared
  rclone version
  caddy version
  caddy list-modules --versions --skip-standard
  systemctl list-unit-files --no-pager --no-legend 'host-dns@*' 'one-s-guard*' 'caddy*' 'down-south-tunnel@*' 'backend-*' 'supabase-watchdog*' 'network-backup*' 'ssh.*' 'tailscaled.service'
  find /etc/systemd/system/ -type l \( -name 'host-dns@*.service' -o -name 'down-south-tunnel@*.service' \) -printf '%P\n'
} > "$work/software.txt"
sha256sum --check --status "$work/SHA256SUMS"
(cd "$work" && sha256sum software.txt >> SHA256SUMS)
tar --no-recursion --verbatim-files-from -czf "$work/$archive" -T "$work/list" -C "$work" SHA256SUMS software.txt
gzip -t "$work/$archive"
[[ $(stat -c '%u:%a' /srv/backup/one-s-backup-crypt.env) == 0:600 ]]
set -a
source /srv/backup/one-s-backup-crypt.env
set +a
[[ $RCLONE_CONFIG_R2CRYPT_TYPE == crypt && $RCLONE_CONFIG_R2CRYPT_FILENAME_ENCRYPTION == standard ]]
[[ $RCLONE_CONFIG_R2CRYPT_REMOTE == r2:tidex-supabase-backups/crypt || $RCLONE_CONFIG_R2CRYPT_REMOTE == r2:tidex-supabase-backups/crypt/ ]]
export RCLONE_CONFIG_NETLOCAL_TYPE=crypt RCLONE_CONFIG_NETLOCAL_REMOTE="$dest"
export RCLONE_CONFIG_NETLOCAL_FILENAME_ENCRYPTION=off RCLONE_CONFIG_NETLOCAL_DIRECTORY_NAME_ENCRYPTION=false
export RCLONE_CONFIG_NETLOCAL_PASSWORD="${RCLONE_CONFIG_R2CRYPT_PASSWORD:?}"
export RCLONE_CONFIG_NETLOCAL_PASSWORD2="${RCLONE_CONFIG_R2CRYPT_PASSWORD2:?}"
export RCLONE_S3_NO_CHECK_BUCKET=true RCLONE_RETRIES=2 RCLONE_LOW_LEVEL_RETRIES=2
rclone copyto "$work/$archive" netlocal:next.tar.gz --ignore-times
rclone cat netlocal:next.tar.gz | cmp -s - "$work/$archive"
chmod 600 "$dest/next.tar.gz.bin"
mv -fT "$dest/next.tar.gz.bin" "$dest/latest.tar.gz.bin"
rclone copyto "$work/$archive" "r2crypt:network/$archive"
rclone cat "r2crypt:network/$archive" | cmp -s - "$work/$archive"
rclone delete r2crypt:network/ --max-depth 1 --min-age 72h --include '/config-????????-??????.tar.gz'
echo "Verified local and R2 network snapshots for $stamp, $(wc -l < "$work/list") files"
