#!/usr/bin/env python3
"""
Collect and verify Texas historical bill texts across 87R-89R, 9 special sessions (2021-2026),
and 86R (2019), capturing every published version (I=introduced, H=house_committee_report,
E=engrossed, S=senate_committee_report, F=enrolled) from Texas Legislature Online.

Source:
  - Catalog: anonymous TLO FTP directory listing (`ftp.legis.state.tx.us/bills/{session}/billtext/html/`)
  - Documents: official HTTPS HTML files (`https://capitol.texas.gov/tlodocs/{session}/billtext/html/{file}`)
  - Shards are split by session and voted/unvoted scope so every committed `.json.gz` stays well
    under GitHub's 100 MB file limit (max shard ~25 MB).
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

VERSION_LABELS = {
    "I": "introduced",
    "H": "house_committee_report",
    "E": "engrossed",
    "S": "senate_committee_report",
    "F": "enrolled",
}

GROUPS = [
    ("87r-voted", ["87R"], True),
    ("87r-unvoted", ["87R"], False),
    ("88r-voted", ["88R"], True),
    ("88r-unvoted", ["88R"], False),
    ("89r-voted", ["89R"], True),
    ("89r-unvoted", ["89R"], False),
    ("specials-87-89-voted", ["871", "872", "873", "881", "882", "883", "884", "891", "892"], True),
    ("specials-87-89-unvoted", ["871", "872", "873", "881", "882", "883", "884", "891", "892"], False),
    ("86r-all", ["86R"], None),
]


def load_voted_bills(repo_root: Path) -> set[tuple[str, str]]:
    voted: set[tuple[str, str]] = set()
    for fn in [
        "data/texas/votes/87r-house-votes.json.gz",
        "data/texas/votes/87r-senate-votes.json.gz",
        "data/texas/votes/88r-house-votes.json.gz",
        "data/texas/votes/88r-senate-votes.json.gz",
        "data/texas/votes/89r-house-votes.json.gz",
        "data/texas/votes/89r-senate-votes.json.gz",
    ]:
        for v in json.loads(gzip.decompress((repo_root / fn).read_bytes()))["votes"]:
            b = (v.get("billIdentifier") or "").replace(" ", "").upper()
            if b:
                voted.add((v["session"].upper(), b))
    sf = json.loads(gzip.decompress((repo_root / "data/texas/special-sessions-votes-87-89-20261225.json.gz").read_bytes()))
    for v in sf["floorVotes"]:
        b = (v.get("billIdentifier") or "").replace(" ", "").upper()
        if b:
            voted.add((v["session"].upper(), b))
    cv = json.loads(gzip.decompress((repo_root / "data/texas/committee-votes-87r-89r-20261225.json.gz").read_bytes()))
    for v in cv["votes"]:
        b = (v.get("billId") or "").replace(" ", "").upper()
        if b:
            voted.add((v["session"].upper(), b))
    return voted


def list_ftp_session(sess: str) -> list[str]:
    ftp = ftplib.FTP("ftp.legis.state.tx.us", timeout=30)
    ftp.login()
    files: list[str] = []
    base = f"bills/{sess}/billtext/html"
    try:
        for ch in ftp.nlst(base):
            if ch.lower().endswith((".htm", ".html")):
                files.append(ch)
                continue
            for rg in ftp.nlst(ch):
                if rg.lower().endswith((".htm", ".html")):
                    files.append(rg)
                    continue
                for f in ftp.nlst(rg):
                    if f.lower().endswith((".htm", ".html")):
                        files.append(f)
    finally:
        ftp.quit()
    return sorted(files)


def parse_fname(path: str) -> tuple[str | None, str | None, str]:
    leaf = path.rsplit("/", 1)[-1]
    m = re.match(r"^([A-Z]+)0*(\d+)([A-Z])\.htm", leaf, re.I)
    if not m:
        return None, None, leaf
    return f"{m.group(1).upper()}{int(m.group(2))}", m.group(3).upper(), leaf


def extract_clean_text(raw_bytes: bytes) -> str:
    s = raw_bytes.decode("utf-8", "replace")
    s = re.sub(r"<script[^>]*>.*?</script>|<style[^>]*>.*?</style>", " ", s, flags=re.I | re.S)
    s = re.sub(r"<br\s*/?>|</p>|</div>|</tr>|</li>|</h\d>", "\n", s, flags=re.I)
    s = re.sub(r"<[^>]+>", " ", s)
    s = html.unescape(s).replace("\xa0", " ")
    lines = [re.sub(r"[ \t]+", " ", l).strip() for l in s.splitlines()]
    return "\n".join(l for l in lines if l)


def fetch_batch(items: list[tuple[str, str, str, str, bool]]) -> list[dict[str, Any]]:
    ctx = ssl.create_default_context()
    conn = None
    out: list[dict[str, Any]] = []
    for sess, bill, ver, leaf, is_voted in items:
        url_path = f"/tlodocs/{sess}/billtext/html/{leaf}"
        url = f"https://capitol.texas.gov{url_path}"
        ok = False
        last_err = None
        for attempt in range(4):
            try:
                if conn is None:
                    conn = http.client.HTTPSConnection("capitol.texas.gov", timeout=30, context=ctx)
                conn.request("GET", url_path, headers={"User-Agent": USER_AGENT, "Connection": "keep-alive"})
                resp = conn.getresponse()
                raw = resp.read()
                if resp.status == 200:
                    text = extract_clean_text(raw)
                    out.append({
                        "session": sess,
                        "billIdentifier": bill,
                        "versionCode": ver,
                        "versionLabel": VERSION_LABELS.get(ver, ver.lower()),
                        "isVotedBill": is_voted,
                        "sourceUrl": url,
                        "sourceSha256": hashlib.sha256(raw).hexdigest(),
                        "sourceBytes": len(raw),
                        "fetchedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                        "charCount": len(text),
                        "wordCount": len(text.split()),
                        "text": text,
                    })
                    ok = True
                    break
                last_err = f"http_{resp.status}"
                if resp.status == 404:
                    break
                conn.close()
                conn = None
                time.sleep(0.5 * (attempt + 1))
            except Exception as exc:
                last_err = str(exc)
                if conn:
                    try:
                        conn.close()
                    except Exception:
                        pass
                conn = None
                time.sleep(0.8 * (attempt + 1))
        if not ok:
            out.append({"session": sess, "billIdentifier": bill, "versionCode": ver, "sourceUrl": url, "error": last_err})
    if conn:
        try:
            conn.close()
        except Exception:
            pass
    return out


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out-dir", default="data/texas/bill-texts")
    parser.add_argument("--manifest", default="data/texas/historical-bill-texts-manifest-86r-89r-20261230.json")
    parser.add_argument("--seed-dir", default="", help="Optional directory containing already-fetched bill-texts-*.json.gz shards")
    parser.add_argument("--workers", type=int, default=8)
    args = parser.parse_args()

    repo_root = Path.cwd()
    out_dir = repo_root / args.out_dir
    out_dir.mkdir(parents=True, exist_ok=True)
    voted = load_voted_bills(repo_root)

    shards_meta: list[dict[str, Any]] = []
    total_files = 0
    total_errors = 0
    total_bytes = 0
    distinct_bills_all: set[tuple[str, str]] = set()
    versions_total: Counter[str] = Counter()
    sessions_all = sorted({s for _, sl, _ in GROUPS for s in sl})
    ftp_cache: dict[str, list[str]] = {}

    for gname, sess_list, mode in GROUPS:
        shard_name = f"bill-texts-{gname}-20261230.json.gz"
        dst = out_dir / shard_name
        seed_src = Path(args.seed_dir) / f"bill-texts-{gname}.json.gz" if args.seed_dir else None
        if seed_src and seed_src.exists():
            raw_gz = seed_src.read_bytes()
            dst.write_bytes(raw_gz)
            payload = json.loads(gzip.decompress(raw_gz))
        else:
            items: list[tuple[str, str, str, str, bool]] = []
            for s in sess_list:
                if s not in ftp_cache:
                    ftp_cache[s] = list_ftp_session(s)
                for f in ftp_cache[s]:
                    b, ver, leaf = parse_fname(f)
                    if not b or not ver:
                        continue
                    is_v = (s, b) in voted
                    if mode is True and not is_v:
                        continue
                    if mode is False and is_v:
                        continue
                    items.append((s, b, ver, leaf, is_v))
            chunks = [items[i::args.workers] for i in range(args.workers)]
            recs: list[dict[str, Any]] = []
            with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
                for part in pool.map(fetch_batch, chunks):
                    recs.extend(part)
            recs.sort(key=lambda r: (r["session"], r["billIdentifier"], r["versionCode"]))
            ok_recs = [r for r in recs if not r.get("error")]
            errs = [r for r in recs if r.get("error")]
            payload = {
                "schemaVersion": "texas-historical-bill-texts-v1",
                "group": gname,
                "sessions": sess_list,
                "scope": "voted_bills_all_published_versions" if mode is True else ("unvoted_bills_all_published_versions" if mode is False else "all_published_versions"),
                "collectedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "recordCount": len(ok_recs),
                "errorCount": len(errs),
                "records": ok_recs,
                "errors": errs,
            }
            raw_gz = gzip.compress(json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), mtime=0)
            dst.write_bytes(raw_gz)

        ok_recs = payload["records"]
        v_cnt = Counter(r["versionCode"] for r in ok_recs)
        versions_total.update(v_cnt)
        bills_here = {(r["session"], r["billIdentifier"]) for r in ok_recs}
        distinct_bills_all.update(bills_here)
        total_files += len(ok_recs)
        total_errors += int(payload.get("errorCount") or 0)
        total_bytes += len(raw_gz)

        shards_meta.append({
            "group": gname,
            "sessions": sess_list,
            "scope": payload.get("scope"),
            "path": f"{args.out_dir}/{shard_name}",
            "sha256": hashlib.sha256(raw_gz).hexdigest(),
            "compressedBytes": len(raw_gz),
            "recordCount": len(ok_recs),
            "errorCount": int(payload.get("errorCount") or 0),
            "distinctBills": len(bills_here),
            "versions": dict(sorted(v_cnt.items())),
        })

    manifest = {
        "schemaVersion": "texas-historical-bill-texts-manifest-v1",
        "jurisdiction": "us-tx",
        "generatedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "sessions": sessions_all,
        "summary": {
            "totalVersionedBillTexts": total_files,
            "totalErrors": total_errors,
            "totalDistinctSessionBills": len(distinct_bills_all),
            "votedBillsWindow87Rto89RFiles": sum(s["recordCount"] for s in shards_meta if s["group"].endswith("-voted")),
            "unvotedBillsWindow87Rto89RFiles": sum(s["recordCount"] for s in shards_meta if s["group"].endswith("-unvoted")),
            "session86RFiles": sum(s["recordCount"] for s in shards_meta if s["group"] == "86r-all"),
            "totalCompressedBytes": total_bytes,
            "maxShardCompressedBytes": max(s["compressedBytes"] for s in shards_meta),
            "versionsBreakdown": dict(sorted(versions_total.items())),
        },
        "gapClassification": {
            "historicalBillTexts87Rto89RAndSpecialsVoted": "collected",
            "historicalBillTexts87Rto89RAndSpecialsUnvoted": "collected",
            "historicalBillTexts86R": "collected",
        },
        "shards": shards_meta,
    }
    (repo_root / args.manifest).write_text(json.dumps(manifest, indent=2) + "\n")
    print(json.dumps(manifest["summary"], indent=2))


if __name__ == "__main__":
    main()
