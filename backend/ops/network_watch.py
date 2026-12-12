#!/usr/bin/env python3
"""Probe from the namespaces that make the outbound calls."""
from concurrent.futures import ThreadPoolExecutor
import datetime as dt
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time

import watchdog_alerts as alerts

APPS = {"tidex": "tidex-convex-backend-1", "paeonia": "convex-backend-1"}
RESOURCES = {"discovery": "/.well-known/openid-configuration", "keys": "/.well-known/jwks.json"}
TIMES = "dns=%{time_namelookup} connect=%{time_connect} tls=%{time_appconnect} first=%{time_starttransfer} total=%{time_total}"
FORMAT = "\n%{response_code} " + TIMES
SLOW = re.compile(rb'"POST /api/(?:query|mutation) HTTP/[^"]+" (\d{3}) .* ([0-9.]+)ms(?:\s|$)')


def valid(app, kind, code, data, now):
    if code != "200":
        return False
    if kind in ("tunnel", "r2"):
        return True
    obj = json.loads(data)
    issuer = f"https://clerk.{app}.no"
    if kind == "keys":
        return any(k.get("kty") == "RSA" and k.get("kid") and k.get("n") and k.get("e")
                   for k in obj["keys"])
    if kind == "discovery":
        return obj["issuer"] == issuer and obj["jwks_uri"] == issuer + RESOURCES["keys"]
    if kind == "status":
        return (-60 <= now - obj["time"] <= 210
                and isinstance(obj["events"], list) and isinstance(obj["services"], list)
                and len(obj["services"]) == (5 if app == "tidex" else 4)
                and any(service.get("sync") is True and service.get("state") in (0, 1)
                        and -60 <= now - service["last"] <= 210 for service in obj["services"]))
    beats = obj["heartbeatList"]
    return bool(beats) and all(-60 <= now - max(
        dt.datetime.fromisoformat(item["time"]).replace(tzinfo=dt.timezone.utc).timestamp()
        for item in entries) <= 240 for entries in beats.values())


def probe(app, kind, family):
    label = f"{app} {kind} IPv{family}"
    args = ["curl", "-sS", f"-{family}", "--connect-timeout", "3", "--max-time", "5",
            "--max-filesize", "524288", "-w", FORMAT]
    if kind == "tunnel":
        # The two local ports represent separate edge transports. Both metrics listeners are loopback IPv4.
        args[2] = "-4"
        args.extend(["--noproxy", "*", f"http://127.0.0.1:2024{family}/ready"])
    elif kind == "status":
        args.append(f"https://status.{app}.no/availability.json")
    elif kind == "kuma":
        args.append(f"https://status.{app}.no/api/status-page/heartbeat/{app}")
    else:
        if kind == "r2":
            # Sign HeadBucket with the live app identity. Keep credentials out of argv and logs.
            sign = r"""
                printf 'user = "%s:%s"\n' "$AWS_ACCESS_KEY_ID" "$AWS_SECRET_ACCESS_KEY" |
                "$@" --aws-sigv4 "aws:amz:${AWS_REGION}:s3" -K - --head --output /dev/null \
                    "${S3_ENDPOINT_URL%/}/${S3_STORAGE_FILES_BUCKET}"
            """
            args = ["sh", "-ec", sign, "sh", *args]
        else:
            args.append(f"https://clerk.{app}.no{RESOURCES[kind]}")
        args = ["docker", "exec", APPS[app], *args]
    try:
        out = subprocess.run(args, capture_output=True, timeout=9)
        body, _, trailer = out.stdout.rpartition(b"\n")
        if not re.fullmatch(rb"\d{3}(?: [a-z]+=[0-9.]+){5}", trailer):
            print(f"{label} exec failure, exit={out.returncode}")
            return label
        code, metrics = trailer.decode().split(" ", 1)
        elapsed = float(metrics.split("total=")[1])
        passed = not out.returncode and valid(app, kind, code, body, time.time())
        print(f"{label} exit={out.returncode} http={code} {metrics} valid={passed}")
        if not passed or elapsed >= 3:
            return label
    except (ValueError, KeyError, TypeError, AttributeError, OSError, subprocess.TimeoutExpired) as error:
        print(f"{label} {type(error).__name__}")
        return label


def count_slow(lines):
    return sum(1 for line in lines if (match := SLOW.search(line)) and float(match[2]) >= 10000)


def latency(app):
    try:
        out = subprocess.run(["journalctl", "-q", "--no-pager", "-o", "cat",
                              "--since", "100 seconds ago", "CONTAINER_NAME=" + APPS[app],
                              "--grep", "POST /api/(query|mutation) "], capture_output=True, timeout=6)
        if out.returncode == 0 or (out.returncode == 1 and not out.stdout and not out.stderr):
            count = count_slow(out.stdout.splitlines())
            print(f"{app} slow queries and mutations over 100 seconds: {count}")
            if count >= 2:
                return f"{app} repeated query or mutation latency of 10s or more"
            return
    except (OSError, subprocess.TimeoutExpired):
        pass
    return f"{app} request journal unavailable"


def signed_in(app):
    label = f"{app} signed-in query and subscription"
    script = Path(__file__).with_name("signed_in_probe.py")
    start = time.monotonic()
    try:
        # GNU timeout also terminates the unprivileged SDK subprocess if the deadline elapses.
        status = subprocess.run(["/usr/bin/timeout", "-k", "2", "17", sys.executable, str(script), app, "check"],
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=22).returncode
    except (OSError, subprocess.TimeoutExpired):
        status = -1
    print(f"{label} exit={status} total={time.monotonic() - start:.3f} valid={status == 0}")
    if status:
        return label


def check():
    problems, immediate = set(), set()
    with ThreadPoolExecutor(max_workers=10) as pool:
        work = [pool.submit(signed_in, app) for app in APPS]
        work.extend(pool.submit(probe, app, kind, family) for app in APPS for family in (4, 6)
                    for kind in [*RESOURCES, "kuma", "status", *(["r2"] if app == "paeonia" else [])])
        work.extend(pool.submit(probe, "origin", "tunnel", family) for family in (4, 6))
        traffic = [pool.submit(latency, app) for app in APPS]
        for job in work:
            if problem := job.result():
                problems.add(problem)
        for job in traffic:
            if problem := job.result():
                problems.add(problem)
                if "repeated" in problem:
                    immediate.add(problem)
    return problems, immediate


def main():
    os.umask(0o077)
    problems, immediate = check()
    if sys.argv[1:] == ["--dry-run"]:
        return int(bool(problems))
    with alerts.database() as db:
        auth = {app: f"{app} signed-in query and subscription" not in problems for app in APPS}
        active = alerts.report(db, "network", problems, int(time.time()), immediate, auth=auth)
    if problems:
        print("Unhealthy:", ", ".join(sorted(problems)))
    return int(bool(active))


if __name__ == "__main__":
    sys.exit(main())
