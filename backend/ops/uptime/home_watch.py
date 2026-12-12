#!/usr/bin/env python3
"""Check the public apps and the private server heartbeat from the existing home relay."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import sys
import time
import uuid

import httpx

PUBLIC = {
    "Tidex web app": "app.tidex.no/",
    "Tidex launch settings": "tidex.no/app-config.json",
    "Paeonia relay": "relay.paeonia.no/status",
    "Paeonia map": "relay.paeonia.no/map/styles/dark",
}
for app in ("tidex", "paeonia"):
    PUBLIC[app.capitalize() + " sign-in"] = f"clerk.{app}.no/.well-known/openid-configuration"
    PUBLIC[app.capitalize() + " keys"] = f"clerk.{app}.no/.well-known/jwks.json"
LOCAL = "http://127.0.0.1:8091"
STATE = Path("/state/network-watch.json")
DRILL = "Status page drill"


def drill_failed():
    socket = STATE.parent / "status-drill.sock"
    if not socket.is_socket():
        return False
    try:
        with httpx.Client(transport=httpx.HTTPTransport(uds=str(socket)), timeout=2) as client:
            return client.get("http://localhost/health").status_code == 503
    except httpx.HTTPError:
        return False


def validate(path, response):
    if response.status_code != 200:
        return False
    if path == "app.tidex.no/":
        return b'id="root"' in response.content and b'<script' in response.content
    data = response.json()
    if path.endswith("openid-configuration"):
        issuer = "https://" + path.split("/")[0]
        return data.get("issuer") == issuer and data.get("jwks_uri") == issuer + "/.well-known/jwks.json"
    if path.endswith("jwks.json"):
        return any(k.get("kty") == "RSA" and k.get("kid") and k.get("n") and k.get("e") for k in data["keys"])
    if path.endswith("app-config.json"):
        return bool(data.get("minimumVersion")) and "maintenance" in data
    if path.endswith("/styles/dark"):
        return bool(data.get("layers")) and bool(data.get("sources"))
    return isinstance(data, dict)


def public(label):
    path = PUBLIC[label]
    try:
        response = httpx.get("https://" + path, timeout=6, headers={"User-Agent": "Uptime network monitor"})
        if validate(path, response) and response.elapsed.total_seconds() < 5:
            return None
    except (httpx.HTTPError, TypeError, KeyError, AttributeError, ValueError):
        pass
    return label


def private(health, now):
    problems = set()
    if not health.get("ok"):
        problems.add("home alert delivery or recipient refresh")
    pulse = health.get("watchdog") or {}
    for source, limit in (("host", 660), ("network", 180)):
        item = pulse.get(source) or {}
        if not -60 <= now - item.get("checked", 0) <= limit:
            problems.add(f"missing {source} heartbeat")
        elif item.get("active"):
            problems.add(f"server {source} checks")
    oldest = pulse.get("mail_since")
    if oldest and now - oldest >= 120:
        problems.add("server alert mail delivery")
    return problems


def send(event):
    token = Path("/run/secrets/notify_token").read_text().strip()
    response = httpx.post(LOCAL + "/notify", json=event, timeout=8,
                          headers={"Authorization": "Bearer " + token})
    response.raise_for_status()


def save(state):
    temp = STATE.with_suffix(".tmp")
    temp.write_text(json.dumps(state))
    temp.replace(STATE)


def observe(problems, now, available, counters=None, sync=None):
    state = json.loads(STATE.read_text()) if STATE.exists() else {}
    active = set(state.get("active", []))
    previous = set(state.get("previous", [])) if now - state.get("time", 0) <= 120 else set()
    # A server alert is already confirmed over multiple samples.
    confirmed = {p for p in problems if p.startswith("server ") or p.startswith("missing ")}
    current = problems & (previous | active | confirmed)
    # A missing sample cannot establish that the previous incident recovered.
    if "home relay unavailable" in problems:
        current.update(p for p in active if p.startswith(("server ", "missing ", "home alert ")))
    for source in ("host", "network"):
        if f"missing {source} heartbeat" in problems:
            current.update(active & {f"server {source} checks", "server alert mail delivery"})
    pending = state.get("pending", [])
    for title, labels in (("Network problem", current - active), ("Network recovered", active - current)):
        labels.discard(DRILL)
        if labels:
            pending.append({"id": str(uuid.uuid4()), "thread": "uptime-network",
                            "title": title, "body": ", ".join(sorted(labels))})
    state = {"previous": sorted(problems), "active": sorted(current), "pending": pending, "time": now}
    state["incidents"] = counters if counters is not None else state.get("incidents", {})
    state["sync"] = sync if sync is not None else state.get("sync", [])
    save(state)
    while available and pending:
        send(pending[0])
        pending.pop(0)
        save(state)


def main():
    os.umask(0o077)
    with ThreadPoolExecutor(max_workers=8) as pool:
        problems = set(filter(None, pool.map(public, PUBLIC)))
    available = False
    counters = sync = None
    try:
        health = httpx.get(LOCAL + "/health", timeout=12).raise_for_status().json()
        problems.update(private(health, time.time()))
        counters = (health.get("watchdog") or {}).get("incidents")
        sync = (health.get("watchdog") or {}).get("sync")
        available = health.get("device_count", 0) > 0
    except (httpx.HTTPError, TypeError, AttributeError, ValueError):
        problems.add("home relay unavailable")
    if drill_failed():
        problems.add(DRILL)
    print(f"{len(PUBLIC)} public probes and private heartbeat. Problems: {sorted(problems)}")
    if sys.argv[1:] != ["--dry-run"]:
        observe(problems, time.time(), available, counters, sync)
    return int(bool(problems - {DRILL}))


if __name__ == "__main__":
    sys.exit(main())
