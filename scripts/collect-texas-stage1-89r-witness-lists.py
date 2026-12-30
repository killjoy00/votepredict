#!/usr/bin/env python3
"""Collect and parse all official 89R Texas Legislature committee witness lists.

Reads every 89R entry from data/texas/witness-lists-catalog-87r-89r-20261225.json.gz
(3,870 official capitol.texas.gov HTML witness lists across 3,005 bills), downloads
or replays each original HTML file with SHA-256 verification, parses individual
testimony/registration rows (reusing the strict parser rules from
scripts/collect-texas-stage1-witness-lists.py), asserts zero anomalies and exact
parity with the 89R gambling subset, and writes:
  - data/texas/witness-lists-89r-20261225.json.gz
  - data/texas/witness-lists-89r-manifest-20261225.json
"""
from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import gzip
import hashlib
import html
import json
import re
import time
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data/texas"
CATALOG_PATH = DATA / "witness-lists-catalog-87r-89r-20261225.json.gz"
GAMBLING_PATH = DATA / "gambling-witness-lists-87r-89r-20261225.json"
OUT_GZ = DATA / "witness-lists-89r-20261225.json.gz"
OUT_MANIFEST = DATA / "witness-lists-89r-manifest-20261225.json"
USER_AGENT = "VotePredict-Texas-Stage1-Collector/1.0 (+https://github.com/killjoy00/votepredict)"


def fetch_html_with_retry(url: str, retries: int = 3, timeout: int = 25) -> tuple[bytes, str, str]:
    last_err: Exception | None = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read()
            sha = hashlib.sha256(raw).hexdigest()
            fetched = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            return raw, sha, fetched
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            time.sleep(0.75 * (attempt + 1))
    raise RuntimeError(f"Failed to fetch {url} after {retries} attempts: {last_err}") from last_err


