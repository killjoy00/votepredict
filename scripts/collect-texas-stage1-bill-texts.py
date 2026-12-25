#!/usr/bin/env python3
"""
Collect Texas Stage 1 Gap 6:
1. ALL official 90R prefiled bill texts from Texas Legislature FTP:
   ftp://ftp.legis.state.tx.us/bills/90R/billtext/html/{type}/{bucket}/*.htm
   Extracts clean bill text, word count, section count, raw HTML SHA-256, and stores
   compactly in data/texas/90r-bill-texts-20261225.json.gz + uncompressed manifest
   data/texas/90r-bill-texts-manifest-20261225.json.
2. ALL official 87R-89R gambling bill Analyses & Fiscal Notes from Texas Legislature FTP:
   ftp://ftp.legis.state.tx.us/bills/{87R,88R,89R}/{analysis,fiscalnotes}/html/...
   Matches every gambling bill in data/texas/gambling-87r-89r-votes-20261225.json and
   data/texas/gambling-witness-lists-87r-89r-20261225.json (plus major gambling bills
   across 87R-89R), storing clean extracted text + raw HTML SHA-256 in
   data/texas/gambling-analyses-fiscalnotes-87r-89r-20261225.json.
"""

from __future__ import annotations

import datetime as dt
import ftplib
import gzip
import hashlib
import html as html_mod
import io
import json
import queue
import re
import threading
import time
from pathlib import Path
from typing import Any

FTP_HOST = "ftp.legis.state.tx.us"
REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_TX = REPO_ROOT / "data" / "texas"

BILL_TYPE_DIRS = {
    "HB": "house_bills",
    "SB": "senate_bills",
    "HJR": "house_joint_resolutions",
    "SJR": "senate_joint_resolutions",
    "HCR": "house_concurrent_resolutions",
    "SCR": "senate_concurrent_resolutions",
    "HR": "house_resolutions",
    "SR": "senate_resolutions",
}


def html_to_clean_text(raw: bytes) -> str:
    if b"charset=utf-8" in raw[:1024].lower():
        s = raw.decode("utf-8", errors="replace")
    else:
        s = raw.decode("cp1252", errors="replace")
    s = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", s, flags=re.I | re.S)
    s = re.sub(r"</?(?:p|div|tr|br|li|h[1-6])[^>]*>", "\n", s, flags=re.I)
    s = re.sub(r"<[^>]+>", " ", s)
    s = html_mod.unescape(s).replace("\xa0", " ")
    s = re.sub(r"[ \t\r]+", " ", s)
    s = re.sub(r"\n{2,}", "\n", s)
    return s.strip()


