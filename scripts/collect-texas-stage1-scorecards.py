#!/usr/bin/env python3
"""
Texas Stage 1 Evidence Collector:
Legislative Ideological Ratings & Interest-Group Scorecards across 88R (2023) & 89R (2025):
1. Rice University / Mark Jones (Texas Tribune) 1D Bayesian Ideal Point Rankings (88R & 89R, House & Senate)
2. Texas Alliance for Life 89th Legislature (2025) Legislative Scorecard (House & Senate, 181 seats)

Binds every score row to our verified Texas LRL `lrlMemberId` via data/texas/identity-crosswalk-20261225.json.
"""

from __future__ import annotations

import csv
import datetime as dt
import hashlib
import html
import io
import json
import re
import time
import unicodedata
import urllib.request
from pathlib import Path
from typing import Any

USER_AGENT = "Mozilla/5.0 (compatible; VotePredict-Texas-Stage1-Collector/1.0)"
REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_TX = REPO_ROOT / "data" / "texas"

RICE_CHARTS = [
    ("89R", "house", "IDVQq", "https://www.texastribune.org/2025/06/17/texas-house-2025-conservative-liberal-ranking/"),
    ("89R", "house", "XXveC", "https://www.texastribune.org/2025/06/17/texas-house-2025-conservative-liberal-ranking/"),
    ("89R", "senate", "42DNJ", "https://www.texastribune.org/2025/06/18/texas-senate-conservative-liberal-ranking-legislature/"),
    ("89R", "senate", "tDers", "https://www.texastribune.org/2025/06/18/texas-senate-conservative-liberal-ranking-legislature/"),
    ("88R", "house", "VFEJn", "https://www.texastribune.org/2023/06/20/mark-jones-texas-house-2023-right-left/"),
    ("88R", "house", "rlmcJ", "https://www.texastribune.org/2023/06/20/mark-jones-texas-house-2023-right-left/"),
    ("88R", "senate", "MswKY", "https://www.texastribune.org/2023/06/21/mark-jones-texas-senate-2023-right-left/"),
    ("88R", "senate", "hC8Os", "https://www.texastribune.org/2023/06/21/mark-jones-texas-senate-2023-right-left/"),
]

TAL_89R_URL = "https://texasallianceforlife.org/89th-texas-lege-scorecard/"


def fetch_bytes(url: str, timeout: int = 25, retries: int = 3) -> tuple[bytes, str, str]:
    last_err: Exception | None = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read()
            fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            return raw, hashlib.sha256(raw).hexdigest(), fetched_at
        except Exception as exc:
            last_err = exc
            if attempt + 1 < retries:
                time.sleep(0.7 * (attempt + 1))
    raise RuntimeError(f"Failed to fetch {url}: {last_err}")


