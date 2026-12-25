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
    rclone delete "r2crypt:$folder/" --min-age "${days}d" --s3-no-check-bucket
  )
  echo "offsite: synced to r2crypt:$folder/ (encrypted)"
}
