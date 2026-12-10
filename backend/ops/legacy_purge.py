#!/usr/bin/env python3
"""Delete the retained Supabase data of everyone who no longer has a Tidex account.

Convex holds the live accounts. A GoTrue user whose uuid no Convex user carries in
supabase_user_id has deleted their account, so their auth.users row goes, with every
row that references it and the files in the profile-pictures and message-attachments
buckets that nothing references any more. The systemd timer runs this every minute.
Each run compares the two user lists and sweeps the storage folder, so a run that
stopped partway is finished by the next one. It prints counts only, never user data.
"""

import argparse
import json
import os
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

CONVEX_URL = "http://127.0.0.1:3220"
ADMIN_KEY = Path("/srv/tidex/convex/admin-key")
STORAGE = Path("/srv/tidex/tidex-sb/volumes/storage/stub/stub")
PSQL = ["docker", "exec", "-i", "supabase-db", "psql", "-U", "postgres", "-d", "postgres", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1"]
FAILED = Path("/run/tidex-legacy-purge.failed")
UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
PLACEHOLDER = ".emptyFolderPlaceholder"

# What a run reads: GoTrue users, the attachment paths messages still use, and threads.
STATE_SQL = """
select json_build_object(
  'users', (select coalesce(json_agg(id), '[]') from auth.users),
  'attachments', (select coalesce(json_agg(storage_path), '[]') from public.message_attachments
                  where storage_bucket = 'message-attachments'),
  'threads', (select coalesce(json_agg(id), '[]') from public.threads));
"""

# Rows per table in the schemas that hold user data. Before and after give the counts.
COUNTS_SQL = """
create temp view row_counts as
select format('%I.%I', table_schema, table_name) as name,
  (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name),
    false, true, '')))[1]::text::bigint as n
from information_schema.tables
where table_schema in ('auth', 'public', 'internal', 'storage') and table_type = 'BASE TABLE';
"""

# What prepare_user_for_deletion and the delete-account function did, for many users at
# once. Deleting auth.users cascades to the rest; these are the references that don't.
PURGE_SQL = """
begin;
set local lock_timeout = '30s';
set local statement_timeout = '2min';
set local storage.allow_delete_query = 'true';
create temp table doomed on commit drop as select unnest(:'ids'::uuid[]) as id;
create temp table before on commit drop as select * from row_counts;
update public.abuse_reports set reviewed_by = null where reviewed_by in (select id from doomed);
delete from public.abuse_reports
  where reporter_user_id in (select id from doomed) or reported_user_id in (select id from doomed);
delete from public.threads t using public.direct_threads d
  where t.id = d.thread_id and (d.user_low_id in (select id from doomed) or d.user_high_id in (select id from doomed));
delete from public.thread_user_state where user_id in (select id from doomed);
delete from public.thread_memberships where user_id in (select id from doomed);
delete from public.messages where sender_user_id in (select id from doomed);
-- An admin's broadcasts and impersonation sessions can't lose their admin.
delete from internal.admin_broadcasts where admin_id in (select id from doomed);
delete from internal.impersonation_sessions where admin_user_id in (select id from doomed);
delete from auth.users where id in (select id from doomed);
delete from auth.audit_log_entries where payload->>'actor_id' in (select id::text from doomed);
delete from storage.objects o where o.bucket_id = 'profile-pictures'
  and not exists (select 1 from auth.users u where u.id::text = split_part(o.name, '/', 1));
delete from storage.objects o where o.bucket_id = 'message-attachments'
  and not exists (select 1 from public.message_attachments a where a.storage_bucket = o.bucket_id and a.storage_path = o.name)
  and not (o.name like ('%/' || :'placeholder')
           and exists (select 1 from public.threads t where t.id::text = split_part(o.name, '/', 1)));
select coalesce(json_object_agg(b.name, b.n - a.n), '{}') from before b join row_counts a using (name) where b.n <> a.n;
""" + STATE_SQL


def psql(sql, **variables):
    args = [*PSQL]
    for name, value in variables.items():
        args += ["-v", f"{name}={value}"]
    return subprocess.run(args, input=sql, stdout=subprocess.PIPE, text=True, check=True, timeout=300).stdout.strip()


def live_legacy_ids(url=CONVEX_URL, key_file=ADMIN_KEY):
    """Every supabase_user_id Convex still has, read page by page through the admin API."""
    key = key_file.read_text().strip()
    ids, cursor = set(), None
    while True:
        req = urllib.request.Request(
            f"{url}/api/function",
            data=json.dumps({"path": "account:legacyUserIds", "args": {"cursor": cursor}, "format": "json"}).encode(),
            headers={"Content-Type": "application/json", "Authorization": f"Convex {key}"},
        )
        with urllib.request.urlopen(req, timeout=30) as response:
            body = json.load(response)
        if body.get("status") != "success":
            raise RuntimeError(f"Convex query failed: {body.get('errorMessage', 'no message')}")
        ids.update(body["value"]["ids"])
        if body["value"]["done"]:
            return ids
        cursor = body["value"]["cursor"]


def doomed_users(legacy, live):
    if not live:
        raise RuntimeError("Convex returned no legacy users, refusing to treat everyone as deleted")
    return sorted(set(legacy) - set(live))


def stale_files(root, users, attachments, threads):
    """Files in the two user buckets whose object no surviving row points at.

    The file backend keeps each object as a folder named by its path, holding one file per
    version, so a file's object name is its folder relative to the bucket.
    """
    users, attachments, threads = set(users), set(attachments), set(threads)
    stale = []
    for bucket in ("profile-pictures", "message-attachments"):
        base = root / bucket
        if not base.is_dir():
            continue
        for folder, _, files in os.walk(base):
            if Path(folder) == base:
                continue
            name = Path(folder).relative_to(base).as_posix()
            owner = name.split("/", 1)[0]
            if bucket == "profile-pictures":
                keep = owner in users
            else:
                keep = name in attachments or (name.endswith("/" + PLACEHOLDER) and owner in threads)
            if not keep:
                stale += [Path(folder) / f for f in files]
    return stale


def remove_files(root, files):
    for path in files:
        path.unlink()
    for bucket in ("profile-pictures", "message-attachments"):
        for folder, dirs, files in os.walk(root / bucket, topdown=False):
            if folder != str(root / bucket) and not os.listdir(folder):
                os.rmdir(folder)


def read_state():
    return json.loads(psql(STATE_SQL))


def purge(ids, commit):
    """Deletes the users' rows in one transaction, or rolls it back. Returns the rows gone per
    table and the state as it is (or would be) afterwards."""
    for i in ids:
        if not UUID.match(i):
            raise RuntimeError("A legacy user id is not a uuid")
    out = psql(COUNTS_SQL + PURGE_SQL + ("commit;" if commit else "rollback;"),
               ids="{" + ",".join(ids) + "}", placeholder=PLACEHOLDER)
    rows, state = out.splitlines()[-2:]
    return json.loads(rows), json.loads(state)


def run(dry_run, max_users, max_files, live_ids=live_legacy_ids, read_state=read_state, purge=purge, root=STORAGE):
    state = read_state()
    live = live_ids()
    doomed = doomed_users(state["users"], live)
    print(f"legacy users {len(state['users'])}, Convex accounts with a legacy id {len(live)}, to delete {len(doomed)}")
    if len(doomed) > max_users:
        raise RuntimeError(f"{len(doomed)} legacy users to delete is more than --max-users {max_users}")
    # A rolled-back pass first, so the file limit holds before anything is deleted. It runs
    # with no one to delete too, for storage rows a run that stopped partway left.
    rows, after = purge(doomed, commit=False)
    files = stale_files(root, after["users"], after["attachments"], after["threads"])
    for table, n in sorted(rows.items()):
        print(f"  {table}: {n} rows {'would go' if dry_run else 'deleted'}")
    print(f"storage files {'to delete' if dry_run else 'deleted'}: {len(files)}, {sum(f.stat().st_size for f in files)} bytes")
    if len(files) > max_files:
        raise RuntimeError(f"{len(files)} files to delete is more than --max-files {max_files}")
    if not dry_run and (rows or files):
        _, after = purge(doomed, commit=True)
        remove_files(root, stale_files(root, after["users"], after["attachments"], after["threads"]))
    return doomed, rows, files


def alert_once(message):
    """Mails the first failure after a success, so a long outage sends one email."""
    if FAILED.exists():
        return
    sent = subprocess.run(["/srv/backup/send-alert", "one-s: legacy Supabase purge failed"], input=message, text=True)
    if sent.returncode == 0:
        FAILED.write_text(message)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true", help="Count what would go and change nothing")
    parser.add_argument("--max-users", type=int, default=5, help="Refuse to run when more users would go")
    parser.add_argument("--max-files", type=int, default=50, help="Refuse to run when more files would go")
    args = parser.parse_args()
    try:
        run(args.dry_run, args.max_users, args.max_files)
    except Exception as error:
        message = f"{type(error).__name__}: {error}"
        print(message, file=sys.stderr)
        if not args.dry_run:
            alert_once(message)
        sys.exit(1)
    if not args.dry_run:
        FAILED.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
