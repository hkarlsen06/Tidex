import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

import investigate as app


class Investigations(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        for name in ("STATE", "ROOT"):
            change = patch.object(app, name, self.root)
            change.start()
            self.addCleanup(change.stop)

    def test_group_once_then_rearm_after_recovery(self):
        errors = {"Tidex sign-in", "Paeonia keys"}
        with patch.object(app, "dispatch", return_value={"threadId": "started"}) as send:
            app.update(errors, 1000)
            app.update(errors, 1020)
            app.update(errors, 1050)
            self.assertEqual(send.call_count, 1)
            self.assertEqual(send.call_args.args[0]["checks"], sorted(errors))
            app.update(set(), 1070)
            app.update(errors, 1090)
            self.assertEqual(send.call_count, 2)

    def test_drill_never_changes_the_real_investigation(self):
        with patch.object(app, "cli", side_effect=[[], {"threadId": "a"}, [], {"threadId": "b"}]) as run:
            for i in range(3):
                app.update({app.DRILL, "Tidex sign-in"}, 1000 + i)
        real, drill = [c.args[-1] for c in run.call_args_list if c.args[0] == "start"]
        self.assertIn("Tidex sign-in", real)
        self.assertIn("announce.py", real)
        for prompt in (real, drill):
            self.assertIn("titles and updates in English only", prompt)
        self.assertNotIn("status-drill", real)
        self.assertIn("status-drill.fault", drill)
        self.assertNotIn("ssh down-south", drill)

    def test_lost_reply_recovers_original_thread_without_replay(self):
        with patch.object(app, "cli", side_effect=[[], TimeoutError()]) as run:
            with self.assertRaises(TimeoutError):
                app.update({"server host checks"}, 1200)
            args = run.call_args.args
            self.assertEqual(args[:5], ("start", "--provider", "codex", "--model", "gpt-6.3-astra"))
            title = args[6]
        with patch.object(app, "cli", return_value=[{"title": title, "threadId": "old"}]) as run:
            app.update(set(), 1220)
            self.assertEqual(run.call_count, 1)
            self.assertEqual(run.call_args.args[0], "list")
        self.assertEqual(json.loads((self.root / "events.json").read_text())["pending"], [])

    def test_new_fault_during_outage_and_between_samples(self):
        with patch.object(app, "dispatch", return_value={"threadId": "started"}) as send:
            for i, count in enumerate([1, 1, 2, 2, 3]):
                app.update({"server network checks"} if i < 4 else set(), 1000 + i, {"network": count})
            self.assertEqual(send.call_count, 3)

    def test_only_fixed_categories_and_confirmed_failures(self):
        (self.root / "relay").mkdir()
        (self.root / "kuma").mkdir()
        (self.root / "relay/network-watch.json").write_text(json.dumps(
            {"time": 1000, "active": ["Tidex web app", "untrusted alert payload"]}))
        with sqlite3.connect(self.root / "kuma/kuma.db") as db:
            db.execute("CREATE TABLE heartbeat (id INTEGER PRIMARY KEY, monitor_id, status, time)")
            for monitor in app.MONITORS:
                db.execute("INSERT INTO heartbeat(monitor_id,status,time) VALUES(?,?,datetime(1000,'unixepoch'))",
                           (monitor, 0 if monitor == 5 else 2))
        self.assertEqual(app.observe(1020)[0], {"Paeonia API", "Tidex web app", "other network check"})
        self.assertEqual(app.observe(1400)[0], {"Kuma data missing or stale", "home network monitor stale"})
