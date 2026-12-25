#!/bin/bash
# Paeonia self-hosted Convex backup. Usage: paeonia-backup.sh [db-only]
#   paeonia-backup.sh          nightly: snapshot export without files plus the list of stored
#                              files, each stored file kept once by sha256, and the config needed
#                              to rebuild the stack, all copied offsite encrypted, plus a pg_dump
#                              of the Postgres database kept on this server only
#   paeonia-backup.sh db-only  hourly: snapshot export without files, local only
# Restore: `paeonia-files.py assemble` builds a full snapshot zip from a nightly export and the
# files, without component data. Then fresh backend, `convex env set --from-file`, deploy main, and
# `convex import --replace-all <full.zip>`. See backend/docs/hosted-deployment.md in the Paeonia repo.
set -euo pipefail
umask 077
export LC_ALL=C  # comm needs ls, sort and paeonia-files.py to agree on order
MODE="${1:-full}"
source /srv/backup/paeonia.conf   # STACK_DIR, CLI_DIR, DEST, FILES, KEEP, KEEP_HOURLY, PG_DUMP_KEEP, [OFFSITE_REMOTE, OFFSITE_KEEP_DAYS]
source /srv/backup/offsite.sh

export CONVEX_SELF_HOSTED_URL=http://127.0.0.1:3210
CONVEX_SELF_HOSTED_ADMIN_KEY="$(cat "$STACK_DIR/admin-key")"
export CONVEX_SELF_HOSTED_ADMIN_KEY CLI_DIR
convex() { (cd "$CLI_DIR" && ./node_modules/.bin/convex "$@"); }

START=$(date +%s)
TS=$(date +%Y%m%d-%H%M%S)
mkdir -p "$DEST"
# security-watch.py emails an alert for an export that nobody announced.
/srv/backup/expect-snapshot paeonia "paeonia-backup.sh $MODE"

if [ "$MODE" = "db-only" ]; then
  OUT="$DEST/export-hourly-$TS.zip"
  convex export --path "$OUT" >/dev/null
  python3 -m zipfile -t "$OUT" >/dev/null
  ls -t "$DEST"/export-hourly-*.zip | tail -n +$((KEEP_HOURLY+1)) | xargs -r rm
  # Deleted files leave R2 within the hour. Not while the nightly run copies files out of R2; it
  # sweeps itself. A failure fails the nightly run too, which alerts.
  if [ "$(date +%Y%m%d)" -ge "${PRUNE_R2_FROM:-0}" ] && ! systemctl is-active --quiet paeonia-backup.service; then
    /srv/backup/prune-r2-orphans.py --apply || echo "r2-orphans failed" >&2
  fi
  echo "OK paeonia hourly export=$(du -h "$OUT" | cut -f1)"
  exit 0
fi

WORK=$(mktemp -d)
PART="$DEST/.export-$TS.zip.part"
PG_PART="$DEST/.postgres-$TS.dump.part"
trap 'rm -rf "$WORK" "$PART" "$PG_PART"' EXIT
# The export leaves files out. paeonia-files.py adds the list of stored files to it and downloads
# each file it has not seen into $FILES, named by sha256, so a file is stored once however many
# nights list it. The list is read after the export, so a file deleted in the seconds between can
# be missing from a restore of that night.
convex export --path "$PART" >/dev/null
FILES_SUMMARY=$(python3 /srv/backup/paeonia-files.py add "$PART" "$FILES")
python3 -m zipfile -t "$PART" >/dev/null

# The instance secret, admin key and Convex env vars are needed to bring the deployment back.
convex env list > "$WORK/convex.env"
# Locally packaged runtime images need their pinned build inputs on recovery.
RUNTIME=()
if [ -d /srv/convex-runtime/source ]; then
  RUNTIME+=(srv/convex-runtime/source)
  while IFS= read -r manifest; do RUNTIME+=("${manifest#/}"); done < <(
    find /srv/convex-runtime/build -name images.json -type f -print
  )
fi
CONFIG_OUT="$DEST/config-$TS.tar.gz"
tar -czf "$CONFIG_OUT" -C "$WORK" convex.env -C / \
  "${STACK_DIR#/}/.env" "${STACK_DIR#/}/admin-key" "${STACK_DIR#/}/docker-compose.yml" \
  srv/backup/paeonia.conf srv/backup/paeonia-backup.sh srv/backup/paeonia-files.py \
  srv/backup/offsite.sh "${RUNTIME[@]}"
gzip -t "$CONFIG_OUT"


# The export gets its real name last, so the watchdog's age check counts a night only once its
# files are in $FILES.
OUT="$DEST/export-$TS.zip"
mv "$PART" "$OUT"

