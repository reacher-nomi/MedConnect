#!/usr/bin/env python3
"""Measure MedConnect's delivery performance from GitHub Actions history.

Computes the four DORA metrics (Forsgren, Humble & Kim, 2018) for the last
N days, using only data GitHub already records:

  Deployment frequency   successful CD runs per week
  Lead time for changes  commit time -> CD run finished (median), which
                         includes the wait for the manual production approval
  Change failure rate    failed CD runs / all finished CD runs
  Time to restore        a failed CI or CD run on main -> the next successful
                         run of the same workflow (median)

Usage:
  GITHUB_TOKEN=... python3 scripts/delivery_metrics.py --repo owner/name --days 30
  python3 scripts/delivery_metrics.py --runs-file runs.json   # offline, for tests

Standard library only, so it runs on any CI runner without installing anything.
"""

from __future__ import annotations

import argparse
import json
import os
import statistics
import sys
import urllib.request
from datetime import datetime, timedelta, timezone

API = "https://api.github.com"
CD_WORKFLOW = "CD"
RESTORE_WORKFLOWS = ("CI", "CD")


def parse_time(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def fetch_runs(repo: str, token: str, since: datetime) -> list[dict]:
    """Page through completed runs on main created since `since`."""
    runs: list[dict] = []
    page = 1
    while True:
        url = (
            f"{API}/repos/{repo}/actions/runs?branch=main&status=completed"
            f"&per_page=100&page={page}&created=>={since:%Y-%m-%d}"
        )
        req = urllib.request.Request(
            url,
            headers={
                "Authorization": f"Bearer {token}",
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
            },
        )
        with urllib.request.urlopen(req, timeout=30) as resp:
            batch = json.load(resp)["workflow_runs"]
        runs.extend(batch)
        if len(batch) < 100:
            return runs
        page += 1


def hours(delta: timedelta) -> float:
    return delta.total_seconds() / 3600


def fmt_hours(value: float | None) -> str:
    if value is None:
        return "n/a"
    if value < 1:
        return f"{value * 60:.0f} min"
    if value < 48:
        return f"{value:.1f} h"
    return f"{value / 24:.1f} days"


def compute(runs: list[dict], days: int, now: datetime) -> dict:
    since = now - timedelta(days=days)
    runs = [
        r
        for r in runs
        if r.get("head_branch") == "main"
        and r.get("status") == "completed"
        and parse_time(r["created_at"]) >= since
    ]

    # --- CD: frequency, lead time, failure rate ------------------------------
    # "cancelled" and "skipped" runs never reached production, so they count
    # neither as deployments nor as failures.
    cd = [r for r in runs if r["name"] == CD_WORKFLOW and r["conclusion"] in ("success", "failure")]
    deploys = [r for r in cd if r["conclusion"] == "success"]
    failures = [r for r in cd if r["conclusion"] == "failure"]

    lead_times = []
    for r in deploys:
        committed = (r.get("head_commit") or {}).get("timestamp")
        if committed:
            lead_times.append(hours(parse_time(r["updated_at"]) - parse_time(committed)))

    # --- Time to restore -----------------------------------------------------
    restore_times = []
    for wf in RESTORE_WORKFLOWS:
        history = sorted(
            (r for r in runs if r["name"] == wf and r["conclusion"] in ("success", "failure")),
            key=lambda r: r["created_at"],
        )
        broken_since = None
        for r in history:
            if r["conclusion"] == "failure" and broken_since is None:
                broken_since = parse_time(r["updated_at"])
            elif r["conclusion"] == "success" and broken_since is not None:
                restore_times.append(hours(parse_time(r["updated_at"]) - broken_since))
                broken_since = None

    weeks = days / 7
    return {
        "days": days,
        "deployments": len(deploys),
        "deploys_per_week": len(deploys) / weeks if weeks else 0.0,
        "lead_time_median_h": statistics.median(lead_times) if lead_times else None,
        "change_failure_rate": len(failures) / len(cd) if cd else None,
        "failed_deployments": len(failures),
        "restores": len(restore_times),
        "time_to_restore_median_h": statistics.median(restore_times) if restore_times else None,
    }


def to_markdown(m: dict) -> str:
    cfr = "n/a" if m["change_failure_rate"] is None else f"{m['change_failure_rate']:.0%}"
    return "\n".join(
        [
            f"## Delivery metrics (last {m['days']} days)",
            "",
            "| DORA metric | Value | Based on |",
            "| --- | --- | --- |",
            f"| Deployment frequency | {m['deploys_per_week']:.1f} per week | {m['deployments']} successful CD runs |",
            f"| Lead time for changes (median) | {fmt_hours(m['lead_time_median_h'])} | commit → production, incl. approval wait |",
            f"| Change failure rate | {cfr} | {m['failed_deployments']} failed of {m['deployments'] + m['failed_deployments']} CD runs |",
            f"| Time to restore (median) | {fmt_hours(m['time_to_restore_median_h'])} | {m['restores']} {'recovery' if m['restores'] == 1 else 'recoveries'} of CI/CD on main |",
            "",
        ]
    )


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY"))
    ap.add_argument("--days", type=int, default=30)
    ap.add_argument("--runs-file", help="read runs from a JSON file instead of the API")
    ap.add_argument("--json", action="store_true", help="print raw numbers as JSON")
    args = ap.parse_args()

    now = datetime.now(timezone.utc)
    if args.runs_file:
        with open(args.runs_file) as fh:
            data = json.load(fh)
        runs = data["workflow_runs"] if isinstance(data, dict) else data
    else:
        token = os.environ.get("GITHUB_TOKEN")
        if not (args.repo and token):
            print(
                "Set GITHUB_TOKEN and pass --repo owner/name (or use --runs-file).", file=sys.stderr
            )
            return 2
        runs = fetch_runs(args.repo, token, now - timedelta(days=args.days))

    metrics = compute(runs, args.days, now)
    out = json.dumps(metrics, indent=2) if args.json else to_markdown(metrics)
    print(out)

    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary and not args.json:
        with open(summary, "a") as fh:
            fh.write(out + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
