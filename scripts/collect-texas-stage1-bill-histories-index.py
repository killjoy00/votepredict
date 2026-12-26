#!/usr/bin/env python3
"""
Collect Texas Stage 1 Gap #5: Compact, Searchable 86R-89R (plus 87th-89th Special Sessions)
Official Bill-History Index on `main` from official Texas Legislature Online FTP reports:
  ftp://ftp.legis.state.tx.us/bills/{session}/reports/
    - housefiled.htm, senatefiled.htm
    - passed.htm, signedbygov.htm, vetoedbygov.htm, filedwogovsign.htm

Outputs:
  - data/texas/bill-histories-index-86r-89r-20261225.json.gz
  - data/texas/bill-histories-index-manifest-86r-89r-20261225.json
"""

from __future__ import annotations

import datetime as dt
import ftplib
import gzip
import hashlib
import html
import io
import json
import re
import time
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_TX = REPO_ROOT / "data" / "texas"

REGULAR_SESSIONS = ["86R", "87R", "88R", "89R"]
SPECIAL_SESSIONS = ["871", "872", "873", "881", "882", "883", "884", "891", "892"]
ALL_SESSIONS = REGULAR_SESSIONS + SPECIAL_SESSIONS

TABLE_RE = re.compile(r"<table\b[^>]*>(.*?)</table>", re.I | re.S)
BILL_LINK_RE = re.compile(r'History\.aspx\?LegSess=([^&"\']+)&(?:amp;)?Bill=([^"\'>]+)["\'][^>]*>(.*?)</a>', re.I | re.S)
TAG_RE = re.compile(r"<[^>]+>")
DATE_PREFIX_RE = re.compile(r"^(\d{2})/(\d{2})/(\d{4})\s+(.*)$")


def clean_text(raw: str) -> str:
    txt = TAG_RE.sub(" ", raw)
    txt = html.unescape(txt)
    return re.sub(r"\s+", " ", txt).strip()


def split_people(raw: str) -> list[str]:
    if not raw:
        return []
    return [p.strip() for p in raw.split("|") if p.strip()]


ROW_DIV_RE = re.compile(r'<div\s+class="row"[^>]*>(.*?)</div>\s*(?=<div\s+class="row"|$)', re.I | re.S)
DIV_CELL_RE = re.compile(r'<div\s+class="bill-search-result-(?:label|data)"[^>]*>(.*?)</div>', re.I | re.S)


def parse_filed_report(raw_bytes: bytes, session: str) -> list[dict[str, Any]]:
    text = raw_bytes.decode("cp1252", errors="replace")
    bills: list[dict[str, Any]] = []

    def append_bill(bill_code_param: str, bill_display: str, author_raw: str, sponsor_raw: str, last_action_raw: str, caption_raw: str):
        if not bill_display:
            bill_display = bill_code_param
        last_action_date = None
        last_action_text = last_action_raw
        dm = DATE_PREFIX_RE.match(last_action_raw)
        if dm:
            last_action_date = f"{dm.group(3)}-{dm.group(1)}-{dm.group(2)}"
            last_action_text = dm.group(4).strip()

        prefix = bill_display.split()[0].upper() if bill_display else ""
        chamber = "house" if prefix.startswith("H") else ("senate" if prefix.startswith("S") else "unknown")

        bills.append(
            {
                "session": session,
                "billId": bill_display,
                "billCode": bill_code_param,
                "chamber": chamber,
                "authors": split_people(author_raw),
                "sponsors": split_people(sponsor_raw),
                "lastActionDate": last_action_date,
                "lastAction": last_action_text,
                "caption": caption_raw,
                "historyUrl": f"https://capitol.texas.gov/BillLookup/History.aspx?LegSess={session}&Bill={bill_code_param}",
            }
        )

    # Format 1: Legacy <table> layout (86R-89R, 871-891)
    # Note: TLO emits self-closing spacer cells like `<td width="13%" />` before Last Action & Caption!
    td_cell_re = re.compile(r"<td\b[^>]*/>|<td\b[^>]*>(.*?)</td>", re.I | re.S)
    for tm in TABLE_RE.finditer(text):
        block = tm.group(1)
        bm = BILL_LINK_RE.search(block)
        if not bm:
            continue
        bill_code_param = bm.group(2).strip()
        bill_display = clean_text(bm.group(3))

        author_raw = sponsor_raw = last_action_raw = caption_raw = ""
        for row_m in re.finditer(r"<tr[^>]*>(.*?)</tr>", block, re.I | re.S):
            cells = [clean_text(m.group(1) or "") for m in td_cell_re.finditer(row_m.group(1))]
            if len(cells) < 3:
                continue
            label = cells[1].rstrip(":").strip().lower()
            val = cells[2]
            if label == "author":
                author_raw = val
            elif label == "sponsor":
                sponsor_raw = val
            elif label == "last action":
                last_action_raw = val
            elif label == "caption":
                caption_raw = val
        append_bill(bill_code_param, bill_display, author_raw, sponsor_raw, last_action_raw, caption_raw)

    # Format 2: Modern TLO HTML5 <div class="bill-search-results"><div class="row">... layout (used in 892+)
    if not bills and 'class="bill-search-results"' in text.lower():
        chunks = re.split(r'<div\s+class="row"[^>]*>', text, flags=re.I)[1:]
        for chunk in chunks:
            bm = BILL_LINK_RE.search(chunk)
            if not bm:
                continue
            bill_code_param = bm.group(2).strip()
            bill_display = clean_text(bm.group(3))
            cells = [clean_text(c) for c in DIV_CELL_RE.findall(chunk)]
            author_raw = sponsor_raw = last_action_raw = caption_raw = ""
            i = 0
            while i < len(cells):
                lbl = cells[i].rstrip(":").strip().lower()
                if lbl in ("author", "sponsor", "last action", "caption") and i + 1 < len(cells):
                    val = cells[i + 1]
                    if lbl == "author":
                        author_raw = val
                    elif lbl == "sponsor":
                        sponsor_raw = val
                    elif lbl == "last action":
                        last_action_raw = val
                    elif lbl == "caption":
                        caption_raw = val
                    i += 2
                else:
                    i += 1
            append_bill(bill_code_param, bill_display, author_raw, sponsor_raw, last_action_raw, caption_raw)

    return bills


