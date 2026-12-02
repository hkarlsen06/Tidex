# Sourced by backup.sh, paeonia-backup.sh and tidex-convex-backup.sh.
# offsite_push <folder> <file>... copies the files to R2 through the rclone crypt
# remote r2crypt, which encrypts file names and contents, and deletes copies older
# than OFFSITE_KEEP_DAYS. /srv/backup/one-s-backup-crypt.env defines that remote and
# holds its keys. /srv/backup/README.md says how to read a copy back.
offsite_push() {
  local folder=$1 days=${OFFSITE_KEEP_DAYS:-$((KEEP*2))} file
  shift
  (
    set -a; source /srv/backup/one-s-backup-crypt.env; set +a
    for file in "$@"; do
      rclone copy "$file" "r2crypt:$folder/" --s3-no-check-bucket
    done
    rclone delete "r2crypt:$folder/" --min-age "${days}d" 2>/dev/null || true
  )
  # 2026-11-18: copies made before encryption are plain files in $OFFSITE_REMOTE/$folder/.
  # The last of them passes OFFSITE_KEEP_DAYS on 2026-11-22. Delete this line once
  # `rclone lsf $OFFSITE_REMOTE/$folder/` prints nothing.
  rclone delete "$OFFSITE_REMOTE/$folder/" --min-age "${days}d" 2>/dev/null || true
  echo "offsite: synced to r2crypt:$folder/ (encrypted)"
}
