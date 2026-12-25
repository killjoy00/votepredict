#!/usr/bin/env python3
"""
Texas Stage 1 Evidence Collector:
Recovers the final 719 missing 86R-89R Texas bill history XMLs listed in
research/source-archives/2026-12-16/texas-wave-twelve-public-originals/missing-only-targets.json
directly from ftp://ftp.legis.state.tx.us/.

Stores parsed bill metadata + actions + authors + SHA-256 of each official XML
in a compact gzipped recovery shard plus an uncompressed provenance manifest.
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import ftplib
import gzip
import hashlib
import io
import json
import re
import subprocess
import time
import urllib.parse
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_TX = REPO_ROOT / "data" / "texas"


def load_missing_targets() -> dict[str, Any]:
    out = subprocess.check_output(
        [
            "gh",
            "api",
            "repos/killjoy00/votepredict/contents/research/source-archives/2026-12-16/texas-wave-twelve-public-originals/missing-only-targets.json?ref=research/texas-history-originals-20261215",
            "--jq",
            ".content",
        ],
        text=True,
    )
    import base64

    return json.loads(base64.b64decode(out).decode("utf-8"))


def parse_bill_history_xml(raw_xml: bytes, session: str, bill: str, source_url: str, sha256: str, fetched_at: str) -> dict[str, Any]:
    root = ET.fromstring(raw_xml)
    caption = (root.findtext("caption") or "").strip()
    authors_raw = (root.findtext("authors") or "").strip()
    coauthors_raw = (root.findtext("coauthors") or "").strip()
    sponsors_raw = (root.findtext("sponsors") or "").strip()
    cosponsors_raw = (root.findtext("cosponsors") or "").strip()
    last_action = (root.findtext("lastaction") or "").strip()

    def split_pipe(s: str) -> list[str]:
        return [p.strip() for p in s.split("|") if p.strip()] if s else []

    actions: list[dict[str, Any]] = []
    record_votes: list[dict[str, Any]] = []
    for act in root.findall(".//action"):
        act_date = (act.findtext("date") or "").strip()
        act_desc = (act.findtext("description") or "").strip()
        act_num = (act.findtext("actionNumber") or "").strip()
        comm = (act.findtext("comment") or "").strip()
        actions.append(
            {
                "actionNumber": act_num,
                "date": act_date,
                "description": act_desc,
                **({"comment": comm} if comm else {}),
            }
        )
        rv_m = re.search(r"RV#(\d+)", f"{act_desc} {comm}", re.I)
        if rv_m:
            record_votes.append({"actionNumber": act_num, "date": act_date, "recordNumber": int(rv_m.group(1)), "description": act_desc})

    committees: list[dict[str, str]] = []
    for cmte in root.findall(".//committee"):
        cname = (cmte.findtext("name") or "").strip()
        cstatus = (cmte.findtext("status") or "").strip()
        if cname:
            committees.append({"name": cname, "status": cstatus})

    subjects = [(s.text or "").strip() for s in root.findall(".//subject") if (s.text or "").strip()]

    return {
        "session": session,
        "bill": bill,
        "caption": caption,
        "authors": split_pipe(authors_raw),
        "coauthors": split_pipe(coauthors_raw),
        "sponsors": split_pipe(sponsors_raw),
        "cosponsors": split_pipe(cosponsors_raw),
        "lastAction": last_action,
        "committees": committees,
        "subjects": subjects,
        "actionCount": len(actions),
        "actions": actions,
        "recordVotes": record_votes,
        "sourceUrl": source_url,
        "sourceSha256": sha256,
        "sourceBytes": len(raw_xml),
        "fetchedAtUtc": fetched_at,
    }


def fetch_ftp_batch(targets: list[dict[str, Any]], worker_id: int) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Each worker maintains one persistent FTP connection to ftp.legis.state.tx.us for speed & politeness."""
    recovered: list[dict[str, Any]] = []
    failed: list[dict[str, Any]] = []
    ftp: ftplib.FTP | None = None

    def connect() -> ftplib.FTP:
        c = ftplib.FTP("ftp.legis.state.tx.us", timeout=20)
        c.login()
        return c

    for item in targets:
        url = item["historySourceUrl"]
        parsed = urllib.parse.urlparse(url)
        ftp_path = urllib.parse.unquote(parsed.path)
        success = False
        last_err = ""
        for attempt in range(3):
            try:
                if ftp is None:
                    ftp = connect()
                buf = io.BytesIO()
                ftp.retrbinary(f"RETR {ftp_path}", buf.write)
                raw = buf.getvalue()
                if not raw:
                    raise RuntimeError("Empty FTP response")
                sha = hashlib.sha256(raw).hexdigest()
                fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
                rec = parse_bill_history_xml(raw, item["session"], item["bill"], url, sha, fetched_at)
                recovered.append(rec)
                success = True
                break
            except Exception as exc:
                last_err = str(exc)
                # Try uppercase session folder if lowercase failed (e.g. /bills/86r/ vs /bills/86R/)
                if attempt == 0 and re.search(r"/bills/\d+r/", ftp_path):
                    ftp_path = re.sub(r"(/bills/\d+)r/", r"\1R/", ftp_path)
                try:
                    if ftp is not None:
                        ftp.close()
                except Exception:
                    pass
                ftp = None
                time.sleep(0.5 * (attempt + 1))
        if not success:
            failed.append(
                {
                    "session": item["session"],
                    "bill": item["bill"],
                    "url": url,
                    "status": item.get("status"),
                    "error": last_err,
                }
            )

    if ftp is not None:
        try:
            ftp.quit()
        except Exception:
            pass
    return recovered, failed


