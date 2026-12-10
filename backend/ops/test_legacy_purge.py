import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

import legacy_purge

LIVE, GONE = "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"
THREAD, OLD_THREAD = "33333333-3333-4333-8333-333333333333", "44444444-4444-4444-8444-444444444444"
SENT = f"{THREAD}/m1/a.jpg"


def add(root, path):
    file = root / path / "version-1"
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_bytes(b"x")
    return file


class LegacyPurge(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.kept = [
            add(self.root, f"profile-pictures/{LIVE}/me.heic"),
            add(self.root, f"message-attachments/{SENT}"),
            add(self.root, f"message-attachments/{THREAD}/.emptyFolderPlaceholder"),
            add(self.root, "legal-documents/legal/agreement.pdf"),
        ]
        self.gone = [
            add(self.root, f"profile-pictures/{GONE}/me.heic"),
            add(self.root, f"message-attachments/{THREAD}/m2/deleted-message.jpg"),
            add(self.root, f"message-attachments/{OLD_THREAD}/m3/b.jpg"),
            add(self.root, f"message-attachments/{OLD_THREAD}/.emptyFolderPlaceholder"),
        ]
        self.state = {"users": [LIVE, GONE], "attachments": [SENT], "threads": [THREAD]}
        self.purged = []

    def purge(self, ids, commit):
        self.purged.append((ids, commit))
        return ({"auth.users": len(ids)} if ids else {}), {**self.state, "users": [LIVE]}

    def run_purge(self, dry_run=False, max_users=5, max_files=50, live=(LIVE,)):
        with redirect_stdout(io.StringIO()) as out:
            legacy_purge.run(dry_run, max_users, max_files, live_ids=lambda: set(live),
                             read_state=lambda: self.state, purge=self.purge, root=self.root)
        return out.getvalue()

    def test_deletes_users_without_an_account_and_files_nothing_points_at(self):
        self.run_purge()
        self.assertEqual(self.purged, [([GONE], False), ([GONE], True)])
        self.assertTrue(all(f.exists() for f in self.kept))
        self.assertFalse(any(f.exists() for f in self.gone))
        self.assertFalse((self.root / f"profile-pictures/{GONE}").exists())

    def test_dry_run_counts_without_deleting(self):
        out = self.run_purge(dry_run=True)
        self.assertEqual(self.purged, [([GONE], False)])
        self.assertTrue(all(f.exists() for f in self.kept + self.gone))
        self.assertIn("to delete 1", out)
        self.assertIn("storage files to delete: 4", out)
        self.assertNotIn(GONE, out)

    def test_a_second_run_has_nothing_to_do(self):
        self.run_purge()
        self.state = {**self.state, "users": [LIVE]}
        self.purged.clear()
        self.assertIn("storage files deleted: 0", self.run_purge())
        self.assertEqual(self.purged, [([], False)])

    def test_refuses_when_more_would_go_than_allowed(self):
        with self.assertRaises(RuntimeError):
            self.run_purge(max_users=0)
        self.assertEqual(self.purged, [])
        with self.assertRaises(RuntimeError):
            self.run_purge(max_files=3)
        self.assertEqual(self.purged, [([GONE], False)])
        self.assertTrue(all(f.exists() for f in self.kept + self.gone))

    def test_an_empty_account_list_deletes_nothing(self):
        with self.assertRaises(RuntimeError):
            self.run_purge(live=())
        self.assertEqual(self.purged, [])
        self.assertTrue(all(f.exists() for f in self.kept + self.gone))

    def test_reads_every_page_of_accounts(self):
        pages = [
            {"status": "success", "value": {"ids": [LIVE], "cursor": "c1", "done": False}},
            {"status": "success", "value": {"ids": [GONE], "cursor": "c2", "done": True}},
        ]
        key = self.root / "admin-key"
        key.write_text("tidex|secret\n")
        sent = []

        def urlopen(req, timeout):
            sent.append((json.loads(req.data)["args"], req.headers["Authorization"]))
            return io.BytesIO(json.dumps(pages[len(sent) - 1]).encode())

        with patch.object(legacy_purge.urllib.request, "urlopen", urlopen):
            self.assertEqual(legacy_purge.live_legacy_ids(key_file=key), {LIVE, GONE})
        self.assertEqual(sent, [({"cursor": None}, "Convex tidex|secret"), ({"cursor": "c1"}, "Convex tidex|secret")])


if __name__ == "__main__":
    unittest.main()
