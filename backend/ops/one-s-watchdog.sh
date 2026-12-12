#!/bin/bash
# The separate network timer checks Clerk, R2 and recent request latency.
# Watchdog problems and recoveries go into the durable mail queue.
set -u
umask 077
STATE=/var/tmp/supabase-watchdog.state
touch "$STATE"
declare -a PROBLEMS=()

check_legacy_bridge() {
  local container state latest
  for container in supabase-auth supabase-db supabase-envoy; do
    state=$(docker inspect -f '{{.State.Status}} {{.State.Health.Status}}' "$container" 2>/dev/null)
    [ "$state" = "running healthy" ] || PROBLEMS+=("tidex upgrade bridge: $container is not healthy")
  done
  source /srv/backup/tidex.conf
  latest=$(ls -t "$DEST"/db-[0-9]*.sql.gz 2>/dev/null | head -1)
  if [ -z "$latest" ] || [ $(( $(date +%s) - $(stat -c %Y "$latest") )) -gt $((26*3600)) ]; then
    PROBLEMS+=("tidex upgrade bridge: nightly backup older than 26h")
  fi
  latest=$(ls -t "$DEST"/db-hourly-*.sql.gz 2>/dev/null | head -1)
  if [ -z "$latest" ] || [ $(( $(date +%s) - $(stat -c %Y "$latest") )) -gt $((3*3600)) ]; then
    PROBLEMS+=("tidex upgrade bridge: hourly backup older than 3h")
  fi
}

check_legacy_bridge
if ! health=$(timeout 45 python3 /srv/tidex/healthcheck.py --legacy-refresh 2>&1); then
  PROBLEMS+=("${health:-tidex: production healthcheck failed without a diagnostic}")