def main() -> int:
    print("Loading missing-only-targets.json from archive branch...", flush=True)
    plan = load_missing_targets()
    targets = plan["missing"]
    print(f"Total targets to recover: {len(targets)}", flush=True)

    # Split round-robin across 8 persistent FTP workers
    n_workers = 8
    chunks: list[list[dict[str, Any]]] = [[] for _ in range(n_workers)]
    for idx, t in enumerate(targets):
        chunks[idx % n_workers].append(t)

    all_recovered: list[dict[str, Any]] = []
    all_failed: list[dict[str, Any]] = []

    with concurrent.futures.ThreadPoolExecutor(max_workers=n_workers) as pool:
        futs = [pool.submit(fetch_ftp_batch, chunk, wid) for wid, chunk in enumerate(chunks) if chunk]
        for fut in concurrent.futures.as_completed(futs):
            rec, fail = fut.result()
            all_recovered.extend(rec)
            all_failed.extend(fail)

    all_recovered.sort(key=lambda r: (r["session"], int(re.sub(r"\D", "", r["bill"]) or "0"), r["bill"]))
    all_failed.sort(key=lambda r: (r["session"], r["bill"]))

    by_session_rec: dict[str, int] = {}
    for r in all_recovered:
        by_session_rec[r["session"]] = by_session_rec.get(r["session"], 0) + 1
    by_session_fail: dict[str, int] = {}
    for f in all_failed:
        by_session_fail[f["session"]] = by_session_fail.get(f["session"], 0) + 1

    date_tag = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d")
    shard_path = DATA_TX / f"bill-histories-recovery-{date_tag}.json.gz"
    shard_payload = {
        "schemaVersion": "texas-stage1-bill-histories-recovery-v1",
        "jurisdiction": "us-tx",
        "collectedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "bills": all_recovered,
    }
    raw_bytes = (json.dumps(shard_payload, separators=(",", ":")) + "\n").encode("utf-8")
    with gzip.open(shard_path, "wb", compresslevel=9) as gz:
        gz.write(raw_bytes)
    shard_sha = hashlib.sha256(shard_path.read_bytes()).hexdigest()

    rec_reg = sum(v for k, v in by_session_rec.items() if k in ("87R", "88R", "89R"))
    rec_86 = by_session_rec.get("86R", 0)

    manifest = {
        "schemaVersion": "texas-stage1-bill-histories-recovery-manifest-v1",
        "jurisdiction": "us-tx",
        "collectedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "stage": "stage_1_evidence_collection",
        "shardFile": f"data/texas/{shard_path.name}",
        "shardBytes": shard_path.stat().st_size,
        "shardSha256": shard_sha,
        "summary": {
            "targetsAttempted": len(targets),
            "recoveredTotal": len(all_recovered),
            "failedTotal": len(all_failed),
            "recoveredBySession": by_session_rec,
            "failedBySession": by_session_fail,
            "cumulative87Rto89RComplete": plan["completeRegular"] + rec_reg,
            "cumulative87Rto89RTotal": 23692,
            "cumulative86RComplete": plan["completeTargeted2019"] + rec_86,
            "cumulative86RTotal": 4775,
        },
        "failed": all_failed,
    }
    manifest_path = DATA_TX / f"bill-histories-recovery-manifest-{date_tag}.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    print("\n=== BILL HISTORIES RECOVERY SUMMARY ===", flush=True)
    print(json.dumps(manifest["summary"], indent=2), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
