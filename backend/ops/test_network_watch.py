import json
import offsite_watch
from pathlib import Path
import tempfile
import unittest
import watchdog_alerts as alerts
import network_watch as checks


class NetworkWatch(unittest.TestCase):
    def setUp(self):
        old = alerts.ROOT, alerts.LEGACY
        self.temp = tempfile.TemporaryDirectory()
        alerts.ROOT = Path(self.temp.name)
        alerts.LEGACY = alerts.ROOT / "legacy"
        self.addCleanup(self.temp.cleanup)
        self.addCleanup(setattr, alerts, "ROOT", old[0])
        self.addCleanup(setattr, alerts, "LEGACY", old[1])

    def test_mail_survives_recovery_restart_and_backoff(self):
        sent = []
        with alerts.database() as db:
            for t in [1, 46, 91]:
                alerts.report(db, "network", ["IPv4"], t)
            alerts.flush(db, 91, lambda *_: self.fail("SMTP offline"))
            alerts.report(db, "network", [], 136)
            self.assertEqual(db.execute("select count(*) from mail").fetchone()[0], 2)
        with alerts.database() as db:
            alerts.flush(db, 120, lambda *args: sent.append(args))
            self.assertEqual(sent, [])
            alerts.flush(db, 140, lambda *args: sent.append(args))
            alerts.flush(db, 150, lambda *args: sent.append(args))
            self.assertEqual([s[0].split()[-1] for s in sent], ["PROBLEM", "recovered"])

    def test_deduplicates_and_ignores_single_failed_sample(self):
        with alerts.database() as db:
            for t, problems in [(10, ["x"]), (55, []), (100, ["x"]), (300, ["x"])]:
                self.assertFalse(alerts.report(db, "network", problems, t))
            self.assertTrue(alerts.report(db, "network", ["slow"], 350, ["slow"]))
            self.assertEqual(db.execute("select body from mail").fetchall(), [("slow",)])

    def test_no_repeat_for_legacy_problem(self):
        alerts.LEGACY.write_text("ongoing\n")
        with alerts.database() as db:
            alerts.report(db, "host", ["ongoing"], 1)
            self.assertFalse(db.execute("select * from mail").fetchall())

    def test_backup_files_must_be_complete_and_recent(self):
        files = [{"Name": "config-19700101-000001.tar.gz", "Size": 8},
                 {"Name": "export-19700101-000002.zip", "Size": 8}]
        self.assertTrue(offsite_watch.fresh("network", files, 30))
        self.assertFalse(offsite_watch.fresh("paeonia", files, 30))
        files[1]["Name"] = "export-19700101-000001.zip"
        self.assertTrue(offsite_watch.fresh("paeonia", files, 30))
        self.assertFalse(offsite_watch.fresh("paeonia", files, 26 * 3600 + 1))
        files[1]["Size"] = 0
        self.assertFalse(offsite_watch.fresh("tidex-convex", files, 30))

    def test_clerk_and_r2_validation(self):
        self.assertTrue(checks.valid("origin", "tunnel", "200", "", 0))
        self.assertFalse(checks.valid("origin", "tunnel", "503", "", 0))
        self.assertFalse(checks.valid("tidex", "keys", "200", '{"keys":[]}', 0))
        self.assertTrue(checks.valid("tidex", "keys", "200", '{"keys":[{"kid":"a","kty":"RSA","n":"a","e":"a"}]}', 0))
        self.assertFalse(checks.valid("tidex", "discovery", "200", '{"issuer":"other"}', 0))
        self.assertTrue(checks.valid("paeonia", "r2", "200", "", 0))
        self.assertFalse(checks.valid("paeonia", "r2", "403", "", 0))

    def test_incident_counter_survives_recovery_and_only_increments_for_new_faults(self):
        with alerts.database() as db:
            for tick, problems in enumerate([["first"], ["first"], ["first", "second"], []]):
                alerts.report(db, "host", problems, 500 + tick)
            self.assertEqual(dict(db.execute("SELECT * FROM incidents")), {"host": 2})

    def test_published_history_has_a_fresh_snapshot_and_the_right_product(self):
        data = '{"time":1000,"services":[{},{},{},{"sync":true,"last":960,"state":1}],"events":[]}'
        self.assertTrue(checks.valid("paeonia", "status", "200", data, 1100))
        self.assertTrue(checks.valid("paeonia", "status", "200", data.replace('"state":1', '"state":0'), 1100))
        self.assertFalse(checks.valid("paeonia", "status", "200", data, 1171))
        self.assertFalse(checks.valid("tidex", "status", "200", data, 1100))
        self.assertFalse(checks.valid("paeonia", "status", "200", data, 1211))

    def test_kuma_heartbeat_ages_and_latency(self):
        beats = json.dumps({"heartbeatList": {"7": [{"time": "1970-01-01 00:01:00"}]}})
        self.assertTrue(checks.valid("tidex", "kuma", "200", beats, 100))
        self.assertFalse(checks.valid("tidex", "kuma", "200", beats, 400))
        lines = [b'"POST /api/query HTTP/1.1" 499 "-" user 15003ms',
                 b'"POST /api/mutation HTTP/1.1" 200 "-" user 10001.3ms',
                 b'"POST /api/action HTTP/1.1" 200 "-" user 20000ms',
                 b'"POST /api/query HTTP/1.1" 200 "-" user 1.2ms']
        self.assertEqual(checks.count_slow(lines), 2)


if __name__ == "__main__":
    unittest.main()