def norm_ascii(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode("ascii")
    s = re.sub(r"[^a-z0-9 ]", " ", s.lower())
    return re.sub(r"\s+", " ", s).strip()


def load_crosswalk_lookup() -> dict[tuple[str, str, int], list[dict[str, Any]]]:
    cw = json.loads((DATA_TX / "identity-crosswalk-20261225.json").read_text(encoding="utf-8"))
    by_seat: dict[tuple[str, str, int], list[dict[str, Any]]] = {}
    for m in cw["members"]:
        for sess, seat in (m.get("sessionSeats") or {}).items():
            if seat.get("chamber") and seat.get("district") is not None:
                by_seat.setdefault((sess, seat["chamber"], int(seat["district"])), []).append(m)
    return by_seat


def match_lrl_id(
    by_seat: dict[tuple[str, str, int], list[dict[str, Any]]],
    session: str,
    chamber: str,
    district: int | None,
    name: str,
) -> int | None:
    if district is not None:
        cands = by_seat.get((session, chamber, district), [])
        if len(cands) == 1:
            return cands[0]["lrlMemberId"]
        if len(cands) > 1:
            nn = norm_ascii(name)
            for c in cands:
                last = norm_ascii(c["fullName"]).split()[-1]
                if last in nn:
                    return c["lrlMemberId"]
    # Fallback for rare publisher district typos (e.g. "TX HD 214" for Dade Phelan HD 21): require unique exact full-name match in same session & chamber
    nn = norm_ascii(name)
    exact = [
        m["lrlMemberId"]
        for (s, ch, _), ms in by_seat.items()
        if s == session and ch == chamber
        for m in ms
        if norm_ascii(m["fullName"]) == nn
    ]
    if len(set(exact)) == 1:
        return exact[0]
    return None


def parse_float(val: str | None) -> float | None:
    if val is None:
        return None
    s = val.strip().replace("%", "")
    if not s or s.upper() in ("N/A", "NA", "NONE", "-"):
        return None
    try:
        return float(s)
    except ValueError:
        return None


def collect_rice_mark_jones(by_seat: dict[tuple[str, str, int], list[dict[str, Any]]]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    sources: list[dict[str, Any]] = []
    entries: list[dict[str, Any]] = []

    for session, chamber, chart_id, article_url in RICE_CHARTS:
        wrapper_raw, _, _ = fetch_bytes(f"https://datawrapper.dwcdn.net/{chart_id}/")
        wrapper_html = wrapper_raw.decode("utf-8", errors="replace")
        ver_m = re.search(rf"datawrapper\.dwcdn\.net/{chart_id}/(\d+)/", wrapper_html)
        csv_url = (
            f"https://datawrapper.dwcdn.net/{chart_id}/{ver_m.group(1)}/dataset.csv"
            if ver_m
            else f"https://datawrapper.dwcdn.net/{chart_id}/1/dataset.csv"
        )
        raw_csv, sha, fetched_at = fetch_bytes(csv_url)
        text = raw_csv.decode("utf-8-sig", errors="replace")
        delim = "\t" if "\t" in text.splitlines()[0] else ","
        reader = csv.DictReader(io.StringIO(text), delimiter=delim)

        row_count = 0
        for row in reader:
            row_lc = {k.strip().lower(): (v or "").strip() for k, v in row.items() if k}
            name = row_lc.get("name") or f"{row_lc.get('fst_nm', '')} {row_lc.get('lst_nm', '')}".strip()
            if not name:
                continue
            dist_raw = row_lc.get("district") or ""
            dist_m = re.search(r"\d+", dist_raw)
            district = int(dist_m.group(0)) if dist_m else None
            party_raw = row_lc.get("party") or ""
            party = "R" if "repub" in party_raw.lower() or party_raw.upper() == "R" else "D" if "dem" in party_raw.lower() or party_raw.upper() == "D" else party_raw or None
            mean = parse_float(row_lc.get("ideal_1d_mean") or row_lc.get("libcon") or row_lc.get("score"))
            ci_lo = parse_float(row_lc.get("ideal_1d_ci_lo") or row_lc.get("lower"))
            ci_up = parse_float(row_lc.get("ideal_1d_ci_up") or row_lc.get("upper"))
            lrl_id = match_lrl_id(by_seat, session, chamber, district, name)

            entries.append(
                {
                    "scorecardKey": f"rice_mark_jones_{session.lower()}",
                    "organization": "Rice University Baker Institute / Mark Jones (Texas Tribune)",
                    "session": session,
                    "chamber": chamber,
                    "district": district,
                    "memberName": name,
                    "party": party,
                    "lrlMemberId": lrl_id,
                    "metric": "ideal_1d_mean",
                    "scoreNumeric": mean,
                    "ciLow": ci_lo,
                    "ciHigh": ci_up,
                    "scoreRaw": str(mean) if mean is not None else None,
                    "sourceUrl": article_url,
                    "datasetUrl": csv_url,
                }
            )
            row_count += 1

        sources.append(
            {
                "key": f"rice_mark_jones_{session.lower()}_{chamber}_{chart_id}",
                "organization": "Rice University Baker Institute / Mark Jones (Texas Tribune)",
                "session": session,
                "chamber": chamber,
                "articleUrl": article_url,
                "datasetUrl": csv_url,
                "sha256": sha,
                "bytes": len(raw_csv),
                "fetchedAtUtc": fetched_at,
                "rowCount": row_count,
            }
        )

    return sources, entries


def collect_texas_alliance_for_life_89r(
    by_seat: dict[tuple[str, str, int], list[dict[str, Any]]],
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    raw, sha, fetched_at = fetch_bytes(TAL_89R_URL, timeout=25)
    body = raw.decode("utf-8", errors="replace")
    clean = re.sub(r"<(script|style)[^>]*>.*?</\1>", "", body, flags=re.I | re.S)
    text = html.unescape(re.sub(r"</?(?:li|p|div|tr|br)[^>]*>", "\n", clean, flags=re.I))
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"[ \t\xa0]+", " ", text)

    entries: list[dict[str, Any]] = []
    seen: set[tuple[str, int]] = set()
    # Pattern: "Rep. Daniel Alders (TX HD 6) 93%" or "Sen. Carol Alvarado (TX SD 6) 43%" or "N/A"
    pat = re.compile(
        r"(?:Rep\.?|Sen\.?|Speaker)\s+([^(]{2,60}?)\s*\(\s*TX\s+(HD|SD)\s+(\d+)\s*\)\s*(\d+%|N/?A)",
        re.I,
    )
    for m in pat.finditer(text):
        raw_name = re.sub(r"\b(?:Rep\.?|Sen\.?)\s*$", "", m.group(1)).strip()
        chamber = "house" if m.group(2).upper() == "HD" else "senate"
        district = int(m.group(3))
        if (chamber, district) in seen:
            continue
        seen.add((chamber, district))
        score_raw = m.group(4).strip()
        score_num = parse_float(score_raw)
        lrl_id = match_lrl_id(by_seat, "89R", chamber, district, raw_name)
        entries.append(
            {
                "scorecardKey": "texas_alliance_for_life_89r",
                "organization": "Texas Alliance for Life",
                "session": "89R",
                "chamber": chamber,
                "district": district,
                "memberName": raw_name,
                "party": None,
                "lrlMemberId": lrl_id,
                "metric": "pro_life_score_pct",
                "scoreNumeric": score_num,
                "ciLow": None,
                "ciHigh": None,
                "scoreRaw": score_raw,
                "sourceUrl": TAL_89R_URL,
                "datasetUrl": TAL_89R_URL,
            }
        )

    source = {
        "key": "texas_alliance_for_life_89r",
        "organization": "Texas Alliance for Life",
        "session": "89R",
        "chamber": "both",
        "articleUrl": TAL_89R_URL,
        "datasetUrl": TAL_89R_URL,
        "sha256": sha,
        "bytes": len(raw),
        "fetchedAtUtc": fetched_at,
        "rowCount": len(entries),
    }
    return source, entries


def main() -> int:
    by_seat = load_crosswalk_lookup()

    print("1) Collecting Rice University / Mark Jones 88R & 89R ideological rankings...", flush=True)
    rice_sources, rice_entries = collect_rice_mark_jones(by_seat)
    print(f"   Collected {len(rice_entries)} Rice/Mark Jones entries across {len(rice_sources)} datasets", flush=True)

    print("2) Collecting Texas Alliance for Life 89R legislative scorecard...", flush=True)
    tal_source, tal_entries = collect_texas_alliance_for_life_89r(by_seat)
    print(f"   Collected {len(tal_entries)} Texas Alliance for Life entries", flush=True)

    all_entries = rice_entries + tal_entries
    all_entries.sort(key=lambda e: (e["scorecardKey"], e["chamber"], e["district"] or 0, e["memberName"]))

    lrl_linked = sum(1 for e in all_entries if e["lrlMemberId"] is not None)
    unique_lrl = sorted({e["lrlMemberId"] for e in all_entries if e["lrlMemberId"] is not None})

    out = {
        "schemaVersion": "texas-stage1-scorecards-88r-89r-v1",
        "jurisdiction": "us-tx",
        "sessions": ["88R", "89R"],
        "collectedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "stage": "stage_1_evidence_collection",
        "sources": [*rice_sources, tal_source],
        "summary": {
            "totalScoreEntries": len(all_entries),
            "riceMarkJones89RCount": sum(1 for e in rice_entries if e["session"] == "89R"),
            "riceMarkJones88RCount": sum(1 for e in rice_entries if e["session"] == "88R"),
            "texasAllianceForLife89RCount": len(tal_entries),
            "lrlLinkedEntries": lrl_linked,
            "lrlLinkRate": round(lrl_linked / len(all_entries), 4) if all_entries else 1.0,
            "uniqueLrlMembersScored": len(unique_lrl),
        },
        "entries": all_entries,
    }

    date_tag = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d")
    out_path = DATA_TX / f"scorecards-88r-89r-{date_tag}.json"
    out_path.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    print(f"Saved {out_path.relative_to(REPO_ROOT)}: {out['summary']}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
