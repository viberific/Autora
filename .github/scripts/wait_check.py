#!/usr/bin/env python3
"""Waits for the Check workflow on a commit, and fails when it did (docs/REVIEW-2027-01.md, J-R5).

    wait_check.py <owner/repo> <sha>

Check's last job is named "check" and is green only when the static checks and every slice of the tests are
(.github/workflows/check.yml). A commit that never gets one fails too: silence is not a pass.
"""
import json
import subprocess
import sys
import time

NAME = "check"
EVERY_S = 30
LIMIT_S = 90 * 60


def verdict(runs: list[dict]) -> str | None:
    """"success", what it ended as instead, or None while there is nothing to go by yet. The newest run counts: a re-run
    of the failed jobs is what makes a red commit good."""
    mine = [r for r in runs if r.get("name") == NAME and (r.get("app") or {}).get("slug") == "github-actions"]
    if not mine:
        return None
    newest = max(mine, key=lambda r: r.get("id", 0))
    return newest.get("conclusion") if newest.get("status") == "completed" else None


def ask(repo: str, sha: str) -> list[dict]:
    out = subprocess.run(
        ["gh", "api", f"repos/{repo}/commits/{sha}/check-runs?check_name={NAME}&per_page=100"],
        capture_output=True, text=True, check=False,
    )
    if out.returncode:
        print(f"GitHub did not answer: {out.stderr.strip()[:200]}", flush=True)
        return []
    return json.loads(out.stdout).get("check_runs", [])


def main() -> int:
    repo, sha = sys.argv[1:3]
    until = time.time() + LIMIT_S
    while time.time() < until:
        end = verdict(ask(repo, sha))
        if end == "success":
            print(f"Check passed on {sha[:7]}.")
            return 0
        if end:
            print(f"::error::Check ended as {end} on {sha[:7]}: this version is not published or offered.")
            return 1
        time.sleep(EVERY_S)
    print(f"::error::Check did not finish on {sha[:7]}: this version is not published or offered.")
    return 1


if __name__ == "__main__":
    sys.exit(main())
