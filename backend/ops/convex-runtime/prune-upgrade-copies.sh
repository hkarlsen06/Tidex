#!/bin/bash
# Deletes Paeonia's copies from runtime upgrades once they are older than UPGRADE_KEEP_DAYS.
# An upgrade leaves full copies of the database: a checkpoint, a rehearsal copy, an upgrade
# folder and an encrypted export in r2crypt:convex-upgrades/paeonia/. The privacy policy says
# deleted data leaves the backups within 14 days, so these copies follow the same limit.
# Nothing is pruned while an upgrade or a rehearsal holds its lock. paeonia-backup.sh runs
# this every night. Run it by hand as root to prune now.
set -euo pipefail
source /srv/backup/paeonia.conf   # UPGRADE_KEEP_DAYS, OFFSITE_REMOTE
DAYS=${UPGRADE_KEEP_DAYS:-14}
CUTOFF=$(date -u -d "$DAYS days ago" +%Y%m%d-%H%M%S)
RUNTIME=/srv/convex-runtime

exec 8>>"$RUNTIME/checkpoints/upgrade.lock"
if ! flock -n 8; then
  echo "prune: an upgrade holds $RUNTIME/checkpoints/upgrade.lock, so nothing was pruned"
  exit 0
fi

# Checkpoints and upgrade folders are named by their UTC start time, as in 20261117-153529.
for dir in "$RUNTIME"/checkpoints/*-paeonia /srv/paeonia/upgrades/*; do
  [ -d "$dir" ] || continue
  name=$(basename "$dir")
  if [[ "${name%-paeonia}" < "$CUTOFF" ]]; then
    rm -rf -- "$dir"
    echo "prune: removed $dir"
  fi
done

# A rehearsal folder has no time in its name, so its last change counts.
for dir in "$RUNTIME"/rehearsal*/paeonia; do
  [ -d "$dir" ] || continue
  [ -n "$(find "$dir" -maxdepth 0 -mtime +"$((DAYS - 1))")" ] || continue
  if flock -n "$(dirname "$dir")/experiment.lock" rm -rf -- "$dir"; then
    echo "prune: removed $dir"
  else
    echo "prune: a rehearsal holds $(dirname "$dir")/experiment.lock, so $dir stays"
  fi
done

if [ -n "${OFFSITE_REMOTE:-}" ]; then
  (
    set -a; source /srv/backup/one-s-backup-crypt.env; set +a
    rclone delete r2crypt:convex-upgrades/paeonia/ --min-age "${DAYS}d" --s3-no-check-bucket
  )
  echo "prune: removed upgrade exports older than $DAYS days from r2crypt:convex-upgrades/paeonia/"
fi