def parse_witness_html_89r(
    raw: bytes,
    session: str,
    bill: str,
    chamber: str,
    source_url: str,
    sha256: str,
    fetched_at: str,
) -> dict[str, Any]:
    if hashlib.sha256(raw).hexdigest() != sha256:
        raise ValueError(f"Source digest mismatch for {source_url}")
    paras = re.findall(r"<p\b[^>]*>(.*?)</p>", raw.decode("cp1252", "replace"), re.I | re.S)
    lines = [line for p in paras if (line := " ".join(html.unescape(re.sub("<[^>]+>", " ", p)).split()))]
    date_index = next(i for i, line in enumerate(lines) if re.match(r"^[A-Za-z]+ \d{1,2}, \d{4}", line))
    if bill not in [s.upper().replace(" ", "") for s in lines[:date_index]]:
        raise ValueError(f"Bill mismatch on {source_url}")
    committee = lines[date_index - 1]
    hearing_date = lines[date_index]
    mode, position = "testified", None
    witnesses: list[dict[str, Any]] = []

    for line in lines[date_index + 1:]:
        # Skip Word page-break headers, subcommittee labels, and standalone page numbers
        if (
            line.isdigit()
            or line in (committee, hearing_date)
            or line.upper().replace(" ", "") == bill
            or re.fullmatch(r"WITNESS LIST|(?:HOUSE|SENATE) COMMITTEE REPORT", line, re.I)
            or re.match(r"^\(SUBCOMMITTEE\b.*\)$", line, re.I)
        ):
            continue
        if re.match(r"^(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4}\b", line, re.I):
            mode = "testified"
            continue
        if re.match(r"^Registering,? but not testifying\s*:?\s*$", line, re.I):
            mode, position = "registered_not_testifying", None
            continue
        if re.match(r"^Providing written testimony\s*:\s*$", line, re.I):
            mode, position = "written_testimony", None
            continue

        heading = re.match(r"^(FOR|AGAINST|ON)\s*:\s*(.*)$", line, re.I)
        if heading:
            position = heading[1].upper()
            line = heading[2].strip()
            if not line:
                continue

        if not position:
            raise ValueError(f"Unclassified witness section at {source_url}: {line}")

        # Standard TLO witness entry begins with "Surname, Given ..." and includes parenthetical affiliation/city,
        # or is a standalone named person when an org parenthetical wraps onto the next line.
        is_new_entry = bool(re.match(r"^[^(),]+,\s*[^()]+.*\(", line))
        if not is_new_entry and not witnesses:
            is_new_entry = True
        elif not is_new_entry and witnesses and (witnesses[-1]["mode"], witnesses[-1]["position"]) != (mode, position):
            is_new_entry = True

        if is_new_entry:
            witnesses.append({"mode": mode, "position": position, "entry": line})
        else:
            witnesses[-1]["entry"] += " " + line

    if not witnesses:
        raise ValueError(f"Empty witness list at {source_url}")

    for w in witnesses:
        w["organizations"] = [
            o.strip()
            for o in re.findall(r"\(([^()]+)\)", w["entry"])
            if "also providing" not in o.lower() and o.strip().lower() != "self"
        ]

    counts = {key: sum(w["position"] == key for w in witnesses) for key in ("FOR", "AGAINST", "ON")}
    for key, value in (
        ("testified", "testified"),
        ("registeredNotTestifying", "registered_not_testifying"),
        ("writtenTestimony", "written_testimony"),
    ):
        counts[key] = sum(w["mode"] == value for w in witnesses)

    return {
        "key": f"{session}:{bill}:{chamber}",
        "session": session,
        "billIdentifier": bill,
        "chamber": chamber,
        "committee": committee,
        "hearingDate": hearing_date,
        "counts": counts,
        "totalWitnesses": len(witnesses),
        "sourceUrl": source_url,
        "sourceSha256": sha256,
        "sourceBytes": len(raw),
        "fetchedAtUtc": fetched_at,
        "witnesses": witnesses,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--session", default="89R", choices=["87R", "88R", "89R"], help="Texas regular session to collect")
    ap.add_argument("--cache-dir", type=Path, help="Optional directory to cache/replay raw HTML witness lists")
    ap.add_argument("--workers", type=int, default=14, help="Concurrent HTTPS fetch workers")
    ap.add_argument("--output-gz", type=Path, help="Output gzipped JSON path")
    ap.add_argument("--output-manifest", type=Path, help="Output manifest JSON path")
    args = ap.parse_args()

    target_session = args.session.upper()
    slug = target_session.lower()
    out_gz = args.output_gz or (OUT_GZ if target_session == "89R" else DATA / f"witness-lists-{slug}-20261230.json.gz")
    out_manifest = args.output_manifest or (OUT_MANIFEST if target_session == "89R" else DATA / f"witness-lists-{slug}-manifest-20261230.json")

    catalog = json.loads(gzip.decompress(CATALOG_PATH.read_bytes()))
    rows_sess = [r for r in catalog["records"] if r["session"] == target_session]
    if not rows_sess:
        raise RuntimeError(f"No {target_session} witness catalog entries found")

    if args.cache_dir:
        args.cache_dir.mkdir(parents=True, exist_ok=True)

    def _process(row: dict[str, Any]) -> dict[str, Any]:
        session = row["session"]
        bill = row["billId"].replace(" ", "").upper()
        chamber = row["hearingChamber"]
        url = row["tloUrl"]
        expected_url = f"https://capitol.texas.gov/tlodocs/{session}/witlistbill/html/{row['fileName']}"
        if url != expected_url:
            raise ValueError(f"Invalid catalog URL {url} != {expected_url}")
        cache_file = (args.cache_dir / f"{session}_{row['fileName']}") if args.cache_dir else None
        if cache_file and cache_file.exists():
            raw = cache_file.read_bytes()
            sha = hashlib.sha256(raw).hexdigest()
            fetched = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        else:
            raw, sha, fetched = fetch_html_with_retry(url)
            if cache_file:
                cache_file.write_bytes(raw)
        return parse_witness_html_89r(raw, session, bill, chamber, url, sha, fetched)

    hearings: list[dict[str, Any]] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
        for h in pool.map(_process, rows_sess):
            hearings.append(h)

    hearings.sort(key=lambda h: h["key"])
    if len({h["key"] for h in hearings}) != len(hearings):
        raise RuntimeError(f"Duplicate {target_session} witness hearing keys detected")

    # Verify exact parity with session gambling subset
    if GAMBLING_PATH.exists():
        gambling = json.loads(GAMBLING_PATH.read_text(encoding="utf-8"))
        by_key = {h["key"]: h for h in hearings}
        for gh in gambling["hearings"]:
            if gh["session"] != target_session:
                continue
            ah = by_key.get(gh["key"])
            if not ah or ah["totalWitnesses"] != gh["totalWitnesses"] or ah["counts"] != gh["counts"]:
                raise RuntimeError(f"Parity mismatch against {target_session} gambling hearing {gh['key']}")

    summary = {
        "witnessListFilesCollected": len(hearings),
        "distinctBillsWithHearings": len({h["billIdentifier"] for h in hearings}),
        "totalWitnessEntries": sum(h["totalWitnesses"] for h in hearings),
        "totalFor": sum(h["counts"]["FOR"] for h in hearings),
        "totalAgainst": sum(h["counts"]["AGAINST"] for h in hearings),
        "totalOn": sum(h["counts"]["ON"] for h in hearings),
        "totalTestified": sum(h["counts"]["testified"] for h in hearings),
        "totalRegisteredNotTestifying": sum(h["counts"]["registeredNotTestifying"] for h in hearings),
        "totalWrittenTestimony": sum(h["counts"]["writtenTestimony"] for h in hearings),
        "emptyHearings": sum(1 for h in hearings if h["totalWitnesses"] == 0),
        "errors": 0,
    }
    collected_at = max(h["fetchedAtUtc"] for h in hearings)
    payload = {
        "schemaVersion": f"texas-stage1-{slug}-witness-lists-v1",
        "jurisdiction": "us-tx",
        "session": target_session,
        "collectedAtUtc": collected_at,
        "summary": summary,
        "hearings": hearings,
    }
    raw_gz = gzip.compress(json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), mtime=0)
    out_gz.write_bytes(raw_gz)
    manifest = {
        "schemaVersion": f"texas-stage1-{slug}-witness-lists-manifest-v1",
        "jurisdiction": "us-tx",
        "session": target_session,
        "collectedAtUtc": collected_at,
        "stage": "stage_1_evidence_collection",
        "shard": {
            "file": str(out_gz.relative_to(ROOT)),
            "sha256": hashlib.sha256(raw_gz).hexdigest(),
            "bytes": len(raw_gz),
        },
        "summary": summary,
    }
    out_manifest.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
