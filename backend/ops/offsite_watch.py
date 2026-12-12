#!/usr/bin/env python3
"""Look for a complete set of nonempty backup files with a common UTC stamp."""
from concurrent.futures import ThreadPoolExecutor
import datetime as dt
import json
from pathlib import Path
import re
import subprocess
import time

CONFIG = "config-{}.tar.gz"
CONVEX = (CONFIG, "export-{}.zip")
PROJECTS = {"network": (CONFIG,), "paeonia": CONVEX, "tidex-convex": CONVEX,
            "tidex": (CONFIG, "db-{}.sql.gz", "storage-{}.tar.gz")}
MARKER = Path("/run/backend-watchdog-offsite")


def fresh(project, files, now):
    names = {item["Name"] for item in files if item["Size"] > 0}
    for name in names:
        match = re.fullmatch(r"config-(\d{8}-\d{6})\.tar\.gz", name)
        if not match:
            continue
        stamp = match[1]
        age = now - dt.datetime.strptime(stamp, "%Y%m%d-%H%M%S").replace(tzinfo=dt.timezone.utc).timestamp()
        if 0 <= age < 26 * 3600 and all(pattern.format(stamp) in names for pattern in PROJECTS[project]):
            return True
    return False


def check(project):
    try:
        output = subprocess.run(["rclone", "lsjson", f"r2crypt:{project}/", "--max-depth", "1", "--files-only",
                                 "--no-modtime", "--no-mimetype", "--s3-no-check-bucket",
                                 "--retries", "1", "--low-level-retries", "1"],
                                capture_output=True, timeout=15, check=True)
        if not fresh(project, json.loads(output.stdout), time.time()):
            return f"{project}: no complete encrypted offsite backup from the past 26 hours"
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError):
        return f"{project}: could not verify encrypted offsite backups"


def main():
    now = time.time()
    if MARKER.exists() and 0 <= now - MARKER.stat().st_mtime < 1800:
        return
    with ThreadPoolExecutor(max_workers=3) as pool:
        errors = [error for error in pool.map(check, PROJECTS) if error]
    if errors:
        print(*errors, sep="\n")
        raise SystemExit(1)
    MARKER.touch(mode=0o600)


if __name__ == "__main__":
    main()
