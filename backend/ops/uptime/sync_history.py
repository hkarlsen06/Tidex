#!/usr/bin/env python3
"""Expose only time and pass/fail per service to the status page generator."""
import json
import os
from pathlib import Path
import sqlite3
import time

ROOT = Path("/srv/uptime/data")


def record(path, samples, now):
    with sqlite3.connect(path, timeout=3) as db:
        db.execute("""CREATE TABLE IF NOT EXISTS samples(
            app TEXT, stamp INTEGER, ok INTEGER, PRIMARY KEY(app,stamp))""")
        for sample in samples:
            if not (isinstance(sample, list) and len(sample) == 3 and all(type(n) is int for n in sample)):
                continue
            stamp, paeonia, tidex = sample
            if not now - 900 <= stamp <= now + 60 or paeonia not in (0, 1) or tidex not in (0, 1):
                continue
            db.executemany("INSERT OR IGNORE INTO samples VALUES(?,?,?)",
                           [("paeonia", stamp, paeonia), ("tidex", stamp, tidex)])
        for app in ("paeonia", "tidex"):
            db.execute("DELETE FROM samples WHERE app=? AND stamp<?", (app, now - 90 * 86400))
    db.close()


if __name__ == "__main__":
    os.umask(0o022)
    state = json.loads((ROOT / "relay/network-watch.json").read_bytes())
    record(ROOT / "public-auth/auth-history.sqlite", state.get("sync", []), time.time())
