#!/usr/bin/env python3
"""
Texas Stage 1 Evidence Collector:
Official TLO Committee Hearing Witness Lists for 87R-89R Texas Gambling & Gaming Bills
from ftp://ftp.legis.state.tx.us/bills/{87R,88R,89R}/witlistbill/html/.

Captures committee name, hearing date, FOR / AGAINST / ON positions, testifying vs
registered-not-testifying witnesses, representing organizations, and SHA-256 provenance.
"""

from __future__ import annotations

import datetime as dt
import ftplib
import hashlib
import html
import io
import json
import re
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_TX = REPO_ROOT / "data" / "texas"

GAMBLING_BILLS_87R_89R = [
    # 87R (2021)
    ("87R", "HB2070"), ("87R", "HJR97"), ("87R", "HB1121"), ("87R", "HJR133"),
    ("87R", "SB736"), ("87R", "SJR49"), ("87R", "HB1565"), ("87R", "HB2873"),
    ("87R", "HB3394"), ("87R", "SB1809"), ("87R", "HB3470"),
    # 88R (2023)
    ("88R", "HB1942"), ("88R", "HJR102"), ("88R", "HB2843"), ("88R", "HJR155"),
    ("88R", "SB643"), ("88R", "HB1689"), ("88R", "HB2291"), ("88R", "HB3162"),
    ("88R", "SB715"), ("88R", "SJR17"), ("88R", "SJR39"), ("88R", "HB3828"),
    ("88R", "HB2138"), ("88R", "HB2303"),
    # 89R (2025)
    ("89R", "SB28"), ("89R", "SB3070"), ("89R", "SB1346"), ("89R", "HB1532"),
    ("89R", "HB1754"), ("89R", "HB1920"), ("89R", "HJR134"), ("89R", "HJR137"),
    ("89R", "SJR16"), ("89R", "SJR82"), ("89R", "HB4751"), ("89R", "SB1900"),
    ("89R", "HB2477"), ("89R", "HB3186"), ("89R", "HB4135"), ("89R", "HB4071"),
    ("89R", "HB4279"),
]

FOLDER_BY_PREFIX = {
    "HB": "house_bills",
    "SB": "senate_bills",
    "HJR": "house_joint_resolutions",
    "SJR": "senate_joint_resolutions",
    "HCR": "house_concurrent_resolutions",
    "SCR": "senate_concurrent_resolutions",
}


