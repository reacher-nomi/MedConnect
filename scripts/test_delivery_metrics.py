"""Unit tests for delivery_metrics.compute(), using hand-made run records.

Run with:  python3 -m unittest discover -s scripts -p "test_*.py"
"""

import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from delivery_metrics import compute  # noqa: E402

NOW = datetime(2027, 1, 31, tzinfo=timezone.utc)


def run(name, conclusion, created, finished, committed=None, branch="main"):
    return {
        "name": name,
        "conclusion": conclusion,
        "status": "completed",
        "head_branch": branch,
        "created_at": created,
        "updated_at": finished,
        "head_commit": {"timestamp": committed or created},
    }


class ComputeTests(unittest.TestCase):
    def test_counts_deploys_lead_time_and_failure_rate(self):
        runs = [
            run(
                "CD",
                "success",
                "2027-01-10T10:00:00Z",
                "2027-01-10T12:00:00Z",
                "2027-01-10T10:00:00Z",
            ),
            run(
                "CD",
                "success",
                "2027-01-20T10:00:00Z",
                "2027-01-20T14:00:00Z",
                "2027-01-20T10:00:00Z",
            ),
            run("CD", "failure", "2027-01-21T10:00:00Z", "2027-01-21T10:10:00Z"),
            run("CD", "skipped", "2027-01-22T10:00:00Z", "2027-01-22T10:00:10Z"),
        ]
        m = compute(runs, days=28, now=NOW)
        self.assertEqual(m["deployments"], 2)
        self.assertAlmostEqual(m["deploys_per_week"], 0.5)
        self.assertEqual(m["lead_time_median_h"], 3.0)  # median of 2 h and 4 h
        self.assertAlmostEqual(m["change_failure_rate"], 1 / 3)  # skipped is ignored

    def test_time_to_restore_starts_at_first_failure(self):
        runs = [
            run("CI", "failure", "2027-01-15T10:00:00Z", "2027-01-15T10:00:00Z"),
            run("CI", "failure", "2027-01-15T11:00:00Z", "2027-01-15T11:00:00Z"),
            run("CI", "success", "2027-01-15T12:00:00Z", "2027-01-15T12:00:00Z"),
        ]
        m = compute(runs, days=30, now=NOW)
        self.assertEqual(m["restores"], 1)
        self.assertEqual(m["time_to_restore_median_h"], 2.0)

    def test_ignores_other_branches_and_old_runs(self):
        runs = [
            run("CD", "success", "2027-01-20T10:00:00Z", "2027-01-20T11:00:00Z", branch="feature"),
            run("CD", "success", "2026-11-01T10:00:00Z", "2026-11-01T11:00:00Z"),
        ]
        m = compute(runs, days=30, now=NOW)
        self.assertEqual(m["deployments"], 0)
        self.assertIsNone(m["change_failure_rate"])
        self.assertIsNone(m["lead_time_median_h"])


if __name__ == "__main__":
    unittest.main()
