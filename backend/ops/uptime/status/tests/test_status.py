"""All incident writes use a disposable database and a private test socket."""
import http.client
import json
from pathlib import Path
import socket
from socketserver import UnixStreamServer
import sqlite3
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "operator"))
import publish
import announce
import status_snapshot as snapshot


class Publishing(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.db = Path(directory.name) / "updates.sqlite"
        publish.create(self.db)
        self.item = dict(product="tidex", id="df63ee0a-9a95-4683-afe1-296758faf041", title="Test & XML",
                         stage="investigating", message="<script>untrusted</script>", version=0)

    def test_incident(self):
        publish.append(self.db, self.item)
        for change in [{}, dict(version=1, product="paeonia"), dict(version=1, stage="other"), dict(version=1, message="")]:
            with self.assertRaises(ValueError):
                publish.append(self.db, self.item | change)
        for i, stage in enumerate(["identified", "monitoring", "resolved"], 1):
            publish.append(self.db, self.item | dict(version=i, stage=stage))
        with self.assertRaises(ValueError):
            publish.append(self.db, self.item | dict(version=4))
        events = snapshot.notices(self.db, "tidex")
        self.assertEqual(snapshot.notices(self.db, "paeonia"), [])
        self.assertEqual([i["stage"] for i in events[0]["items"]], ["resolved", "monitoring", "identified", "investigating"])
        feed = ET.fromstring(snapshot.rss(snapshot.PRODUCTS["tidex"], events))
        self.assertIn("&lt;script&gt;", feed.findtext("channel/item/description"))
        entries = feed.findall("channel/item")
        self.assertEqual(len(entries), 4)
        self.assertEqual(len({entry.findtext("guid") for entry in entries}), 4)
        self.assertIn("Resolved", entries[0].findtext("title"))

    def test_drill_announcements_are_separate_and_safe_to_retry(self):
        test = dict(id="123456789abc", checks=["Status page drill"])
        real = dict(id="abcdef123456", checks=["Tidex web app"])
        for slug in ("tidex", "paeonia"):
            for stage in ("investigating", "identified", "monitoring", "resolved"):
                for retry in range(2):
                    link = announce.write(self.db, test, slug, stage, "Service check", stage)
            incident, = snapshot.notices(self.db, slug)
            self.assertEqual(link, f"https://status.{slug}.no/#incident-" + incident["id"])
            self.assertEqual(incident["title"], "[TEST] Service check")
            self.assertEqual(len(incident["items"]), 4)
            self.assertTrue(all(i["body"].startswith("[TEST] ") for i in incident["items"]))
        with self.assertRaises(ValueError):
            announce.write(self.db, real, "paeonia", "investigating", None, "Update", incident["id"])
        with self.assertRaises(ValueError):
            announce.write(self.db, real, "tidex", "investigating", "[TEST] No", "Text")
        first = announce.write(self.db, real, "tidex", "investigating", "Web app", "Checking")
        uid = first.split("#incident-")[1]
        with self.assertRaises(ValueError):
            announce.write(self.db, test, "tidex", "identified", None, "Update", uid)
        self.assertEqual(announce.write(self.db, real, "tidex", "monitoring", None, "Fixed", uid), first)
        self.assertEqual(announce.write(self.db, real, "tidex", "investigating", "Web app", "Checking"), first)
        self.assertEqual(snapshot.notices(self.db, "tidex")[0]["items"][0]["stage"], "monitoring")

    def test_publish_without_kuma(self):
        publish.append(self.db, self.item)
        native = {"id":"kuma-18","title":"An earlier notice",
                  "items":[{"stage":"resolved","body":"Fixed","time":15}]}
        root = self.db.parent / "public"
        path = root / "tidex/data.json"
        checks = snapshot.missing(snapshot.PRODUCTS["tidex"], 120)
        checks[0].update(last=115,state=1)
        with patch.object(snapshot, "INCIDENTS", self.db), patch.object(snapshot, "OUTPUT", root), \
                patch.object(snapshot, "AUTH", self.db.with_name("absent.sqlite")), \
                patch.object(snapshot, "collect", side_effect=sqlite3.OperationalError()), \
                patch.object(snapshot, "kuma_notices", side_effect=TimeoutError()):
            self.assertFalse(snapshot.publish("tidex"))
            self.assertEqual(json.loads(path.read_text())["time"], 0)
            snapshot.save(path, json.dumps({"time":120,"events":[native],"services":checks}).encode())
            self.assertFalse(snapshot.publish("tidex"))
            result = json.loads(path.read_text())
            self.assertEqual(result["time"], 120)
            self.assertEqual(result["services"][0]["last"], 115)
            self.assertIsNone(result["services"][0]["state"])
            self.assertEqual([e["id"] for e in result["events"]], [self.item["id"], "kuma-18"])
            feed = ET.parse(path.with_name("feed.xml"))
            self.assertEqual(len(feed.findall("channel/item")), 2)

    def test_owner_only(self):
        name = str(self.db.with_suffix(".sock"))
        with UnixStreamServer(name, publish.Handler) as server, patch.object(publish, "INCIDENTS", self.db):
            server.owner = "test@example.com"
            server.host = "editor.invalid:8445"
            threading.Thread(target=server.serve_forever, daemon=True).start()
            try:
                def call(method="GET", owner=server.owner, origin="https://editor.invalid:8445", host=server.host):
                    conn = http.client.HTTPConnection(host)
                    conn.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
                    conn.sock.connect(name)
                    headers = {"Host":"localhost", "X-Forwarded-Host":host, "Tailscale-User-Login":owner, "Origin":origin, "Content-Type":"application/json"}
                    body = json.dumps(self.item) if method == "POST" and origin == "https://" + host else None
                    conn.request(method, "/api", body, headers)
                    res = conn.getresponse()
                    res.read()
                    conn.close()
                    return res.status
                self.assertEqual(call(owner=""), 403)
                self.assertEqual(call(owner="someone-else@example.com"), 403)
                self.assertEqual(call(host="public.invalid"), 403)
                self.assertEqual(call("POST", origin="https://fake.invalid"), 403)
                self.assertEqual(call(), 200)
                self.assertEqual(call("POST"), 201)
                self.assertEqual(call("POST"), 400)
            finally:
                server.shutdown()

    def test_auth_samples_have_no_fake_history_or_latency(self):
        source = self.db.with_name("public.sqlite")
        now = 200 * 86400 + 300
        missing = snapshot.signed_in(source, "tidex", now)
        self.assertIsNone(missing["state"])
        self.assertFalse(source.exists())
        with sqlite3.connect(source) as db:
            db.execute("CREATE TABLE samples(app TEXT, stamp INTEGER, ok INTEGER, PRIMARY KEY(app,stamp))")
            db.executemany("INSERT INTO samples VALUES (?,?,?)", [
                ("tidex", now-45, 0), ("tidex", now, 1), ("paeonia", now, 0), ("tidex", now+90, 0)])
        row = snapshot.signed_in(source, "tidex", now)
        self.assertEqual(row["state"], 1)
        self.assertEqual(row["last"], now)
        self.assertIsNone(row["ping"])
        for window in row["ranges"].values():
            self.assertEqual(window["bins"][-1], [1, 1, None])
            self.assertTrue(all(slot is None for slot in window["bins"][:-1]))
        self.assertEqual(snapshot.signed_in(source, "paeonia", now)["state"], 0)
        self.assertIsNone(snapshot.signed_in(source, "tidex", now+360)["state"])

    def test_missing_dates_and_short_failure(self):
        db = sqlite3.connect(":memory:")
        for table in ("minutely", "hourly", "daily"):
            db.execute(f"CREATE TABLE stat_{table}(monitor_id INT, timestamp INT, up INT, down INT, ping REAL)")
        db.execute("INSERT INTO stat_hourly VALUES (1,0,59,1,120), (1,3600,60,0,40), (2,0,0,60,NULL)")
        result = snapshot.history(db, 1, 3600)
        self.assertEqual(result["7d"]["bins"][-1], [119, 1, 80])
        self.assertEqual(result["30d"]["bins"][-1], [119, 1, 80])
        self.assertTrue(all(b is None for b in result["90d"]["bins"]))
        self.assertEqual([len(w["bins"]) for w in result.values()], [48, 56, 60, 90])


if __name__ == "__main__":
    unittest.main()
