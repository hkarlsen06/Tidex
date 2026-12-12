from pathlib import Path
import sqlite3
import tempfile
import unittest

from sync_history import record


class SignedInHistory(unittest.TestCase):
    def test_only_deduplicated_timestamp_and_verdict_are_retained(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "test.sqlite"
            for _ in range(2):
                record(path, [[1000, 0, 1], [999, 1, 5], [998, 0, "private"], [996, 1], [20, 1, 1]], 1010)
            with sqlite3.connect(path) as db:
                self.assertEqual(db.execute("SELECT * FROM samples ORDER BY app").fetchall(),
                                 [("paeonia", 1000, 0), ("tidex", 1000, 1)])
            record(path, [], 1010 + 90 * 86400)
            with sqlite3.connect(path) as db:
                self.assertEqual(db.execute("SELECT count(*) FROM samples").fetchone()[0], 0)
