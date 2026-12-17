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
        # Never read live limits. Unreadable limits keep the first lead.
        change = patch.object(app, "usage", return_value={"codex": None, "claudeAgent": None})
        change.start()
        self.addCleanup(change.stop)

    def test_group_once_then_rearm_after_recovery(self):
        errors = {"Tidex sign-in", "Paeonia keys"}
        with patch.object(app, "dispatch", return_value={"threadId": "started"}) as send, \
                patch.object(app, "cli", return_value=self.snapshot("completed")):
            app.update(errors, 1000)
            app.update(errors, 1020)
            app.update(errors, 1050)
            self.assertEqual(send.call_count, 1)
            self.assertEqual(send.call_args.args[0]["checks"], sorted(errors))
            app.update(set(), 1070)
            app.update(errors, 1090)
            self.assertEqual(send.call_count, 2)

    def test_lead_with_most_headroom_starts_and_a_failed_lead_is_replaced(self):
        with patch.object(app, "usage", return_value={"codex": 100, "claudeAgent": 8}), \
                patch.object(app, "cli", side_effect=[[], {"threadId": "started"}, self.snapshot("failed"),
                                                       [], {"threadId": "second"}]) as run:
            app.update({"server network checks"}, 1000)
            app.update({"server network checks", "Tidex keys"}, 1020)
            app.update({"server network checks", "Tidex keys"}, 1040)
        starts = [c.args for c in run.call_args_list if c.args[0] == "start"]
        claude = ("--provider", "claudeAgent", "--model", "claude-opus-5-5")
        self.assertEqual([args[1:5] for args in starts], [claude] * 2)
        self.assertIn("t3_thread_organize", starts[0][-1])
        self.assertIn("checks were Tidex keys, server network checks", starts[1][-1])
        self.assertEqual(app.read_state()["lead"], "second")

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

    def test_stalled_drill_yields_to_production_and_never_replaces_lead(self):
        with patch.object(app, "dispatch", side_effect=[TimeoutError(), {"threadId": "started"},
                                                       {"threadId": "drill"}]) as start:
            with self.assertRaises(TimeoutError):
                app.update({app.DRILL}, 1000)
            app.update({app.DRILL, "Paeonia keys"}, 1020)
            self.assertEqual(start.call_args.args[0]["checks"], ["Paeonia keys"])
            self.assertEqual(app.read_state()["pending"][0]["checks"], [app.DRILL])
            app.update({app.DRILL, "Paeonia keys"}, 1040)
            state = app.read_state()
            self.assertEqual(state["lead"], "started")
            self.assertEqual(len(app.brief(state)["delivered"]), 1)
            self.assertFalse(state["pending"])

    def test_new_fault_during_outage_and_between_samples(self):
        with patch.object(app, "dispatch", return_value={"threadId": "started"}) as start, \
                patch.object(app, "cli", side_effect=[self.snapshot("completed"), {"threadId": "started"},
                                                       self.snapshot("running"), {"threadId": "started"}]) as run:
            for i, count in enumerate([1, 1, 2, 2, 3]):
                app.update({"server network checks"} if i < 4 else set(), 1000 + i, {"network": count})
            self.assertEqual(start.call_count, 1)
            self.assertEqual([c.args[:2] for c in run.call_args_list if c.args[0] == "send"],
                             [("send", "started")] * 2)

    @staticmethod
    def snapshot(status, messages=(), **extra):
        return {"thread": {"threadId": "started", "status": status, **extra}, "messages": messages}

    def test_new_product_and_relapse_join_running_lead_across_restarts(self):
        with patch.object(app, "dispatch", return_value={"threadId": "started"}) as start, \
                patch.object(app, "cli", side_effect=[
                    self.snapshot("running"), {"threadId": "started"}, self.snapshot("running"),
                    self.snapshot("running"), {"threadId": "started"},
                    self.snapshot("completed", pendingBackgroundTasks=[{"kind": "subagent"}]),
                    self.snapshot("completed"),
                ]) as run:
            app.update({"Tidex sign-in"}, 1000)
            app.update({"Tidex sign-in", "Paeonia keys"}, 1020)
            app.update(set(), 1040)
            app.update({"Tidex web app"}, 1060)
            app.update(set(), 1080)
            self.assertEqual(app.read_state()["lead"], "started")
            self.assertEqual(start.call_count, 1)
            sent = [c.args for c in run.call_args_list if c.args[0] == "send"]
            self.assertEqual([args[1] for args in sent], ["started", "started"])
            self.assertIn("Paeonia keys", sent[0][2])
            self.assertIn("Tidex web app", sent[1][2])
            self.assertIn("--existing", sent[0][2])
            app.update(set(), 1100)
            self.assertNotIn("lead", app.read_state())
            app.update({"Tidex web app"}, 1120)
            self.assertEqual(start.call_count, 2)

    def test_hold_alert_during_question_then_deliver_even_if_recovered(self):
        with patch.object(app, "dispatch", return_value={"threadId": "started"}), \
                patch.object(app, "cli", side_effect=[
                    self.snapshot("waiting"), self.snapshot("running", pendingRequestCount=1),
                    self.snapshot("completed"), {"threadId": "started"},
                ]) as run:
            app.update({"Tidex sign-in"}, 1000)
            app.update({"Paeonia keys"}, 1020)
            app.update(set(), 1040)
            brief = app.brief(app.read_state())
            self.assertEqual(brief["pending"][0]["checks"], ["Paeonia keys"])
            self.assertFalse(any(c.args[0] == "send" for c in run.call_args_list))
            app.update(set(), 1060)
            self.assertEqual(run.call_args.args[0], "send")
            self.assertIn(brief["pending"][0]["id"], run.call_args.args[-1])
            self.assertEqual(app.read_state()["pending"], [])

    def test_lost_send_receipt_defers_while_busy_and_recovers_from_history(self):
        with patch.object(app, "dispatch", return_value={"threadId": "started"}) as start, \
                patch.object(app, "cli", side_effect=[self.snapshot("running"), TimeoutError(),
                                                      self.snapshot("running")]) as run:
            app.update({"Tidex sign-in"}, 1000)
            with self.assertRaises(TimeoutError):
                app.update({"Tidex keys"}, 1020)
            sent = run.call_args.args[-1]
            app.update({"Tidex keys"}, 1040)
            self.assertEqual(start.call_count, 1)
        message = {"role": "user", "text": sent}
        with patch.object(app, "cli", return_value=self.snapshot("completed", [message])) as run:
            app.update(set(), 1060)
            self.assertEqual(run.call_count, 1)
            self.assertEqual(run.call_args.args[0], "show")
        state = app.read_state()
        self.assertEqual(len(state["receipts"]), 2)
        self.assertFalse(state["pending"])

    def test_t3_offline_never_creates_another_lead(self):
        with patch.object(app, "dispatch", return_value={"threadId": "started"}) as start, \
                patch.object(app, "cli", side_effect=[TimeoutError(), self.snapshot("completed"),
                                                      {"threadId": "started"}]):
            app.update({"Tidex sign-in"}, 1000)
            with self.assertRaises(TimeoutError):
                app.update({"Paeonia relay"}, 1020)
            self.assertEqual(len(app.read_state()["pending"]), 1)
            app.update({"Paeonia relay"}, 1040)
            self.assertEqual(start.call_count, 1)
            self.assertEqual(len(app.read_state()["receipts"]), 2)

    def test_failed_send_retries_same_event_after_lead_goes_idle(self):
        with patch.object(app, "dispatch", return_value={"threadId": "started"}) as start, \
                patch.object(app, "cli", side_effect=[self.snapshot("running"), TimeoutError(),
                                                      self.snapshot("completed"), {"threadId": "started"}]) as run:
            app.update({"Tidex web app"}, 1000)
            with self.assertRaises(TimeoutError):
                app.update({"Paeonia keys"}, 1020)
            first = run.call_args.args
            app.update({"Paeonia keys"}, 1040)
            self.assertEqual(first, run.call_args.args)
            self.assertEqual(start.call_count, 1)
            self.assertFalse(app.read_state()["pending"])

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
