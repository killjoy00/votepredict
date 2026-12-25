#!/usr/bin/env python3
"""
Collect Texas Stage 1 Gap #6:
  1) Retry the 3 previously errored 87R-89R committee minutes HTML files out of 3,191
     and merge any recovered files/votes into committee-votes-87r-89r-20261225.json.gz
     (or explicitly document exact HTTP error codes in manifest if genuinely unavailable).
  2) Enumerate ALL official 87R-89R committee witness-list HTML files across all bill types
     from ftp://ftp.legis.state.tx.us/bills/{87R,88R,89R}/witlistbill/html/
     and build a compact, complete catalog + manifest.

Outputs:
  - Updates data/texas/committee-votes-87r-89r-20261225.json.gz & manifest (if recovered or error receipts added)
  - data/texas/witness-lists-catalog-87r-89r-20261225.json.gz
  - data/texas/witness-lists-catalog-manifest-87r-89r-20261225.json
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import ftplib
import gzip
import hashlib
import importlib.util
import json
import re
import time
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_TX = REPO_ROOT / "data" / "texas"

SESSIONS = ["87R", "88R", "89R"]
BILL_TYPE_DIRS = [
    ("house_bills", "HB", "house"),
    ("house_concurrent_resolutions", "HCR", "house"),
    ("house_joint_resolutions", "HJR", "house"),
    ("house_resolutions", "HR", "house"),
    ("senate_bills", "SB", "senate"),
    ("senate_concurrent_resolutions", "SCR", "senate"),
    ("senate_joint_resolutions", "SJR", "senate"),
    ("senate_resolutions", "SR", "senate"),
]

WIT_FILE_RE = re.compile(r"^([A-Z]{2,3})0*(\d+)([HS])\.htm$", re.I)


def load_module(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, str(path))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def retry_missing_committee_minutes() -> dict[str, Any]:
    print("1) Checking & retrying any missing/errored 87R-89R committee minutes HTML files...", flush=True)
    cmte_mod = load_module("tx_cmte", REPO_ROOT / "scripts" / "collect-texas-stage1-committee-votes.py")

    shard_path = DATA_TX / "committee-votes-87r-89r-20261225.json.gz"
    manifest_path = DATA_TX / "committee-votes-manifest-87r-89r-20261225.json"

    with gzip.open(shard_path, "rt", encoding="utf-8") as f:
        shard = json.load(f)
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    existing_urls = {f["url"].lower() for f in shard.get("files", [])}

    # Re-enumerate all 87R-89R minutes paths
    cmte_jobs = []
    for sess in SESSIONS:
        for ch in ("H", "S"):
            for code, name in cmte_mod.get_committees(sess, ch):
                cmte_jobs.append((sess, ch, code, name))

    all_map: dict[str, tuple[str, str, str, str, str]] = {}
    def list_one(j):
        sess, ch, code, name = j
        leg_num = int(sess[:2])
        u = f"https://capitol.texas.gov/Committees/MeetingsByCmte.aspx?Leg={leg_num}&Chamber={ch}&CmteCode={code}"
        h = cmte_mod.fetch_bytes(u).decode("utf-8", errors="replace")
        paths = sorted(set(re.findall(rf"tlodocs/{sess}/minutes/html/[^\"'<>\s]+", h, re.I)))
        return (sess, "house" if ch == "H" else "senate", code, name, paths)

    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as ex:
        for sess, chamber, code, name, paths in ex.map(list_one, cmte_jobs):
            for p in paths:
                all_map.setdefault(p.lower(), (sess, chamber, code, name, p))

    missing_jobs = [
        job for job in all_map.values()
        if f"https://capitol.texas.gov/{job[4].lstrip('/')}".lower() not in existing_urls
    ]
    print(f"   Re-enumerated {len(all_map)} total minutes paths; {len(missing_jobs)} missing from shard", flush=True)

    recovered_files = []
    recovered_votes = []
    still_failed = []

    if missing_jobs:
        idx, idx_any, cmte89_members = cmte_mod.load_crosswalk()
        for job in missing_jobs:
            sess, chamber, code, name, rel_path = job
            url = f"https://capitol.texas.gov/{rel_path.lstrip('/')}"
            res = cmte_mod.process_minutes_file(job, idx, idx_any, cmte89_members)
            if "error" in res:
                still_failed.append({"session": sess, "chamber": chamber, "committeeCode": code, "url": url, "error": res["error"]})
                print(f"   STILL FAILED: {url} -> {res['error']}", flush=True)
            else:
                recovered_files.append(res["file"])
                recovered_votes.extend(res["votes"])
                print(f"   RECOVERED: {url} -> {len(res['votes'])} committee votes", flush=True)

    if recovered_files:
        shard["files"].extend(recovered_files)
        shard["votes"].extend(recovered_votes)
        shard["files"].sort(key=lambda x: (x["session"], x["chamber"], x["url"]))
        shard["votes"].sort(key=lambda x: (x["session"], x["chamber"], x["committeeCode"], x.get("date") or "", x["seq"]))

        raw_json = json.dumps(shard, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        with gzip.open(shard_path, "wb", compresslevel=9) as gz:
            gz.write(raw_json)
        shard_sha = hashlib.sha256(shard_path.read_bytes()).hexdigest()

        # Recompute manifest summary counts
        votes = shard["votes"]
        house_votes = [v for v in votes if v["chamber"] == "house"]
        senate_votes = [v for v in votes if v["chamber"] == "senate"]
        house_verified = sum(1 for v in house_votes if v.get("tallyVerified"))
        total_ballots = 0
        linked_ballots = 0
        for v in house_votes:
            for b in v.get("ballots") or []:
                total_ballots += 1
                if b.get("id") is not None:
                    linked_ballots += 1

        by_sc = {}
        for sess in SESSIONS:
            for ch in ("house", "senate"):
                vs = [v for v in votes if v["session"] == sess and v["chamber"] == ch]
                nb = sum(len(v.get("ballots") or []) for v in vs)
                by_sc[f"{sess}_{ch}"] = {"rollCalls": len(vs), "namedBallots": nb}

        manifest["shard"] = {
            "path": "data/texas/committee-votes-87r-89r-20261225.json.gz",
            "sha256": shard_sha,
            "compressedBytes": shard_path.stat().st_size,
            "uncompressedBytes": len(raw_json),
        }
        manifest["summary"]["totalMinutesFilesAttempted"] = len(all_map)
        manifest["summary"]["totalMinutesFilesFetched"] = len(shard["files"])
        manifest["summary"]["fetchErrors"] = len(still_failed)
        manifest["summary"]["totalCommitteeRollCalls"] = len(votes)
        manifest["summary"]["houseCommitteeRollCalls"] = len(house_votes)
        manifest["summary"]["senateCommitteeRollCalls"] = len(senate_votes)
        manifest["summary"]["houseTallyVerifiedCount"] = house_verified
        manifest["summary"]["houseTallyVerificationRate"] = round(house_verified / max(len(house_votes), 1), 6)
        manifest["summary"]["totalHouseNamedBallots"] = total_ballots
        manifest["summary"]["lrlLinkedHouseBallots"] = linked_ballots
        manifest["summary"]["lrlLinkRate"] = round(linked_ballots / max(total_ballots, 1), 6)
        manifest["summary"]["uniqueBillsVoted"] = len({(v["session"], v.get("billId") or v.get("bill")) for v in votes if (v.get("billId") or v.get("bill"))})
        manifest["summary"]["bySessionChamber"] = by_sc

    manifest["retryAudit"] = {
        "auditedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "recoveredFiles": len(recovered_files),
        "recoveredRollCalls": len(recovered_votes),
        "remainingUnavailableFiles": still_failed,
    }
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return manifest["retryAudit"]


def enumerate_witness_lists() -> dict[str, Any]:
    print("\n2) Enumerating ALL 87R-89R official committee witness lists from ftp.legis.state.tx.us...", flush=True)
    t0 = time.time()
    fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    ftp = ftplib.FTP("ftp.legis.state.tx.us", timeout=30)
    ftp.login()

    records: list[dict[str, Any]] = []
    by_session: dict[str, dict[str, Any]] = {}

    for sess in SESSIONS:
        sess_count = 0
        sess_bills: set[str] = set()
        sess_by_type: Counter[str] = Counter()
        for dir_name, bill_prefix, origin_chamber in BILL_TYPE_DIRS:
            root_path = f"/bills/{sess}/witlistbill/html/{dir_name}"
            try:
                buckets = ftp.nlst(root_path)
            except ftplib.error_perm:
                continue
            for bucket in buckets:
                bpath = bucket if bucket.startswith("/") else f"{root_path}/{bucket}"
                try:
                    files = ftp.nlst(bpath)
                except ftplib.error_perm:
                    continue
                for fpath in files:
                    fname = fpath.rsplit("/", 1)[-1]
                    m = WIT_FILE_RE.match(fname)
                    if not m:
                        continue
                    pref = bill_prefix
                    num = int(m.group(2))
                    hear_ch_code = m.group(3).upper()
                    hearing_chamber = "house" if hear_ch_code == "H" else "senate"
                    bill_id = f"{pref} {num}"
                    full_ftp = fpath if fpath.startswith("/") else f"{bpath}/{fname}"
                    tlo_url = f"https://capitol.texas.gov/tlodocs/{sess}/witlistbill/html/{fname}"
                    records.append(
                        {
                            "session": sess,
                            "billId": bill_id,
                            "billType": pref,
                            "originChamber": origin_chamber,
                            "hearingChamber": hearing_chamber,
                            "fileName": fname,
                            "tloUrl": tlo_url,
                            "ftpPath": full_ftp,
                        }
                    )
                    sess_count += 1
                    sess_bills.add(bill_id)
                    sess_by_type[pref] += 1
        by_session[sess] = {
            "witnessListFiles": sess_count,
            "uniqueBillsWithWitnessList": len(sess_bills),
            "byBillType": dict(sorted(sess_by_type.items())),
        }
        print(
            f"   {sess}: {sess_count:,} witness-list files across {len(sess_bills):,} unique bills ({time.time()-t0:.1f}s)",
            flush=True,
        )

    ftp.quit()

    records.sort(key=lambda r: (r["session"], r["billType"], int(r["billId"].split()[1]), r["hearingChamber"]))

    shard_path = DATA_TX / "witness-lists-catalog-87r-89r-20261225.json.gz"
    shard_payload = {
        "schemaVersion": "texas-stage1-witness-lists-catalog-87r-89r-v1",
        "collectedAtUtc": fetched_at,
        "sessions": SESSIONS,
        "records": records,
    }
    raw_json = json.dumps(shard_payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    with gzip.open(shard_path, "wb", compresslevel=9) as gz:
        gz.write(raw_json)
    shard_sha = hashlib.sha256(shard_path.read_bytes()).hexdigest()

    manifest = {
        "schemaVersion": "texas-stage1-witness-lists-catalog-manifest-v1",
        "jurisdiction": "us-tx",
        "collectedAtUtc": fetched_at,
        "stage": "stage_1_evidence_collection",
        "sourceSystem": "Texas Legislature Online official FTP witness lists (ftp://ftp.legis.state.tx.us/bills/{87R,88R,89R}/witlistbill/html/)",
        "shard": {
            "path": "data/texas/witness-lists-catalog-87r-89r-20261225.json.gz",
            "sha256": shard_sha,
            "compressedBytes": shard_path.stat().st_size,
            "uncompressedBytes": len(raw_json),
        },
        "summary": {
            "totalWitnessListFiles": len(records),
            "totalUniqueSessionBills": len({(r["session"], r["billId"]) for r in records}),
            "houseHearingLists": sum(1 for r in records if r["hearingChamber"] == "house"),
            "senateHearingLists": sum(1 for r in records if r["hearingChamber"] == "senate"),
            "bySession": by_session,
        },
    }
    manifest_path = DATA_TX / "witness-lists-catalog-manifest-87r-89r-20261225.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(
        f"DONE witness catalog in {time.time()-t0:.1f}s! {len(records):,} official witness-list HTML files "
        f"across {manifest['summary']['totalUniqueSessionBills']:,} unique session-bills -> {shard_path.name} ({shard_path.stat().st_size:,} B)",
        flush=True,
    )
    return manifest["summary"]


def main() -> int:
    retry_res = retry_missing_committee_minutes()
    wit_res = enumerate_witness_lists()
    print("\nSummary:", json.dumps({"retryAudit": retry_res, "witnessCatalog": wit_res}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
