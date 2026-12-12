import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import home_watch as watch


class HomeWatch(unittest.TestCase):
    def test_stale_or_failed_pulse_and_delivery(self):
        health = {"ok": True, "watchdog": {"host": {"checked": 1000}, "network": {"checked": 1000}}}
        self.assertEqual(watch.private(health, 1010), set())
        self.assertEqual(watch.private(health, 1200), {"missing network heartbeat"})
        health["watchdog"]["host"]["active"] = True
        health["watchdog"]["mail_since"] = 800
        self.assertEqual(watch.private(health, 1010), {"server host checks", "server alert mail delivery"})

    def test_unavailable_source_cannot_clear_an_existing_outage(self):
        with tempfile.TemporaryDirectory() as root, patch.object(watch, "STATE", Path(root)/"state.json"), patch.object(watch, "send"):
            for i, label in enumerate(["server network checks", "home relay unavailable", "missing network heartbeat"]):
                watch.observe({label}, 1000 + i, False)
                self.assertIn("server network checks", json.loads(watch.STATE.read_text())["active"])
            watch.observe(set(), 1020, False)
            self.assertFalse(json.loads(watch.STATE.read_text())["active"])

    def test_queued_transitions_during_relay_outage(self):
        with tempfile.TemporaryDirectory() as root, patch.object(watch, "STATE", Path(root)/"state.json"), patch.object(watch, "send") as send:
            watch.observe({"one"}, 1000, True)
            watch.observe(set(), 1045, True)
            watch.observe({"two"}, 1090, False)
            watch.observe({"two"}, 1135, False)
            send.assert_not_called()
            watch.observe(set(), 1180, True)
            self.assertEqual([args[0][0]["title"] for args in send.call_args_list], ["Network problem", "Network recovered"])
            self.assertEqual(json.loads(watch.STATE.read_text())["pending"], [])


if __name__ == "__main__":
    unittest.main()
