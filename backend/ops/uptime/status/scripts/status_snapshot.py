"""Publish only public check counts, timings and incident notices. No raw probe messages."""
from datetime import datetime, timezone
from email.utils import formatdate
import html
from http.client import HTTPException
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import time
import urllib.request
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
PRODUCTS = {s["slug"]: s for s in json.loads((ROOT / "services.json").read_text())
            if s["slug"] in {"tidex", "paeonia"}}
OUTPUT = ROOT / "assets/status"
INCIDENTS = ROOT / "data/notices/updates.sqlite"
AUTH = ROOT / "data/public-auth/auth-history.sqlite"
WINDOWS = (("24h", "minutely", 60, 30, 48), ("7d", "hourly", 3600, 3, 56),
           ("30d", "hourly", 3600, 12, 60), ("90d", "daily", 86400, 1, 90))


def utc(date):
    return int(datetime.fromisoformat(date).replace(tzinfo=timezone.utc).timestamp())


def save(path, contents):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o755)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(contents)
    os.chmod(f.name, 0o644)
    os.replace(f.name, path)


def windows(now):
    for label, source, unit, size, count in WINDOWS:
        end = (now // unit + 1) * unit
        width = size * unit
        yield label, source, end - width * count, width, [None] * count


def signed_in(path, slug, now):
    """These checks have no measured latency. Never mix them with the general Clerk probes."""
    ranges = empty_ranges(now)
    service = {"en": "Signed-in sync", "nb": "Innlogget synkronisering",
               "last": 0, "state": None, "ping": None, "sync": True, "ranges": ranges}
    try:
        db = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=1)
        try:
            db.execute("BEGIN")
            for window in ranges.values():
                start, width = window["start"], window["width"]
                rows = db.execute("""SELECT (stamp - ?) / ?, sum(ok), count(*) - sum(ok)
                                     FROM samples WHERE app=? AND stamp BETWEEN ? AND ?
                                     AND ok IN (0,1) GROUP BY 1""", (start, width, slug, start, now))
                for index, up, down in rows:
                    window["bins"][index] = [up, down, None]
            latest = db.execute("""SELECT stamp,ok FROM samples WHERE app=? AND stamp BETWEEN ? AND ?
                                   AND ok IN (0,1) ORDER BY stamp DESC LIMIT 1""",
                                (slug, ranges["90d"]["start"], now)).fetchone()
        finally:
            db.close()
        if latest:
            stamp, state = latest
            service.update(last=stamp, state=state if now - stamp <= 210 else None)
    except (sqlite3.Error, ValueError, OSError) as error:
        print(f"{slug} missing signed-in samples ({type(error).__name__})")
    return service


def history(db, monitor, now):
    """Kuma retains one day of minutes, 30 days of hours and longer daily totals."""
    result = {}
    for label, source, start, width, bins in windows(now):
        end = start + width * len(bins)
        rows = db.execute(f"""SELECT (timestamp - ?) / ?, sum(up), sum(down),
                                     sum(ping*up)/nullif(sum(iif(ping is null,0,up)),0)
                              FROM stat_{source}
                              WHERE monitor_id=? AND timestamp>=? AND timestamp<?
                              GROUP BY 1""", (start, width, monitor, start, end))
        for index, up, down, latency in rows:
            if up + down:
                bins[index] = [up, down, round(latency) if latency is not None else None]
        result[label] = {"start": start, "width": width, "bins": bins}
    return result


def services(db, product, now):
    checks = {item["name"]: item for item in product["checks"]}
    rows = db.execute("""SELECT m.id,m.name FROM status_page s JOIN "group" g ON g.status_page_id=s.id
                         JOIN monitor_group mg ON mg.group_id=g.id JOIN monitor m ON m.id=mg.monitor_id
                         WHERE s.slug=? AND s.published=1 AND s.password IS NULL AND g.public=1
                               AND g.active=1 AND m.active=1 ORDER BY g.weight,mg.weight""", (product["slug"],))
    data = []
    for mid, name in rows:
        if name not in checks:
            continue
        beat = db.execute("SELECT time,status,ping FROM heartbeat WHERE monitor_id=? ORDER BY time DESC LIMIT 1",
                          (mid,)).fetchone()
        last, state, ping = beat or (None, None, None)
        data.append({"en": name, "nb": checks[name]["name_nb"], "last": utc(last) if last else 0,
                     "state": state, "ping": ping, "ranges": history(db, mid, now)})
    if len(data) != len(checks):
        raise ValueError(f"Verify published monitors for {product['slug']}")
    return data