fi
# Paeonia: self-hosted Convex in /srv/paeonia/convex. Backups by paeonia-backup.sh.
code=$(curl -s -m 15 -o /dev/null -w "%{http_code}" https://api.paeonia.no/version)
[ "$code" = "200" ] || PROBLEMS+=("paeonia: api.paeonia.no/version returned $code")
docker ps --format '{{.Names}} {{.Status}}' | grep -q '^convex-backend-1 Up .*(healthy)' || PROBLEMS+=("paeonia: convex-backend-1 is not healthy")
latest=$(ls -t /srv/paeonia/backups/export-[0-9]*.zip 2>/dev/null | head -1)
if [ -z "$latest" ] || [ $(( $(date +%s) - $(stat -c %Y "$latest") )) -gt $((26*3600)) ]; then
  PROBLEMS+=("paeonia: nightly backup older than 26h")
fi
latest=$(ls -t /srv/paeonia/backups/export-hourly-*.zip 2>/dev/null | head -1)
if [ -z "$latest" ] || [ $(( $(date +%s) - $(stat -c %Y "$latest") )) -gt $((3*3600)) ]; then
  PROBLEMS+=("paeonia: hourly backup older than 3h")
fi

# Paeonia: what waits for the operator and nothing in the app finishes by itself. Reports (the
# privacy policy promises an answer within three working days, and a report keeps its copy of the
# reported content until it is resolved), correction requests, and account deletions and PostHog
# deletes that ran out of tries. `convex run admin:operator_inbox` lists their ids, and backend/AGENTS.md in the repo
# names the command that clears each. A line names its newest item, so every new one sends an email.
INBOX=$(cd /srv/paeonia/cli && CONVEX_SELF_HOSTED_URL=http://127.0.0.1:3210 \
  CONVEX_SELF_HOSTED_ADMIN_KEY="$(cat /srv/paeonia/convex/admin-key)" \
  timeout 60 ./node_modules/.bin/convex run admin:operator_inbox 2>/dev/null)
INBOX_LINES=$(printf '%s' "$INBOX" | python3 -c '
import json, sys
inbox = json.load(sys.stdin)
words = {
    "reports": "report(s) wait for an answer",
    "correction_requests": "correction request(s) wait for an answer",
    "account_deletions": "account deletion(s) ran out of tries and need a retry",
    "analytics_deletions": "PostHog delete(s) ran out of tries and need analytics:retry_analytics_deletions",
}
for key, what in words.items():
    part = inbox[key]
    if part["count"] > 0:
        print("paeonia: %d %s, oldest %s, newest %s" % (part["count"], what, part["oldest"][:16], part["newest"][:16]))
print("asked")
' 2>/dev/null)
if [ -z "$INBOX_LINES" ]; then
  # A backend that is down is reported above. This is a backend that answers but cannot be asked.
  [ "$code" = "200" ] && PROBLEMS+=("paeonia: could not ask what waits for the operator (convex run admin:operator_inbox)")
else
  while IFS= read -r line; do
    [ "$line" = asked ] || PROBLEMS+=("$line")
  done <<<"$INBOX_LINES"
fi

# Paeonia operational checks
# Function timeouts never reach docker logs. Convex writes them only to its function log, the
# stream behind `npx convex logs`, which keeps the latest entries in memory. On 2026-11-25 every
# function timed out for a minute while the docker logs stayed clean. The line names the functions.
FUNCTION_TIMEOUTS=$(curl -s -m 10 -H @<(printf 'Authorization: Convex %s\n' "$(cat /srv/paeonia/convex/admin-key)") \
  "http://127.0.0.1:3210/api/stream_function_logs?cursor=0" | python3 -c '
import json, re, sys, time
since = time.time() - 360
names = {}
for entry in json.load(sys.stdin)["entries"]:
    error = str(entry.get("error") or "")
    if entry.get("timestamp", 0) >= since and re.search(r"timed out|time out|Too many concurrent", error):
        names[entry.get("identifier", "?")] = names.get(entry.get("identifier", "?"), 0) + 1
if names:
    top = sorted(names, key=lambda name: (-names[name], name))
    shown = ", ".join(top[:3]) + (" and %d more" % (len(top) - 3) if len(top) > 3 else "")
    print("%d %s" % (sum(names.values()), shown))
print("asked")
' 2>/dev/null)
if [ -z "$FUNCTION_TIMEOUTS" ]; then
  [ "$code" = "200" ] && PROBLEMS+=("paeonia: could not read the Convex function log (/api/stream_function_logs)")
elif [ "$FUNCTION_TIMEOUTS" != asked ]; then
  read -r TIMEOUT_COUNT TIMEOUT_NAMES <<<"$(head -1 <<<"$FUNCTION_TIMEOUTS")"
  echo "paeonia function timeouts in the last 6 minutes: $TIMEOUT_COUNT ($TIMEOUT_NAMES)"
  PROBLEMS+=("paeonia: Convex functions timed out in the last few minutes: $TIMEOUT_NAMES (npx convex logs shows each)")
fi

# Paeonia's documents live in the postgres service of the same compose stack (since 2026-11-25).
docker ps --format '{{.Names}} {{.Status}}' | grep -q '^convex-postgres-1 Up .*(healthy)' \
  || PROBLEMS+=("paeonia: convex-postgres-1 is not healthy")
# Storage errors that do not heal by themselves: retention or a worker reading behind the retention
# window (convex-backend issues #358 and #557), a commit whose outcome is unknown after the Postgres
# connection dropped (#487, the backend restarts), and a second backend taking the lease.
docker logs --since 6m convex-backend-1 2>&1 \
  | grep -q -E "out_of_retention|Write failed. Unsure if transaction committed|Lease Lost" \
  && PROBLEMS+=("paeonia: convex-backend-1 logged a storage error in the last few minutes (out_of_retention, an unsure write or a lost lease)")
# A server process killed (often by the 1 GB memory limit) or a crash restart recovers on its own
# between runs, so the Postgres log is the only trace.
docker logs --since 6m convex-postgres-1 2>&1 \
  | grep -q -E "terminated by signal|out of memory|not properly shut down" \
  && PROBLEMS+=("paeonia: convex-postgres-1 lost a process or crashed in the last few minutes (docker logs convex-postgres-1)")
# Paeonia capacity: warn before memory pressure and when tasks stall on it.
MEMORY_STATE=/run/supabase-watchdog-paeonia-memory.state
MEMORY_EVENTS_STATE=/run/supabase-watchdog-paeonia-memory-events.state
MEMORY_PROBLEM="paeonia: convex-backend-1 memory excluding disk file cache at or above 70% of its mem_limit for at least 10 minutes"
MEMORY_ACTIVE=0
OOM_KILLED=0
grep -Fxq "$MEMORY_PROBLEM" "$STATE" && MEMORY_ACTIVE=1
read -r ID STARTED < <(docker inspect -f "{{.Id}} {{.State.StartedAt}}" convex-backend-1 2>/dev/null)
CG=/sys/fs/cgroup/system.slice/docker-$ID.scope
if [ -n "$ID" ] && [ -r "$CG/memory.current" ]; then
  INSTANCE="$ID/$STARTED"
  NOW=$(date +%s)
  MEMORY_CURRENT=$(cat "$CG/memory.current" 2>/dev/null)
  MEMORY_LIMIT=$(cat "$CG/memory.max" 2>/dev/null)
  read -r FILE_MEMORY SHMEM ANON_MEMORY ACTIVE_FILE INACTIVE_FILE < <(
    awk '
      $1 == "file" { file = $2 }
      $1 == "shmem" { shmem = $2 }
      $1 == "anon" { anon = $2 }
      $1 == "active_file" { active_file = $2 }
      $1 == "inactive_file" { inactive_file = $2 }
      END {
        if (file != "" && shmem != "")
          printf "%s %s %.0f %.0f %.0f\n", file, shmem, anon, active_file, inactive_file
      }
    ' "$CG/memory.stat" 2>/dev/null
  )
  if [[ "$MEMORY_CURRENT" =~ ^[0-9]+$ && "$MEMORY_LIMIT" =~ ^[1-9][0-9]*$ \
    && "$FILE_MEMORY" =~ ^[0-9]+$ && "$SHMEM" =~ ^[0-9]+$ ]]; then
    # The file counter includes tmpfs and shared memory. Keep those in the capacity check.
    DISK_CACHE=$(( FILE_MEMORY > SHMEM ? FILE_MEMORY - SHMEM : 0 ))
    NON_FILE_MEMORY=$(( MEMORY_CURRENT > DISK_CACHE ? MEMORY_CURRENT - DISK_CACHE : 0 ))
    MEMORY_PERCENT=$(( NON_FILE_MEMORY * 100 / MEMORY_LIMIT ))
    PHASE=
    if [ "$MEMORY_ACTIVE" -eq 0 ] && [ "$MEMORY_PERCENT" -ge 70 ]; then
      PHASE=high
    elif [ "$MEMORY_ACTIVE" -eq 1 ] && (( NON_FILE_MEMORY * 100 <= MEMORY_LIMIT * 65 )); then
      PHASE=recovery
    fi
    if [ -n "$PHASE" ]; then
      PREVIOUS_INSTANCE= PREVIOUS_PHASE= SINCE= LAST_CHECK=
      [ ! -r "$MEMORY_STATE" ] || read -r PREVIOUS_INSTANCE PREVIOUS_PHASE SINCE LAST_CHECK < "$MEMORY_STATE"
      # The non-file prefix invalidates samples taken under the old capacity metric.
      if [[ "$PREVIOUS_INSTANCE" != "non-file/$INSTANCE" || "$PREVIOUS_PHASE" != "$PHASE" \
        || ! "$SINCE" =~ ^[0-9]+$ || ! "$LAST_CHECK" =~ ^[0-9]+$ ]] \
        || (( SINCE > LAST_CHECK || LAST_CHECK > NOW || NOW - LAST_CHECK >= 600 )); then
        SINCE=$NOW
      fi
      printf '%s %s %s %s\n' "non-file/$INSTANCE" "$PHASE" "$SINCE" "$NOW" > "$MEMORY_STATE"
      if [ $(( NOW - SINCE )) -ge 600 ]; then
        if [ "$PHASE" = high ]; then MEMORY_ACTIVE=1; else MEMORY_ACTIVE=0; fi
        : > "$MEMORY_STATE"
      fi
    else
      : > "$MEMORY_STATE"
    fi
    MEMORY_SWAP=$(cat "$CG/memory.swap.current" 2>/dev/null)
    printf 'paeonia memory: non_file=%sMiB (%s%%), total=%sMiB, disk_cache=%sMiB, limit=%sMiB, alert=%s, anon=%sMiB, active_file=%sMiB, inactive_file=%sMiB, swap=%sMiB\n' \
    "$(( NON_FILE_MEMORY / 1048576 ))" "$MEMORY_PERCENT" "$(( MEMORY_CURRENT / 1048576 ))" \
    "$(( DISK_CACHE / 1048576 ))" "$(( MEMORY_LIMIT / 1048576 ))" "$MEMORY_ACTIVE" \
    "$(( ANON_MEMORY / 1048576 ))" "$(( ACTIVE_FILE / 1048576 ))" "$(( INACTIVE_FILE / 1048576 ))" "$(( MEMORY_SWAP / 1048576 ))"
  else
    [ "$MEMORY_LIMIT" = max ] || PROBLEMS+=("paeonia: could not read convex-backend-1 memory usage")
    : > "$MEMORY_STATE"
  fi

  read -r LIMIT_HITS OOM_EVENTS OOM_KILLS < <(
    awk '
      $1 == "max" { hits = $2 }
      $1 == "oom" { oom = $2 }
      $1 == "oom_kill" { kills = $2 }
      END { if (hits != "" && oom != "" && kills != "") print hits, oom, kills }
    ' "$CG/memory.events" 2>/dev/null
  )
  STALL_US=$(awk '$1 == "some" { for (i = 2; i <= NF; i++) if ($i ~ /^total=/) print substr($i, 7) }' \
    "$CG/memory.pressure" 2>/dev/null)
  PREVIOUS_INSTANCE= PREVIOUS_CHECK= PREVIOUS_STALL_US= PREVIOUS_OOM= PREVIOUS_KILLS=
  [ ! -r "$MEMORY_EVENTS_STATE" ] || read -r PREVIOUS_INSTANCE PREVIOUS_CHECK PREVIOUS_STALL_US PREVIOUS_OOM PREVIOUS_KILLS < "$MEMORY_EVENTS_STATE"
  if [[ "$PREVIOUS_INSTANCE" = "$INSTANCE" ]]; then
    # PSI some counts time when at least one task waits on memory, in microseconds.
    if [[ "$STALL_US" =~ ^[0-9]+$ && "$PREVIOUS_STALL_US" =~ ^[0-9]+$ && "$PREVIOUS_CHECK" =~ ^[0-9]+$ ]] \
      && (( NOW > PREVIOUS_CHECK && STALL_US - PREVIOUS_STALL_US >= (NOW - PREVIOUS_CHECK) * 10000 )); then
      PROBLEMS+=("paeonia: convex-backend-1 tasks stalled on memory for at least 1% of the time since the previous watchdog check")
    fi
    if [[ "$OOM_KILLS" =~ ^[0-9]+$ && "$PREVIOUS_KILLS" =~ ^[0-9]+$ ]] && (( OOM_KILLS > PREVIOUS_KILLS )); then
      OOM_KILLED=1
    elif [[ "$OOM_EVENTS" =~ ^[0-9]+$ && "$PREVIOUS_OOM" =~ ^[0-9]+$ ]] && (( OOM_EVENTS > PREVIOUS_OOM )); then
      PROBLEMS+=("paeonia: convex-backend-1 entered an out-of-memory state since the previous watchdog check")
    fi
  fi
  [[ "$LIMIT_HITS" =~ ^[0-9]+$ && "$OOM_EVENTS" =~ ^[0-9]+$ && "$OOM_KILLS" =~ ^[0-9]+$ && "$STALL_US" =~ ^[0-9]+$ ]] \
    || PROBLEMS+=("paeonia: could not read convex-backend-1 memory pressure or event counters")
  printf 'paeonia memory counters: limit_hits=%s oom=%s oom_kill=%s stalled_us=%s\n' \
    "${LIMIT_HITS:-unknown}" "${OOM_EVENTS:-unknown}" "${OOM_KILLS:-unknown}" "${STALL_US:-unknown}"
  printf '%s %s %s %s %s\n' "$INSTANCE" "$NOW" "${STALL_US:-unknown}" "${OOM_EVENTS:-unknown}" "${OOM_KILLS:-unknown}" > "$MEMORY_EVENTS_STATE"
else
  : > "$MEMORY_STATE"
  : > "$MEMORY_EVENTS_STATE"
fi
[ "$MEMORY_ACTIVE" -eq 1 ] && PROBLEMS+=("$MEMORY_PROBLEM")
# The cgroup counters reset on restart. Docker keeps the container ID, so the kernel log still matches.
if [ "$OOM_KILLED" -eq 1 ] || { [ -n "$ID" ] && journalctl -k --since "-6min" -q --no-pager | grep -q "oom-kill:.*docker-$ID.scope"; }; then
  PROBLEMS+=("paeonia: the kernel killed convex-backend-1 for running out of memory in the last few minutes")
fi
docker logs --since 6m convex-backend-1 2>&1 | grep -q -E "Too many concurrent requests|SystemTimeout|Query execution time out" \
  && PROBLEMS+=("paeonia: convex-backend-1 turned away or timed out requests in the last few minutes")
# Tidex Convex in /srv/tidex/convex. Backups by tidex-convex-backup.sh.
code=$(curl -s -m 15 -o /dev/null -w "%{http_code}" https://convex.tidex.no/version)
[ "$code" = "200" ] || PROBLEMS+=("tidex-convex: convex.tidex.no/version returned $code")
docker ps --format '{{.Names}} {{.Status}}' | grep -q '^tidex-convex-backend-1 Up .*(healthy)' || PROBLEMS+=("tidex-convex: tidex-convex-backend-1 is not healthy")
latest=$(ls -t /srv/tidex/convex-backups/export-[0-9]*.zip 2>/dev/null | head -1)
if [ -z "$latest" ] || [ $(( $(date +%s) - $(stat -c %Y "$latest") )) -gt $((26*3600)) ]; then
  PROBLEMS+=("tidex-convex: nightly backup older than 26h")
fi
latest=$(ls -t /srv/tidex/convex-backups/export-hourly-*.zip 2>/dev/null | head -1)
if [ -z "$latest" ] || [ $(( $(date +%s) - $(stat -c %Y "$latest") )) -gt $((3*3600)) ]; then
  PROBLEMS+=("tidex-convex: hourly backup older than 3h")
fi
USE=$(df --output=pcent / | tail -1 | tr -dc '0-9')
[ "$USE" -ge 85 ] && PROBLEMS+=("down-south: root disk at ${USE}%")
MEMFREE=$(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo)
[ "$MEMFREE" -lt 512 ] && PROBLEMS+=("down-south: only ${MEMFREE} MB memory available")

if ! offsite=$(
  set -a
  source /srv/backup/one-s-backup-crypt.env || exit 1
  exec /usr/bin/python3 /srv/backup/offsite_watch.py
); then
  PROBLEMS+=("${offsite:-could not check encrypted offsite backups}")
fi

# An edge certificate can stay valid while the loopback certificate breaks the tunnel.
for origin in api.paeonia.no actions.paeonia.no convex.tidex.no actions.tidex.no api.tidex.no identity.tidex.no; do
  if ! (set -o pipefail
    timeout 4 openssl s_client -connect 127.0.0.1:443 -servername "$origin" -verify_hostname "$origin" \
      -verify_return_error </dev/null 2>/dev/null | openssl x509 -noout -checkend 1209600 >/dev/null 2>&1
  ); then
    PROBLEMS+=("down-south: $origin origin certificate failed verification or expires in 14 days")
  fi
done

# Public firewall (/etc/one-s-guard.nft): web from Cloudflare only, no other TCP from the internet.
nft list table inet one_s_guard >/dev/null 2>&1 \
  || PROBLEMS+=("down-south: the public firewall is not loaded (sudo systemctl restart one-s-guard)")
# Logins from outside the tailnet, changed keys and secrets, new accounts, new public
# ports and unannounced snapshot exports. It sends its own email for each new event.
/srv/backup/security-watch.py \
  || PROBLEMS+=("down-south: security-watch.py failed (run it as root to see why)")

CURRENT=$(printf '%s\n' "${PROBLEMS[@]:-}" | grep -v '^$' | sort)
if ! /usr/bin/python3 /srv/backup/watchdog_alerts.py host <<<"$CURRENT"; then
  echo "Could not save the watchdog observation" >&2
  exit 1
fi
printf '%s\n' "$CURRENT" > "$STATE"
if [ -n "$CURRENT" ]; then echo "PROBLEMS:"; echo "$CURRENT"; exit 1; fi
echo "all checks passed $(date -Is)"
