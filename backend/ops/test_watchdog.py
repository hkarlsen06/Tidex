"""Run the watchdog's capacity checks against temporary cgroup files."""

import os
from pathlib import Path
import subprocess
import tempfile
import unittest


class PaeoniaMemoryAlerts(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.cgroup = self.root / "cgroup" / "docker-container.scope"
        self.cgroup.mkdir(parents=True)
        self.write_memory(current=500, file=0)
        (self.cgroup / "memory.max").write_text("1000")
        (self.cgroup / "memory.swap.current").write_text("0")
        self.state = self.root / "alerts"
        self.state.write_text("")
        self.now = 0
        source = Path(__file__).with_name("one-s-watchdog.sh").read_text()
        block = "# Paeonia capacity:" + source.split("# Paeonia capacity:", 1)[1].split("# Tidex Convex", 1)[0]
        self.block = block.replace("/run/", f"{self.root}/").replace(
            "/sys/fs/cgroup/system.slice", str(self.root / "cgroup")
        )

    def write_memory(self, *, current, file, shmem=0, active_file=0):
        (self.cgroup / "memory.current").write_text(str(current))
        (self.cgroup / "memory.stat").write_text(
            f"file {file}\nshmem {shmem}\nactive_file {active_file}\n"
            f"inactive_file {file - shmem - active_file}\n"
        )

    def check(self, *, hits=0, stall=0, oom=0, kills=0, started="first", kernel_kill=False,
              request_log=""):
        self.now += 300
        (self.cgroup / "memory.events").write_text(f"max {hits}\noom {oom}\noom_kill {kills}\n")
        (self.cgroup / "memory.pressure").write_text(
            f"some avg10=0.00 avg60=0.00 avg300=0.00 total={stall}\n"
            "full avg10=0.00 avg60=0.00 avg300=0.00 total=0\n"
        )
        script = r"""
set -u
declare -a PROBLEMS=()
date() { printf '%s\n' "$NOW_FIXTURE"; }
docker() {
  if [ "$1" = inspect ]; then printf 'container %s\n' "$STARTED_AT"; fi
  if [ "$1" = logs ]; then printf '%s\n' "$REQUEST_LOG"; fi
}
journalctl() {
  if [ "$KERNEL_KILL" = true ]; then printf 'oom-kill: task_memcg=docker-container.scope\n'; fi
}
""" + self.block + r"""
for problem in "${PROBLEMS[@]:-}"; do printf 'PROBLEM:%s\n' "$problem"; done
"""
        result = subprocess.run(
            ["bash", "-c", script],
            env={**os.environ, "STATE": str(self.state), "STARTED_AT": started,
                 "NOW_FIXTURE": str(self.now), "KERNEL_KILL": str(kernel_kill).lower(),
                 "REQUEST_LOG": request_log},
            text=True, capture_output=True, check=True,
        )
        self.assertEqual(result.stderr, "")
        problems = [line.removeprefix("PROBLEM:") for line in result.stdout.splitlines()
                    if line.startswith("PROBLEM:") and line != "PROBLEM:"]
        self.state.write_text("".join(f"{problem}\n" for problem in problems))
        return problems

    def test_active_file_cache_and_cap_hits_do_not_raise_an_incident(self):
        self.write_memory(current=970, file=800, active_file=770)
        self.assertEqual(self.check(hits=347), [])
        self.assertEqual(self.check(hits=348, stall=20_000), [])
        self.assertEqual(self.check(hits=400, stall=30_000), [])
        self.assertEqual(self.check(hits=401, stall=40_000), [])

    def test_reports_stall_time_even_with_disk_cache_and_without_cap_hits(self):
        self.write_memory(current=970, file=800, active_file=770)
        self.assertEqual(self.check(stall=90_000_000), [])
        self.assertEqual(self.check(stall=92_999_999), [])
        problems = self.check(stall=95_999_999)
        self.assertEqual(len(problems), 1)
        self.assertIn("tasks stalled on memory", problems[0])
        self.assertEqual(self.check(stall=95_999_999), [])

    def test_sustained_non_file_usage_warns_and_recovers(self):
        self.write_memory(current=900, file=150)
        self.assertEqual(self.check(), [])
        self.assertEqual(self.check(), [])
        problems = self.check()
        self.assertEqual(len(problems), 1)
        self.assertIn("excluding disk file cache", problems[0])
        self.write_memory(current=950, file=750, active_file=710)
        self.assertEqual(self.check(), problems)
        self.assertEqual(self.check(), problems)
        self.assertEqual(self.check(), [])

    def test_shared_memory_is_not_counted_as_disk_cache(self):
        self.write_memory(current=900, file=600, shmem=400)
        self.assertEqual(self.check(), [])
        self.assertEqual(self.check(), [])
        self.assertIn("excluding disk file cache", self.check()[0])

    def test_old_capacity_sample_is_not_used_with_new_metric(self):
        (self.root / "supabase-watchdog-paeonia-memory.state").write_text(
            "container/first high 100 700\n"
        )
        self.now = 700
        self.write_memory(current=900, file=150)
        self.assertEqual(self.check(), [])

    def test_out_of_memory_state_alerts_even_without_stalls(self):
        self.assertEqual(self.check(oom=18), [])
        problems = self.check(oom=19)
        self.assertEqual(len(problems), 1)
        self.assertIn("entered an out-of-memory state", problems[0])
        self.assertEqual(self.check(oom=19), [])

    def test_kernel_kill_is_reported_after_a_restart(self):
        self.check(oom=12, kills=9, stall=5_000_000)
        self.assertEqual(self.check(oom=20, kills=10, stall=20_000_000, started="second"), [])
        problems = self.check(started="third", kernel_kill=True)
        self.assertEqual(len(problems), 1)
        self.assertIn("kernel killed", problems[0])

    def test_kill_counter_and_journal_report_one_problem(self):
        self.check()
        problems = self.check(oom=1, kills=1, kernel_kill=True)
        self.assertEqual(len(problems), 1)
        self.assertIn("kernel killed", problems[0])

    def test_corrupt_saved_counter_is_replaced_by_a_baseline(self):
        (self.root / "supabase-watchdog-paeonia-memory-events.state").write_text(
            "container/first invalid\n"
        )
        self.assertEqual(self.check(stall=3_000_000), [])
        self.assertIn("tasks stalled on memory", self.check(stall=6_000_000)[0])

    def test_unreadable_counter_raises_a_monitoring_problem(self):
        self.check()
        problems = self.check(stall="invalid", hits="invalid")
        self.assertEqual(len(problems), 1)
        self.assertIn("could not read", problems[0])

    def test_request_timeouts_still_alert(self):
        problems = self.check(request_log="SystemTimeout")
        self.assertEqual(len(problems), 1)
        self.assertIn("timed out requests", problems[0])


if __name__ == "__main__":
    unittest.main()