ls -t "$DEST"/export-[0-9]*.zip | tail -n +$((KEEP+1)) | xargs -r rm
ls -t "$DEST"/config-*.tar.gz | tail -n +$((KEEP+1)) | xargs -r rm
# The Postgres dump restores what an export cannot: pending scheduled jobs and component state. It
# restores only into the same Convex runtime, and only while R2 still holds the files and search
# pieces it names, which the orphan sweep deletes about 3 days after the database lets go of them.
# So the export stays the portable backup, and PG_DUMP_KEEP nights are kept, on this server only.
# It runs before anything that needs R2, and a failure is kept for the end of the run, so a failed
# dump neither stops the offsite copy and the deletions the privacy policy promises nor goes
# unreported.
PG_OUT="$DEST/postgres-$TS.dump"
PG_DUMP_FAILED=0
if docker exec convex-postgres-1 pg_dump -U convex -d paeonia -Fc > "$PG_PART" \
  && docker exec -i convex-postgres-1 pg_restore --list < "$PG_PART" > /dev/null; then
  mv "$PG_PART" "$PG_OUT"
else
  PG_DUMP_FAILED=1
  echo "pg_dump failed; the run goes on and fails at the end" >&2
fi
{ ls -t "$DEST"/postgres-*.dump 2>/dev/null || true; } | tail -n +$((PG_DUMP_KEEP+1)) | xargs -r rm
# A file stays while a kept export lists it, so a deleted file leaves the backups after KEEP nights.
# The list goes to a file first, so a failure stops the run instead of deleting every file.
python3 /srv/backup/paeonia-files.py referenced "$DEST"/export-[0-9]*.zip > "$WORK/referenced"
comm -23 <(ls "$FILES" | sort) "$WORK/referenced" | (cd "$FILES" && xargs -r rm --)

# A failed deletion runs the offsite copy anyway and fails the run at the end, which sends an alert.
PRUNE_FAILED=0
# Upgrade checkpoints and rehearsal copies hold the whole database, so they leave after
# UPGRADE_KEEP_DAYS like the nightly copies.
/srv/backup/prune-upgrade-copies.sh paeonia || PRUNE_FAILED=1
# Self-hosted Convex leaves a deleted file or an old search index piece in R2. This deletes the
# ones no database row has named for about 2 days. A mismatch between the database and the buckets
# deletes nothing.
# Until PRUNE_R2_FROM, the files the SQLite database named stay, so a rollback from Postgres still has them.
if [ "$(date +%Y%m%d)" -ge "${PRUNE_R2_FROM:-0}" ]; then
  /srv/backup/prune-r2-orphans.py --apply || PRUNE_FAILED=1
fi
if [ -n "${OFFSITE_REMOTE:-}" ]; then
  # Files go up before the export that lists them. Names are content hashes, so a file already
  # in R2 never needs copying again.
  (
    set -a; source /srv/backup/one-s-backup-crypt.env; set +a
    rclone copy "$FILES" r2crypt:paeonia-files/ --ignore-existing --s3-no-check-bucket
  )
  offsite_push paeonia "$OUT" "$CONFIG_OUT"
  # A file stays in R2 while an export still in R2 lists it. Every export in R2 is also kept
  # here, because KEEP nights outlast OFFSITE_KEEP_DAYS. If one is not, nothing is deleted.
  (
    set -a; source /srv/backup/one-s-backup-crypt.env; set +a
    mapfile -t remote < <(rclone lsf r2crypt:paeonia/ --include 'export-*.zip' --s3-no-check-bucket)
    local_paths=()
    for name in "${remote[@]}"; do
      [ -f "$DEST/$name" ] || { echo "offsite: $name is not in $DEST, so no files were deleted from R2"; exit 0; }
      local_paths+=("$DEST/$name")
    done
    [ ${#local_paths[@]} -gt 0 ] || exit 0
    python3 /srv/backup/paeonia-files.py referenced "${local_paths[@]}" > "$WORK/offsite-referenced"
    rclone lsf r2crypt:paeonia-files/ --s3-no-check-bucket > "$WORK/offsite-files"
    comm -23 <(sort "$WORK/offsite-files") "$WORK/offsite-referenced" > "$WORK/offsite-unused"
    if [ -s "$WORK/offsite-unused" ]; then
      rclone delete r2crypt:paeonia-files/ --files-from "$WORK/offsite-unused" --s3-no-check-bucket
    fi
    echo "offsite: removed $(wc -l < "$WORK/offsite-unused") files that no export in R2 lists"
  )
fi
if [ "$PG_DUMP_FAILED" = 1 ]; then
  echo "FAILED paeonia pg_dump; everything else ran" >&2
  exit 1
fi
if [ "$PRUNE_FAILED" = 1 ]; then
  echo "FAILED paeonia pruning; see the lines above" >&2
  exit 1
fi
echo "OK paeonia export=$(du -h "$OUT" | cut -f1) config=$(du -h "$CONFIG_OUT" | cut -f1)" \
  "$FILES_SUMMARY store=$(du -sh "$FILES" | cut -f1) seconds=$(( $(date +%s) - START ))"
