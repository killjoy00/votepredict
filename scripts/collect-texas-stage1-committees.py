#!/usr/bin/env python3
"""
Texas Stage 1 Evidence Collector:
Official 89R Texas House & Senate Committee Rosters (Chairs, Vice Chairs, and Members)
from https://capitol.texas.gov/Committees/CommitteesMbrs.aspx.
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import hashlib
import html
import json
import re
import time
import urllib.request
from pathlib import Path
from typing import Any

USER_AGENT = "VotePredict-Texas-Stage1-Collector/1.0 (+https://github.com/killjoy00/votepredict)"
REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = REPO_ROOT / "data" / "texas"


def fetch_bytes(url: str, timeout: int = 25, retries: int = 3) -> tuple[bytes, str, str]:
    last_err: Exception | None = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read()
            fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            digest = hashlib.sha256(raw).hexdigest()
            return raw, digest, fetched_at
        except Exception as exc:
            last_err = exc
            if attempt + 1 < retries:
                time.sleep(0.6 * (attempt + 1))
    raise RuntimeError(f"Failed to fetch {url}: {last_err}")


def html_to_lines(raw_html: str) -> list[str]:
    clean = re.sub(r"<(script|style)[^>]*>.*?</\1>", "", raw_html, flags=re.I | re.S)
    text = re.sub(r"</?(?:div|p|br|tr|li|h\d|td|th)[^>]*>", "\n", clean, flags=re.I)
    text = html.unescape(re.sub(r"<[^>]+>", "", text))
    text = re.sub(r"[ \t\xa0]+", " ", text)
    return [line.strip() for line in text.splitlines() if line.strip()]


def parse_committee_page(chamber: str, rel_url: str) -> dict[str, Any]:
    url = "https://capitol.texas.gov/Committees/" + html.unescape(rel_url).lstrip("/")
    raw_bytes, sha256, fetched_at = fetch_bytes(url, timeout=25)
    body = raw_bytes.decode("utf-8", errors="replace")
    lines = html_to_lines(body)

    code_m = re.search(r"CmteCode=([A-Z0-9]+)", url, re.I)
    code = code_m.group(1).upper() if code_m else "UNKNOWN"

    name = code
    appointment_date: str | None = None
    members: list[dict[str, str]] = []

    for i, line in enumerate(lines):
        if line == "Committee Membership" and i + 1 < len(lines):
            name = lines[i + 1]
        elif line == "Appointment Date:" and i + 1 < len(lines):
            appointment_date = lines[i + 1]
        elif line == "Position" and i + 1 < len(lines) and lines[i + 1] == "Member":
            role = "member"
            for j in range(i + 2, min(len(lines), i + 80)):
                lj = lines[j]
                if lj.startswith("View Membership History") or lj == "Home":
                    break
                low = lj.lower()
                if low in ("chair", "co-chair"):
                    role = "chair"
                elif low in ("vice chair", "vice-chair"):
                    role = "vice_chair"
                elif low in ("members", "member"):
                    role = "member"
                elif lj.startswith("Rep.") or lj.startswith("Sen."):
                    members.append({"role": role, "name": lj})
            break

    return {
        "session": "89R",
        "chamber": chamber,
        "committeeCode": code,
        "committeeName": name,
        "appointmentDate": appointment_date,
        "sourceUrl": url,
        "sourceSha256": sha256,
        "fetchedAtUtc": fetched_at,
        "members": members,
    }


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    date_tag = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d")

    index_sources: list[dict[str, Any]] = []
    tasks: list[tuple[str, str]] = []

    for ch_code, chamber in [("H", "house"), ("S", "senate")]:
        idx_url = f"https://capitol.texas.gov/Committees/CommitteesMbrs.aspx?Chamber={ch_code}&LegSess=89R"
        raw, sha, fetched_at = fetch_bytes(idx_url)
        body = raw.decode("utf-8", errors="replace")
        links = sorted(set(re.findall(r'MembershipCmte\.aspx\?[^"]+', body, re.I)))
        index_sources.append(
            {
                "chamber": chamber,
                "url": idx_url,
                "sha256": sha,
                "bytes": len(raw),
                "fetchedAtUtc": fetched_at,
                "listedCommittees": len(links),
            }
        )
        for rel in links:
            tasks.append((chamber, rel))

    committees: list[dict[str, Any]] = []
    errors: list[dict[str, str]] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
        futs = {pool.submit(parse_committee_page, ch, rel): (ch, rel) for ch, rel in tasks}
        for fut in concurrent.futures.as_completed(futs):
            ch, rel = futs[fut]
            try:
                committees.append(fut.result())
            except Exception as exc:
                errors.append({"chamber": ch, "rel": rel, "error": str(exc)})

    committees.sort(key=lambda c: (0 if c["chamber"] == "senate" else 1, c["committeeCode"]))
    unique_members = sorted({(c["chamber"], m["name"]) for c in committees for m in c["members"]})
    total_assignments = sum(len(c["members"]) for c in committees)

    out = {
        "schemaVersion": "texas-stage1-89r-committee-rosters-v1",
        "jurisdiction": "us-tx",
        "session": "89R",
        "collectedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "stage": "stage_1_evidence_collection",
        "indexSources": index_sources,
        "summary": {
            "totalCommittees": len(committees),
            "houseCommittees": sum(1 for c in committees if c["chamber"] == "house"),
            "senateCommittees": sum(1 for c in committees if c["chamber"] == "senate"),
            "totalAssignments": total_assignments,
            "uniqueMemberNames": len(unique_members),
            "fetchErrors": len(errors),
        },
        "errors": errors,
        "committees": committees,
    }
    out_path = OUT_DIR / f"89r-committee-rosters-{date_tag}.json"
    out_path.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    print(f"Saved {out_path.relative_to(REPO_ROOT)}: {out['summary']}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