def bill_range_dir(prefix: str, num: int) -> str:
    lo = 1 if num < 100 else (num // 100) * 100
    hi = 99 if num < 100 else lo + 99
    return f"{prefix}{lo:05d}_{prefix}{hi:05d}"


def parse_witness_html(raw: bytes, session: str, bill: str, chamber: str, source_url: str, sha256: str, fetched_at: str) -> dict[str, Any]:
    text_html = raw.decode("windows-1252", errors="replace")
    clean = re.sub(r"<(script|style)[^>]*>.*?</\1>", "", text_html, flags=re.I | re.S)
    # Collapse each <p> into a single line so wrapped Word paragraphs stay intact!
    paras = re.findall(r"<p[^>]*>(.*?)</p>", clean, flags=re.I | re.S)
    lines: list[str] = []
    for p in paras:
        txt = html.unescape(re.sub(r"<[^>]+>", " ", p))
        txt = re.sub(r"[\s\xa0]+", " ", txt).strip()
        if txt:
            lines.append(txt)

    committee: str | None = None
    hearing_date: str | None = None
    mode = "testified"  # or "registered_not_testifying"
    position: str | None = None  # FOR / AGAINST / ON
    witnesses: list[dict[str, Any]] = []

    date_pat = re.compile(r"^(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4}", re.I)

    for i, line in enumerate(lines):
        if line in ("WITNESS LIST", "House Committee Report", "Senate Committee Report"):
            continue
        if re.match(r"^(?:HB|SB|HJR|SJR|HCR|SCR)\s*\d+$", line, re.I):
            continue
        if date_pat.match(line) and hearing_date is None:
            hearing_date = line
            if i > 0 and committee is None:
                prev = lines[i - 1]
                if not re.match(r"^(?:HB|SB|HJR|SJR|WITNESS|House|Senate)", prev, re.I):
                    committee = prev
            continue
        low = line.lower()
        if "registering, but not testifying" in low:
            mode = "registered_not_testifying"
            position = None
            continue
        if line.upper() in ("FOR:", "AGAINST:", "ON:"):
            position = line.upper().rstrip(":")
            continue
        if line.upper().startswith("FOR:"):
            position = "FOR"
            rest = line[4:].strip()
            if rest:
                witnesses.append({"position": position, "mode": mode, "entry": rest[:240]})
            continue
        if line.upper().startswith("AGAINST:"):
            position = "AGAINST"
            rest = line[8:].strip()
            if rest:
                witnesses.append({"position": position, "mode": mode, "entry": rest[:240]})
            continue
        if line.upper().startswith("ON:"):
            position = "ON"
            rest = line[3:].strip()
            if rest:
                witnesses.append({"position": position, "mode": mode, "entry": rest[:240]})
            continue

        if position is not None:
            if line.lower().startswith("printed on") or re.match(r"^page\s+\d+", line.lower()):
                continue
            # Extract representing organization inside parentheses if present
            org_m = re.findall(r"\(([^)]+)\)", line)
            orgs = [o.strip() for o in org_m if o.strip() and "also providing" not in o.lower()]
            witnesses.append(
                {
                    "position": position,
                    "mode": mode,
                    "entry": line[:240],
                    "organizations": orgs[:3],
                }
            )

    counts = {
        "FOR": sum(1 for w in witnesses if w["position"] == "FOR"),
        "AGAINST": sum(1 for w in witnesses if w["position"] == "AGAINST"),
        "ON": sum(1 for w in witnesses if w["position"] == "ON"),
        "testified": sum(1 for w in witnesses if w["mode"] == "testified"),
        "registeredNotTestifying": sum(1 for w in witnesses if w["mode"] == "registered_not_testifying"),
    }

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
    print("Collecting official 87R-89R Texas gambling committee witness lists via FTP...", flush=True)
    ftp = ftplib.FTP("ftp.legis.state.tx.us", timeout=20)
    ftp.login()

    dir_cache: dict[str, list[str]] = {}

    def list_dir(path: str) -> list[str]:
        if path in dir_cache:
            return dir_cache[path]
        try:
            names = ftp.nlst(path)
            basenames = [n.split("/")[-1] for n in names]
        except Exception:
            basenames = []
        dir_cache[path] = basenames
        return basenames

    records: list[dict[str, Any]] = []
    for session, bill in GAMBLING_BILLS_87R_89R:
        m = re.match(r"^([A-Z]+)(\d+)$", bill)
        if not m:
            continue
        prefix, num_s = m.group(1), m.group(2)
        num = int(num_s)
        folder = FOLDER_BY_PREFIX.get(prefix)
        if not folder:
            continue
        rng = bill_range_dir(prefix, num)
        dir_path = f"/bills/{session}/witlistbill/html/{folder}/{rng}"
        files = list_dir(dir_path)
        stem = f"{prefix}{num:05d}"
        matching = sorted(f for f in files if f.upper().startswith(stem))
        for fname in matching:
            ch_char = fname[len(stem) : len(stem) + 1].upper()
            chamber = "house" if ch_char == "H" else "senate" if ch_char == "S" else "unknown"
            full_path = f"{dir_path}/{fname}"
            buf = io.BytesIO()
            try:
                ftp.retrbinary(f"RETR {full_path}", buf.write)
                raw = buf.getvalue()
                if not raw:
                    continue
                sha = hashlib.sha256(raw).hexdigest()
                fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
                url = f"ftp://ftp.legis.state.tx.us{full_path}"
                rec = parse_witness_html(raw, session, bill, chamber, url, sha, fetched_at)
                records.append(rec)
            except Exception as exc:
                print(f"  WARN failed {full_path}: {exc}", flush=True)

    try:
        ftp.quit()
    except Exception:
        pass

    records.sort(key=lambda r: (r["session"], r["billIdentifier"], r["chamber"]))
    total_witnesses = sum(r["totalWitnesses"] for r in records)
    distinct_bills = sorted({f"{r['session']}:{r['billIdentifier']}" for r in records})

    out = {
        "schemaVersion": "texas-stage1-gambling-witness-lists-v1",
        "jurisdiction": "us-tx",
        "sessions": ["87R", "88R", "89R"],
        "collectedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "stage": "stage_1_evidence_collection",
        "summary": {
            "witnessListFilesCollected": len(records),
            "distinctBillsWithHearings": len(distinct_bills),
            "totalWitnessEntries": total_witnesses,
            "totalFor": sum(r["counts"]["FOR"] for r in records),
            "totalAgainst": sum(r["counts"]["AGAINST"] for r in records),
            "totalOn": sum(r["counts"]["ON"] for r in records),
        },
        "distinctBills": distinct_bills,
        "hearings": records,
    }

    date_tag = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d")
    out_path = DATA_TX / f"gambling-witness-lists-87r-89r-{date_tag}.json"
    out_path.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    print(f"Saved {out_path.relative_to(REPO_ROOT)}: {out['summary']}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
