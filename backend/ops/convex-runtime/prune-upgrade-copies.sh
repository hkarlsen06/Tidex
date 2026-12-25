#!/bin/bash
# Usage: prune-upgrade-copies.sh paeonia|tidex
# Deletes a project's copies from runtime upgrades once they are older than UPGRADE_KEEP_DAYS.
# An upgrade leaves full copies of the database: a checkpoint, a rehearsal copy, an upgrade
# folder and an encrypted export in r2crypt:convex-upgrades/<project>/. The privacy policies say
# deleted data leaves the backups within 14 (Paeonia) and 28 (Tidex) days, so these copies
# follow the nightly limit. Nothing is pruned while an upgrade or a rehearsal holds its lock.
# paeonia-backup.sh and tidex-convex-backup.sh run this every night. Run it by hand as root to prune now.
set -euo pipefail
PROJECT=${1:?usage: prune-upgrade-copies.sh paeonia|tidex}
case "$PROJECT" in
  paeonia) source /srv/backup/paeonia.conf ;;      # UPGRADE_KEEP_DAYS, OFFSITE_REMOTE
  tidex) source /srv/backup/tidex-convex.conf ;;   # OFFSITE_REMOTE
  *) echo "usage: prune-upgrade-copies.sh paeonia|tidex" >&2; exit 2 ;;
esac
DAYS=${UPGRADE_KEEP_DAYS:-10}
CUTOFF=$(date -u -d "$DAYS days ago" +%Y%m%d-%H%M%S)
RUNTIME=/srv/convex-runtime

exec 8>>"$RUNTIME/checkpoints/upgrade.lock"
if ! flock -n 8; then
  echo "prune: an upgrade holds $RUNTIME/checkpoints/upgrade.lock, so nothing was pruned"
  exit 0
fi

# Checkpoints and upgrade folders are named by their UTC start time, as in 20261117-153529.
for dir in "$RUNTIME"/checkpoints/*-"$PROJECT" /srv/"$PROJECT"/upgrades/*; do
  [ -d "$dir" ] || continue
  name=$(basename "$dir")
  if [[ "${name%-"$PROJECT"}" < "$CUTOFF" ]]; then
    rm -rf -- "$dir"
    echo "prune: removed $dir"
  fi
done

# A rehearsal folder has no time in its name, so its last change counts.
for dir in "$RUNTIME"/rehearsal*/"$PROJECT"; do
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
    rclone delete r2crypt:convex-upgrades/"$PROJECT"/ --min-age "${DAYS}d" --s3-no-check-bucket
  )
  echo "prune: removed upgrade exports older than $DAYS days from r2crypt:convex-upgrades/$PROJECT/"
fi