def notices(path, slug):
    if not path.exists():
        return []
    db = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    result = {}
    try:
        for record, incident, title, stage, message, stamp in db.execute(
                "SELECT id,incident,title,stage,message,stamp FROM updates WHERE product=? ORDER BY id DESC", (slug,)):
            event = result.setdefault(incident, {"id": incident, "title": title, "items": []})
            event["items"].append({"stage": stage, "body": message, "time": stamp, "record": record})
    finally:
        db.close()
    return list(result.values())


def kuma_notices(slug):
    """Keep notices published from the existing private Kuma dashboard visible, too."""
    def read(path):
        with urllib.request.urlopen("http://127.0.0.1:3001/api/status-page/" + slug + path, timeout=3) as response:
            return json.load(response)
    page = read("")
    records = {e["id"]: e for e in read("/incident-history")["incidents"]}
    records.update({e["id"]: e for e in page["incidents"]})
    events = []
    for e in records.values():
        events.append({"id": f'kuma-{e["id"]}', "title": e["title"], "items": [{
            "stage": "investigating" if e["active"] else "resolved", "body": e["content"],
            "time": utc(e["lastUpdatedDate"] or e["createdDate"])}]})
    for m in page["maintenanceList"]:
        events.append({"id": f'maintenance-{m["id"]}', "title": m["title"], "items": [{
            "stage": "maintenance", "body": m.get("description", ""), "time": None}]})
    return events


def rss(product, events):
    url = "https://" + product["domain"] + "/"
    root = ET.Element("rss", version="2.0")
    channel = ET.SubElement(root, "channel")
    ET.SubElement(channel, "title").text = product["name"] + " status"
    ET.SubElement(channel, "link").text = url
    ET.SubElement(channel, "description").text = product["description"]
    entries = [(event, item) for event in events for item in event["items"]]
    entries.sort(key=lambda pair: (pair[1]["time"] or 0, pair[1].get("record", 0)), reverse=True)
    for event, item in entries[:100]:
        entry = ET.SubElement(channel, "item")
        ET.SubElement(entry, "title").text = item["stage"].capitalize() + " · " + event["title"]
        href = url + "#incident-" + event["id"]
        ET.SubElement(entry, "link").text = href
        key = item.get("record", item["time"])
        ET.SubElement(entry, "guid", isPermaLink="false").text = href + "-" + str(key)
        if item["time"]:
            ET.SubElement(entry, "pubDate").text = formatdate(item["time"], usegmt=True)
        ET.SubElement(entry, "description").text = html.escape(item["body"])
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def collect(product, now):
    db = sqlite3.connect(f"file:{ROOT}/data/kuma/kuma.db?mode=ro", uri=True)
    try:
        db.execute("BEGIN")
        return services(db, product, now)
    finally:
        db.close()


def empty_ranges(now):
    return {label: {"start": start, "width": width, "bins": bins}
            for label, _, start, width, bins in windows(now)}


def missing(product, now):
    ranges = empty_ranges(now)
    return [{"en": check["name"], "nb": check["name_nb"], "last": 0,
             "state": None, "ping": None, "ranges": ranges} for check in product["checks"]]


def publish(slug):
    product = PRODUCTS[slug]
    now = int(time.time())
    path = OUTPUT / slug / "data.json"
    events = notices(INCIDENTS, slug)
    try:
        prior = json.loads(path.read_bytes())
    except (OSError, ValueError):
        prior = {}

    # The incident desk must work when the monitoring system itself is down.
    try:
        data = collect(product, now)
        stamp = now
        fresh = True
    except (sqlite3.Error, ValueError, OSError) as error:
        print(f"{slug} missing check data ({type(error).__name__})")
        stamp = prior.get("time", 0)
        fresh = False
        data = [s for s in prior.get("services", []) if not s.get("sync")] or missing(product, now)
        for item in data:
            item.update(state=None, ping=None)

    data.append(signed_in(AUTH, slug, now))
    try:
        events.extend(kuma_notices(slug))
    except (OSError, ValueError, KeyError, TypeError, HTTPException) as error:
        print(f"{slug} missing Kuma notices ({type(error).__name__})")
        events.extend(e for e in prior.get("events", []) if e["id"].startswith(("kuma-", "maintenance-")))

    events.sort(key=lambda event: event["items"][0]["time"] or now, reverse=True)
    snapshot = {"time": stamp, "services": data, "events": events}
    save(OUTPUT / slug / "feed.xml", rss(product, events))
    save(path, json.dumps(snapshot, separators=(",", ":")).encode())
    return fresh


if __name__ == "__main__":
    import sys
    errors = []
    for slug in PRODUCTS:
        try:
            if not publish(slug):
                errors.append(f"{slug} (missing checks)")
        except Exception as error:
            errors.append(f"{slug} ({type(error).__name__})")
    if errors:
        sys.exit("Snapshot failed for " + ", ".join(errors))
