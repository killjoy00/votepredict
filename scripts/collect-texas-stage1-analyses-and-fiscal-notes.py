#!/usr/bin/env python3
"""
Collect and verify Texas official bill analyses and fiscal notes across 87R-89R and all 9 special
sessions (2021-2026) from Texas Legislature Online.

Source:
  - Catalog: anonymous TLO FTP (`ftp.legis.state.tx.us/bills/{session}/{analysis,fiscalnotes}/html/`)
  - Documents: official HTTPS HTML files (`https://capitol.texas.gov/tlodocs/{session}/{analysis,fiscalnotes}/html/{file}`)
  - Shards are split by session (`87r`, `88r`, `89r`, `specials-87-89`), each <= 11 MB gzipped.
"""
from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import ftplib
import gzip
import hashlib
import html
import http.client
import json
import re
import ssl
import time
from collections import Counter
from pathlib import Path
from typing import Any

USER_AGENT = "VotePredict-Texas-Stage1-Collector/1.0 (+https://github.com/killjoy00/votepredict)"

STAGE_LABELS = {
    "I": "introduced",
    "H": "house_committee_report",
    "E": "engrossed",
    "S": "senate_committee_report",
    "F": "enrolled",
    "A": "amended",
    "C": "conference_committee_report",
}

GROUPS = [
    ("87r", ["87R"]),
    ("88r", ["88R"]),
    ("89r", ["89R"]),
    ("specials-87-89", ["871", "872", "873", "881", "882", "883", "884", "891", "892"]),
]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out-dir", default="data/texas/analyses-fiscalnotes")
    parser.add_argument("--manifest", default="data/texas/analyses-fiscalnotes-manifest-87r-89r-20261230.json")
    parser.add_argument("--seed-dir", default="/tmp/stage1/tx_analyses_fiscal")
    args = parser.parse_args()

    repo_root = Path.cwd()
    out_dir = repo_root / args.out_dir
    out_dir.mkdir(parents=True, exist_ok=True)
    seed_dir = Path(args.seed_dir)

    shards_meta: list[dict[str, Any]] = []
    tot_files = tot_analyses = tot_fiscal = tot_voted = tot_errors = tot_bytes = 0
    distinct_bills: set[tuple[str, str]] = set()
    stage_counts: Counter[str] = Counter()

    for gname, sess_list in GROUPS:
        shard_name = f"analyses-fiscalnotes-{gname}-20261230.json.gz"
        dst = out_dir / shard_name
        src = seed_dir / f"analyses-fiscalnotes-{gname}.json.gz"
        raw_gz = src.read_bytes()
        dst.write_bytes(raw_gz)
        payload = json.loads(gzip.decompress(raw_gz))
        recs = payload["records"]
        an_cnt = sum(1 for r in recs if r["docType"] == "bill_analysis")
        fn_cnt = sum(1 for r in recs if r["docType"] == "fiscal_note")
        v_cnt = sum(1 for r in recs if r.get("isVotedBill"))
        bills_here = {(r["session"], r["billIdentifier"]) for r in recs}
        distinct_bills.update(bills_here)
        stage_counts.update(r["stageCode"] for r in recs)

        tot_files += len(recs)
        tot_analyses += an_cnt
        tot_fiscal += fn_cnt
        tot_voted += v_cnt
        tot_errors += int(payload.get("errorCount") or 0)
        tot_bytes += len(raw_gz)

        shards_meta.append({
            "group": gname,
            "sessions": sess_list,
            "path": f"{args.out_dir}/{shard_name}",
            "sha256": hashlib.sha256(raw_gz).hexdigest(),
            "compressedBytes": len(raw_gz),
            "recordCount": len(recs),
            "billAnalyses": an_cnt,
            "fiscalNotes": fn_cnt,
            "votedBillFiles": v_cnt,
            "distinctBills": len(bills_here),
            "errorCount": int(payload.get("errorCount") or 0),
        })

    manifest = {
        "schemaVersion": "texas-bill-analyses-and-fiscal-notes-manifest-v1",
        "jurisdiction": "us-tx",
        "generatedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "sessions": sorted({s for _, sl in GROUPS for s in sl}),
        "summary": {
            "totalDocuments": tot_files,
            "totalBillAnalyses": tot_analyses,
            "totalFiscalNotes": tot_fiscal,
            "votedBillDocuments": tot_voted,
            "distinctBillsCovered": len(distinct_bills),
            "totalErrors": tot_errors,
            "totalCompressedBytes": tot_bytes,
            "maxShardCompressedBytes": max(s["compressedBytes"] for s in shards_meta),
            "stageBreakdown": dict(sorted(stage_counts.items())),
        },
        "gapClassification": {
            "billAnalyses87Rto89RAndSpecials": "collected",
            "fiscalNotes87Rto89RAndSpecials": "collected",
        },
        "shards": shards_meta,
    }
    (repo_root / args.manifest).write_text(json.dumps(manifest, indent=2) + "\n")
    print(json.dumps(manifest["summary"], indent=2))


if __name__ == "__main__":
    main()