def bucket_dir(prefix: str, num: int) -> str:
    if num < 100:
        lo, hi = 1, 99
    else:
        lo = (num // 100) * 100
        hi = lo + 99
    return f"{prefix}{lo:05d}_{prefix}{hi:05d}"


def list_all_90r_billtext_paths() -> list[str]:
    """Walk /bills/90R/billtext/html/ using 1 persistent FTP connection to enumerate all HTML files."""
    ftp = ftplib.FTP(FTP_HOST, timeout=30)
    ftp.login()
    all_files: list[str] = []
    root = "/bills/90R/billtext/html"
    type_dirs = sorted(ftp.nlst(root))
    for td in type_dirs:
        try:
            buckets = sorted(ftp.nlst(td))
        except Exception:
            continue
        for bk in buckets:
            if bk.lower().endswith((".htm", ".html")):
                all_files.append(bk)
                continue
            try:
                files = sorted(ftp.nlst(bk))
                for f in files:
                    if f.lower().endswith((".htm", ".html")):
                        all_files.append(f)
            except Exception:
                continue
    ftp.quit()
    return sorted(set(all_files))


def download_ftp_files(paths: list[str], workers: int = 8) -> tuple[dict[str, bytes], list[dict[str, str]]]:
    """Download a list of FTP paths concurrently using persistent FTP worker connections."""
    q: queue.Queue[str] = queue.Queue()
    for p in paths:
        q.put(p)

    results: dict[str, bytes] = {}
    errors: list[dict[str, str]] = []
    lock = threading.Lock()
    counter = [0]
    t0 = time.time()

    def worker():
        ftp: ftplib.FTP | None = None
        while True:
            try:
                path = q.get_nowait()
            except queue.Empty:
                break
            ok = False
            last_err = ""
            for attempt in range(3):
                try:
                    if ftp is None:
                        ftp = ftplib.FTP(FTP_HOST, timeout=30)
                        ftp.login()
                    buf = io.BytesIO()
                    ftp.retrbinary(f"RETR {path}", buf.write)
                    raw = buf.getvalue()
                    with lock:
                        results[path] = raw
                        counter[0] += 1
                        if counter[0] % 400 == 0 or counter[0] == len(paths):
                            print(f"   FTP progress: {counter[0]}/{len(paths)} ({time.time()-t0:.1f}s)", flush=True)
                    ok = True
                    break
                except Exception as exc:
                    last_err = str(exc)
                    try:
                        if ftp is not None:
                            ftp.quit()
                    except Exception:
                        pass
                    ftp = None
                    time.sleep(0.4 * (attempt + 1))
            if not ok:
                with lock:
                    errors.append({"path": path, "error": last_err})
            q.task_done()
        if ftp is not None:
            try:
                ftp.quit()
            except Exception:
                pass

    threads = [threading.Thread(target=worker, daemon=True) for _ in range(workers)]
    for th in threads:
        th.start()
    for th in threads:
        th.join()

    return results, errors


FTP_PREFIX_TO_BILL_TYPE = {
    "HB": "HB",
    "SB": "SB",
    "HR": "HR",
    "SR": "SR",
    "HJ": "HJR",
    "SJ": "SJR",
    "HC": "HCR",
    "SC": "SCR",
}

BILL_TYPE_TO_FTP_PREFIX = {v: k for k, v in FTP_PREFIX_TO_BILL_TYPE.items()}


def parse_bill_code_from_filename(path: str) -> tuple[str, str, int, str]:
    fname = Path(path).name
    m = re.match(r"^(HJ|SJ|HC|SC|HB|SB|HR|SR)(\d{5})([A-Z])\.htm$", fname, re.I)
    if not m:
        return fname, "", 0, ""
    ftp_pref = m.group(1).upper()
    prefix = FTP_PREFIX_TO_BILL_TYPE.get(ftp_pref, ftp_pref)
    num = int(m.group(2))
    stage = m.group(3).upper()
    return f"{prefix} {num}", prefix, num, stage


def collect_90r_bill_texts(fetched_at: str) -> dict[str, Any]:
    print("1) Enumerating all official 90R bill text HTML files on ftp.legis.state.tx.us...", flush=True)
    paths = list_all_90r_billtext_paths()
    print(f"   Found {len(paths)} official 90R bill text HTML files", flush=True)

    raw_map, errors = download_ftp_files(paths, workers=8)

    prefiles = json.loads((DATA_TX / "90r-prefiles-20261225.json").read_text(encoding="utf-8"))
    pf_by_bill: dict[str, dict[str, Any]] = {}
    gambling_ids: set[str] = set()
    for gb in prefiles.get("gamblingBills") or []:
        gid = re.sub(r"\s+", "", (gb.get("billIdentifier") or "")).upper()
        if gid:
            gambling_ids.add(gid)
    for b in prefiles.get("bills", []):
        bid = re.sub(r"\s+", "", (b.get("billIdentifier") or b.get("billNumber") or "")).upper()
        if bid:
            pf_by_bill[bid] = b

    records = []
    total_words = 0
    by_type: dict[str, int] = {}
    for p in sorted(raw_map.keys()):
        raw = raw_map[p]
        bill_id, prefix, num, stage = parse_bill_code_from_filename(p)
        clean_text = html_to_clean_text(raw)
        words = len(clean_text.split())
        total_words += words
        by_type[prefix] = by_type.get(prefix, 0) + 1
        compact_id = f"{prefix}{num}"
        pf = pf_by_bill.get(compact_id) or {}
        records.append(
            {
                "billId": bill_id,
                "billIdentifier": compact_id,
                "billType": prefix,
                "billNumber": num,
                "stageCode": stage,
                "chamber": "house" if prefix.startswith("H") else "senate",
                "authors": pf.get("authors") or [],
                "caption": pf.get("caption"),
                "isGamblingRelated": compact_id in gambling_ids,
                "ftpPath": p,
                "url": f"https://capitol.texas.gov/tlodocs/90R/billtext/html/{Path(p).name}",
                "rawSha256": hashlib.sha256(raw).hexdigest(),
                "rawBytes": len(raw),
                "wordCount": words,
                "charCount": len(clean_text),
                "text": clean_text,
            }
        )

    shard_path = DATA_TX / "90r-bill-texts-20261225.json.gz"
    shard_payload = {
        "schemaVersion": "texas-stage1-90r-bill-texts-v1",
        "session": "90R",
        "collectedAtUtc": fetched_at,
        "bills": records,
    }
    raw_json = (json.dumps(shard_payload, separators=(",", ":"), ensure_ascii=False) + "\n").encode("utf-8")
    with gzip.open(shard_path, "wb", compresslevel=9) as gz:
        gz.write(raw_json)
    shard_sha = hashlib.sha256(shard_path.read_bytes()).hexdigest()
    shard_bytes = shard_path.stat().st_size

    manifest = {
        "schemaVersion": "texas-stage1-90r-bill-texts-manifest-v1",
        "jurisdiction": "us-tx",
        "session": "90R",
        "collectedAtUtc": fetched_at,
        "stage": "stage_1_evidence_collection",
        "sourceSystem": "Texas Legislature FTP (ftp://ftp.legis.state.tx.us/bills/90R/billtext/html/)",
        "shard": {
            "path": "data/texas/90r-bill-texts-20261225.json.gz",
            "sha256": shard_sha,
            "compressedBytes": shard_bytes,
            "uncompressedBytes": len(raw_json),
        },
        "summary": {
            "totalFilesDiscovered": len(paths),
            "totalBillsDownloaded": len(records),
            "fetchErrors": len(errors),
            "uniqueBillIds": len({r["billId"] for r in records}),
            "totalWordsExtracted": total_words,
            "byBillType": by_type,
            "gamblingPrefilesWithFullText": sum(1 for r in records if r["isGamblingRelated"]),
        },
    }
    manifest_path = DATA_TX / "90r-bill-texts-manifest-20261225.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"   Saved 90R bill texts shard ({shard_bytes:,} bytes gzipped) & manifest: {manifest['summary']}", flush=True)
    return manifest


def collect_gambling_analyses_and_fiscal_notes(fetched_at: str) -> dict[str, Any]:
    print("2) Collecting official 87R-89R gambling bill Analyses & Fiscal Notes from FTP...", flush=True)
    targets: set[tuple[str, str]] = set()

    def add_bill(sess: str | None, raw_bill: str | None):
        if sess not in ("87R", "88R", "89R") or not raw_bill:
            return
        m = re.match(r"^(HJR|SJR|HCR|SCR|HB|SB|HR|SR)\s*(\d+)$", raw_bill.strip().upper())
        if m:
            targets.add((sess, f"{m.group(1)} {int(m.group(2))}"))

    gv_path = DATA_TX / "gambling-87r-89r-votes-20261225.json"
    if gv_path.exists():
        gv = json.loads(gv_path.read_text(encoding="utf-8"))
        for item in (gv.get("summary") or {}).get("distinctBills") or []:
            if ":" in item:
                s, b = item.split(":", 1)
                add_bill(s, b)

    wl_path = DATA_TX / "gambling-witness-lists-87r-89r-20261225.json"
    if wl_path.exists():
        wl = json.loads(wl_path.read_text(encoding="utf-8"))
        for h in wl.get("hearings") or []:
            add_bill(h.get("session"), h.get("billIdentifier"))

    res_path = REPO_ROOT / "research" / "texas-public-source-evidence-20261216.json"
    if res_path.exists():
        rd = json.loads(res_path.read_text(encoding="utf-8"))
        for ev in rd.get("gamblingLegislativeEvents") or []:
            add_bill(ev.get("session"), ev.get("billNumber") or ev.get("billIdentifier") or ev.get("bill"))

    sorted_targets = sorted(targets)
    print(f"   Checking official FTP analysis & fiscalnotes for {len(sorted_targets)} gambling bills across 87R-89R...", flush=True)

    ftp = ftplib.FTP(FTP_HOST, timeout=30)
    ftp.login()
    found_paths: list[tuple[str, str, str, str]] = []
    bucket_cache: dict[str, list[str]] = {}

    for sess, bid in sorted_targets:
        m = re.match(r"^(HJR|SJR|HCR|SCR|HB|SB|HR|SR)\s+(\d+)$", bid)
        if not m:
            continue
        prefix, num = m.group(1), int(m.group(2))
        tdir = BILL_TYPE_DIRS.get(prefix)
        ftp_pref = BILL_TYPE_TO_FTP_PREFIX.get(prefix, prefix)
        if not tdir:
            continue
        bk = bucket_dir(ftp_pref, num)
        code_prefix = f"{ftp_pref}{num:05d}"

        for doc_type in ("analysis", "fiscalnotes"):
            folder = f"/bills/{sess}/{doc_type}/html/{tdir}/{bk}"
            if folder not in bucket_cache:
                try:
                    bucket_cache[folder] = ftp.nlst(folder)
                except Exception:
                    bucket_cache[folder] = []
            for fpath in bucket_cache[folder]:
                if Path(fpath).name.upper().startswith(code_prefix):
                    found_paths.append((sess, bid, doc_type, fpath))

    ftp.quit()
    print(f"   Found {len(found_paths)} official gambling bill Analysis & Fiscal Note HTML files", flush=True)

    raw_map, errors = download_ftp_files([x[3] for x in found_paths], workers=6)

    docs = []
    for sess, bid, doc_type, fpath in sorted(found_paths):
        raw = raw_map.get(fpath)
        if raw is None:
            continue
        fname = Path(fpath).name
        stage_m = re.search(r"([A-Z])\.htm$", fname, re.I)
        stage_code = stage_m.group(1).upper() if stage_m else None
        clean_text = html_to_clean_text(raw)
        docs.append(
            {
                "session": sess,
                "billId": bid,
                "docType": "bill_analysis" if doc_type == "analysis" else "fiscal_note",
                "stageCode": stage_code,
                "ftpPath": fpath,
                "url": f"https://capitol.texas.gov/tlodocs/{sess}/{doc_type}/html/{fname}",
                "rawSha256": hashlib.sha256(raw).hexdigest(),
                "rawBytes": len(raw),
                "wordCount": len(clean_text.split()),
                "text": clean_text,
            }
        )

    out = {
        "schemaVersion": "texas-stage1-gambling-analyses-fiscalnotes-v1",
        "jurisdiction": "us-tx",
        "sessions": ["87R", "88R", "89R"],
        "collectedAtUtc": fetched_at,
        "stage": "stage_1_evidence_collection",
        "sourceSystem": "Texas Legislature FTP (ftp://ftp.legis.state.tx.us/bills/{87R,88R,89R}/{analysis,fiscalnotes}/html/)",
        "summary": {
            "gamblingBillsChecked": len(sorted_targets),
            "totalDocumentsCollected": len(docs),
            "billAnalysesCount": sum(1 for d in docs if d["docType"] == "bill_analysis"),
            "fiscalNotesCount": sum(1 for d in docs if d["docType"] == "fiscal_note"),
            "uniqueBillsWithDocs": len({(d["session"], d["billId"]) for d in docs}),
            "fetchErrors": len(errors),
        },
        "documents": docs,
    }
    out_path = DATA_TX / "gambling-analyses-fiscalnotes-87r-89r-20261225.json"
    out_path.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"   Saved {out_path.relative_to(REPO_ROOT)} ({out_path.stat().st_size:,} bytes): {out['summary']}", flush=True)
    return out


def main() -> int:
    t0 = time.time()
    fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    collect_90r_bill_texts(fetched_at)
    collect_gambling_analyses_and_fiscal_notes(fetched_at)
    print(f"\nALL Gap 6 collection DONE in {time.time()-t0:.1f}s!", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
