#!/usr/bin/env python3
"""Save each observation and its mail together, then retry undelivered mail in order."""
import contextlib
import email.message
import email.utils
import fcntl
import json
import os
from pathlib import Path
import smtplib
import sqlite3
import ssl
import sys
import time

ROOT = Path("/var/lib/backend-watchdog")
LEGACY = Path("/var/tmp/supabase-watchdog.state")


@contextlib.contextmanager
def database():
    ROOT.mkdir(mode=0o700, exist_ok=True)
    with contextlib.closing(sqlite3.connect(ROOT / "queue.sqlite", timeout=5)) as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS checks (
                source TEXT PRIMARY KEY, checked INTEGER, healthy INTEGER,
                previous TEXT, active TEXT);
            CREATE TABLE IF NOT EXISTS auth_history (
                stamp INTEGER PRIMARY KEY, paeonia INTEGER, tidex INTEGER);
            CREATE TABLE IF NOT EXISTS incidents (
                source TEXT PRIMARY KEY, serial INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS mail (
                id INTEGER PRIMARY KEY AUTOINCREMENT, subject TEXT, body TEXT,
                created INTEGER, attempts INTEGER DEFAULT 0, due INTEGER DEFAULT 0);
        """)
        yield db


def enqueue(db, subject, body, now):
    db.execute("INSERT INTO mail(subject,body,created) VALUES (?,?,?)", (subject, body, now))


def incident(db, source):
    # A short outage may start and recover between two exports.
    db.execute("""INSERT INTO incidents VALUES (?,1)
                  ON CONFLICT(source) DO UPDATE SET serial=serial+1""", (source,))


def report(db, source, problems, now, immediate=(), auth=None):
    """Network failures need two observations. Slow app traffic and host issues already have a time window."""
    with db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT previous,active,healthy,checked FROM checks WHERE source=?", (source,)).fetchone()
        previous, active, healthy = set(), set(), 0
        if row:
            previous, active, healthy = set(json.loads(row[0])), set(json.loads(row[1])), row[2]
            if now - row[3] > 120:
                previous.clear()
        elif source == "host" and LEGACY.exists():
            active = set(LEGACY.read_text().splitlines()) - {""}
        problems = set(problems) - {""}
        current = problems if source == "host" else problems & (previous | active | set(immediate))
        if auth is not None:
            db.execute("INSERT OR REPLACE INTO auth_history VALUES(?,?,?)", (now, auth["paeonia"], auth["tidex"]))
            db.execute("DELETE FROM auth_history WHERE stamp < ?", (now - 900,))
        if current - active:
            incident(db, source)
        for label, changes in (("PROBLEM", current - active), ("recovered", active - current)):
            if changes:
                enqueue(db, f"[down-south] {source} watchdog {label}", "\n".join(sorted(changes)), now)
        db.execute("INSERT OR REPLACE INTO checks VALUES(?,?,?,?,?)", (
            source, now, healthy if problems else now, json.dumps(sorted(problems)), json.dumps(sorted(current))))
    return current


def smtp(subject, body, created, number):
    env = os.environ
    port = int(env["SMTP_PORT"])
    context = ssl.create_default_context()
    message = email.message.EmailMessage()
    message["Subject"] = " ".join(subject.splitlines())[:220]
    message["From"], message["To"] = env["ALERT_FROM"], env["ALERT_TO"]
    message["Date"] = email.utils.formatdate(created)
    message["Message-ID"] = f"<backend-watchdog-{created}-{number}@down-south>"
    message.set_content(body)
    args = (env["SMTP_HOST"], port)
    with (smtplib.SMTP_SSL(*args, timeout=8, context=context) if port == 465
          else smtplib.SMTP(*args, timeout=8)) as server:
        if port != 465:
            server.starttls(context=context)
        server.login(env["SMTP_USER"], env["SMTP_PASS"])
        if server.send_message(message):
            raise RuntimeError("SMTP rejected recipients")


def flush(db, now, deliver=smtp):
    # A timeout or restart may leave a previously accepted message queued. Preserve its Message-ID.
    for _ in range(12):
        row = db.execute("SELECT id,subject,body,created,attempts,due FROM mail ORDER BY id LIMIT 1").fetchone()
        if not row or row[5] > now:
            return
        number, subject, body, created, attempts, _ = row
        delay = min(900, 30 * 2 ** min(attempts, 5))
        with db:
            db.execute("UPDATE mail SET attempts=attempts+1,due=? WHERE id=?", (now + delay, number))
        try:
            deliver(subject, body, created, number)
        except Exception as error:
            print(f"Mail {number} retained after {type(error).__name__}, retry in {delay}s", file=sys.stderr)
            return
        with db:
            db.execute("DELETE FROM mail WHERE id=?", (number,))


def main():
    os.umask(0o077)
    now = int(time.time())
    with database() as db:
        if sys.argv[1:] == ["flush"]:
            with (ROOT / "sender.lock").open("a") as lock:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                flush(db, now)
        elif sys.argv[1:] == ["host"]:
            report(db, "host", sys.stdin.read().splitlines(), now)
        elif sys.argv[1:2] == ["enqueue"] and len(sys.argv) == 3:
            with db:
                enqueue(db, sys.argv[2], sys.stdin.read(), now)
                incident(db, "operations")
        else:
            raise SystemExit("Expected host, enqueue SUBJECT or flush")


if __name__ == "__main__":
    main()