def parse_bill_codes_from_report(raw_bytes: bytes) -> set[str]:
    text = raw_bytes.decode("cp1252", errors="replace")
    codes = set()
    for m in BILL_LINK_RE.finditer(text):
        codes.add(m.group(2).strip().upper())
    return codes


def ftp_download(ftp: ftplib.FTP, remote_path: str) -> bytes | None:
    buf = io.BytesIO()
    try:
        ftp.retrbinary(f"RETR {remote_path}", buf.write)
        return buf.getvalue()
    except ftplib.error_perm:
        return None


def main() -> int:
    t0 = time.time()
    fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    print("Connecting to ftp.legis.state.tx.us...", flush=True)
    ftp = ftplib.FTP("ftp.legis.state.tx.us", timeout=30)
    ftp.login()

    all_bills: list[dict[str, Any]] = []
    source_files: list[dict[str, Any]] = []
    by_session: dict[str, dict[str, int]] = {}

    for sess in ALL_SESSIONS:
        base_dir = f"/bills/{sess}/reports"
        sess_bills_map: dict[str, dict[str, Any]] = {}

        for fname in ("housefiled.htm", "senatefiled.htm"):
            rpath = f"{base_dir}/{fname}"
            raw = ftp_download(ftp, rpath)
            if raw is None:
                continue
            sha = hashlib.sha256(raw).hexdigest()
            parsed = parse_filed_report(raw, sess)
            source_files.append(
                {
                    "session": sess,
                    "report": fname,
                    "url": f"ftp://ftp.legis.state.tx.us{rpath}",
                    "bytes": len(raw),
                    "sha256": sha,
                    "billsParsed": len(parsed),
                }
            )
            for b in parsed:
                sess_bills_map[b["billCode"].upper()] = b

        # Disposition flags from official status reports
        status_sets: dict[str, set[str]] = {}
        for key, fname in (
            ("passed", "passed.htm"),
            ("signed", "signedbygov.htm"),
            ("vetoed", "vetoedbygov.htm"),
            ("filedWithoutSig", "filedwogovsign.htm"),
            ("effectiveImmed", "effectiveimmed.htm"),
            ("effectiveSept1", "effectivesept1.htm"),
            ("effectiveJan1", "effectivejan1.htm"),
            ("effective90", "effective90days.htm"),
        ):
            rpath = f"{base_dir}/{fname}"
            raw = ftp_download(ftp, rpath)
            if raw is None:
                status_sets[key] = set()
                continue
            sha = hashlib.sha256(raw).hexdigest()
            codes = parse_bill_codes_from_report(raw)
            status_sets[key] = codes
            source_files.append(
                {
                    "session": sess,
                    "report": fname,
                    "url": f"ftp://ftp.legis.state.tx.us{rpath}",
                    "bytes": len(raw),
                    "sha256": sha,
                    "billsListed": len(codes),
                }
            )

        passed_cnt = signed_cnt = vetoed_cnt = fws_cnt = 0
        for code_u, b in sorted(sess_bills_map.items()):
            la_l = (b.get("lastAction") or "").lower()
            is_passed = code_u in status_sets["passed"]
            is_vetoed = code_u in status_sets["vetoed"] or "vetoed by the governor" in la_l
            is_fws = code_u in status_sets["filedWithoutSig"] or "filed without the governor" in la_l
            is_effective_statute = (
                code_u in status_sets["effectiveImmed"]
                or code_u in status_sets["effectiveSept1"]
                or code_u in status_sets["effectiveJan1"]
                or code_u in status_sets["effective90"]
                or bool(re.search(r"\be effective\b|effective immediately|effective on |signed by the governor|see remarks for effective date", la_l))
            )
            is_signed = (code_u in status_sets["signed"] or (is_effective_statute and not is_fws and not is_vetoed and not code_u.startswith(("HJR", "SJR", "HCR", "SCR", "HR", "SR"))))
            if is_vetoed:
                disp = "vetoed"
                vetoed_cnt += 1
            elif is_fws:
                disp = "filed_without_signature"
                fws_cnt += 1
            elif is_signed:
                disp = "signed"
                signed_cnt += 1
            elif is_passed:
                disp = "passed_other"
            else:
                disp = "did_not_pass"
            if is_passed or is_signed or is_vetoed or is_fws:
                is_passed = True
                passed_cnt += 1
            b["passedBothChambers"] = is_passed
            b["disposition"] = disp
            all_bills.append(b)

        by_session[sess] = {
            "totalFiled": len(sess_bills_map),
            "houseFiled": sum(1 for b in sess_bills_map.values() if b["chamber"] == "house"),
            "senateFiled": sum(1 for b in sess_bills_map.values() if b["chamber"] == "senate"),
            "passedBothChambers": passed_cnt,
            "signedByGov": signed_cnt,
            "vetoedByGov": vetoed_cnt,
            "filedWithoutSignature": fws_cnt,
        }
        print(
            f"  {sess}: filed={len(sess_bills_map):5d} | passed={passed_cnt:4d} | signed={signed_cnt:4d} | vetoed={vetoed_cnt:3d}",
            flush=True,
        )

    ftp.quit()

    # Overlay any verified captions, last-action dates, and XML SHA-256 hashes from:
    # (a) data/texas/bill-histories-recovery-20261225.json.gz on main
    # (b) 35 archived XML ZIPs on research/texas-history-originals-20261215 (f5c1b647) if fetched in git
    bill_lookup = {(b["session"].upper(), b["billCode"].upper()): b for b in all_bills}
    rec_path = DATA_TX / "bill-histories-recovery-20261225.json.gz"
    recovery_enriched = 0
    if rec_path.exists():
        rec_doc = json.loads(gzip.decompress(rec_path.read_bytes()).decode("utf-8"))
        for rb in rec_doc.get("bills", []):
            key = (str(rb.get("session", "")).upper(), re.sub(r"\s+", "", str(rb.get("billId", ""))).upper())
            target = bill_lookup.get(key)
            if not target:
                continue
            if not target.get("caption") and rb.get("caption"):
                target["caption"] = rb["caption"]
            if not target.get("lastActionDate") and rb.get("lastActionDate"):
                target["lastActionDate"] = rb["lastActionDate"]
            if not target.get("lastAction") and rb.get("lastAction"):
                target["lastAction"] = rb["lastAction"]
            if rb.get("xmlSha256"):
                target["xmlSha256"] = rb["xmlSha256"]
            recovery_enriched += 1

    xml_archive_enriched = 0
    import subprocess
    import zipfile
    try:
        git_zips = subprocess.check_output(
            ["git", "ls-tree", "-r", "--name-only", "f5c1b647", "research/source-archives"],
            cwd=str(REPO_ROOT),
            stderr=subprocess.DEVNULL,
            text=True,
        ).splitlines()
        bill_attr_re = re.compile(r'<billhistory\b[^>]*\bbill="(\d+)\(([R\d]+)\)\s+([A-Z]+)\s+(\d+)"', re.I)
        caption_re = re.compile(r"<caption\b[^>]*>(.*?)</caption>", re.I | re.S)
        lastact_re = re.compile(r"<lastaction\b[^>]*>(.*?)</lastaction>", re.I | re.S)
        for zpath in sorted(z for z in git_zips if z.endswith(".zip")):
            zbytes = subprocess.check_output(["git", "show", f"f5c1b647:{zpath}"], cwd=str(REPO_ROOT))
            with zipfile.ZipFile(io.BytesIO(zbytes)) as zf:
                for member in zf.namelist():
                    if not member.endswith(".xml"):
                        continue
                    stem = Path(member).stem
                    xml_raw = zf.read(member)
                    xml_sha = hashlib.sha256(xml_raw).hexdigest()
                    if re.fullmatch(r"[a-f0-9]{64}", stem) and stem != xml_sha:
                        continue
                    xml_txt = xml_raw.decode("utf-8", errors="replace")
                    bm = bill_attr_re.search(xml_txt)
                    if not bm:
                        continue
                    sess_code = f"{bm.group(1)}{bm.group(2).upper()}"
                    bcode = f"{bm.group(3).upper()}{int(bm.group(4))}"
                    target = bill_lookup.get((sess_code, bcode))
                    if not target:
                        continue
                    if not target.get("xmlSha256"):
                        target["xmlSha256"] = xml_sha
                        xml_archive_enriched += 1
                    if not target.get("caption"):
                        cm = caption_re.search(xml_txt)
                        if cm:
                            target["caption"] = clean_text(cm.group(1))
                    if not target.get("lastActionDate"):
                        lm = lastact_re.search(xml_txt)
                        if lm:
                            la_txt = clean_text(lm.group(1))
                            dm = DATE_PREFIX_RE.match(la_txt)
                            if dm:
                                target["lastActionDate"] = f"{dm.group(3)}-{dm.group(1)}-{dm.group(2)}"
                                if not target.get("lastAction"):
                                    target["lastAction"] = dm.group(4).strip()
        print(
            f"  Enriched from recovery shard ({recovery_enriched:,}) & f5c1b647 XML archives ({xml_archive_enriched:,} verified XML SHA-256 hashes)",
            flush=True,
        )
    except Exception as err:
        print(f"  Note: skipped f5c1b647 XML archive overlay ({err})", flush=True)

    with_caption = sum(1 for b in all_bills if b.get("caption"))
    with_last_action_date = sum(1 for b in all_bills if b.get("lastActionDate"))
    with_xml_sha = sum(1 for b in all_bills if b.get("xmlSha256"))

    shard_path = DATA_TX / "bill-histories-index-86r-89r-20261225.json.gz"
    shard_payload = {
        "schemaVersion": "texas-stage1-bill-histories-index-86r-89r-v1",
        "collectedAtUtc": fetched_at,
        "sessions": ALL_SESSIONS,
        "bills": all_bills,
    }
    raw_json = json.dumps(shard_payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    with gzip.open(shard_path, "wb", compresslevel=9) as gz:
        gz.write(raw_json)
    shard_sha = hashlib.sha256(shard_path.read_bytes()).hexdigest()

    regular_total = sum(by_session[s]["totalFiled"] for s in REGULAR_SESSIONS)
    special_total = sum(by_session[s]["totalFiled"] for s in SPECIAL_SESSIONS)

    manifest = {
        "schemaVersion": "texas-stage1-bill-histories-index-manifest-v1",
        "jurisdiction": "us-tx",
        "collectedAtUtc": fetched_at,
        "stage": "stage_1_evidence_collection",
        "sourceSystem": "Texas Legislature Online official FTP bill reports (ftp://ftp.legis.state.tx.us/bills/{session}/reports/)",
        "shard": {
            "path": "data/texas/bill-histories-index-86r-89r-20261225.json.gz",
            "sha256": shard_sha,
            "compressedBytes": shard_path.stat().st_size,
            "uncompressedBytes": len(raw_json),
        },
        "summary": {
            "totalSessionsCovered": len(ALL_SESSIONS),
            "regularSessionsTotalFiled": regular_total,
            "specialSessionsTotalFiled": special_total,
            "grandTotalBillsIndexed": len(all_bills),
            "billsWithCaption": with_caption,
            "billsWithLastActionDate": with_last_action_date,
            "billsWithVerifiedXmlSha256": with_xml_sha,
            "totalPassedBothChambers": sum(v["passedBothChambers"] for v in by_session.values()),
            "totalSignedByGov": sum(v["signedByGov"] for v in by_session.values()),
            "totalVetoedByGov": sum(v["vetoedByGov"] for v in by_session.values()),
            "bySession": by_session,
        },
        "sourceFiles": source_files,
    }
    manifest_path = DATA_TX / "bill-histories-index-manifest-86r-89r-20261225.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(
        f"\nDONE in {time.time()-t0:.1f}s! Indexed {len(all_bills):,} bills "
        f"(captions={with_caption:,}, lastActionDate={with_last_action_date:,}, xmlSha256={with_xml_sha:,}) "
        f"-> {shard_path.name} ({shard_path.stat().st_size:,} B)",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
