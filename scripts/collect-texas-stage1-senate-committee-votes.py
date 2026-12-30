#!/usr/bin/env python3
"""
Collect and verify Texas Senate committee votes by senator name across 87R-89R + 9 special sessions (2021-2026).

Source:
  Official Texas Legislature Online Senate Committee Report PDFs:
    https://capitol.texas.gov/tlodocs/{SESSION}/billtext/pdf/{BILLCODE}S.pdf
  which contain a digital fixed-column `COMMITTEE VOTE` table (Yea / Nay / Absent / PNV per senator)
  and printed summary tally ("reported favorably/adversely ... by the following vote: Yeas X, Nays Y[, Z present not voting]").

Corrects the prior assumption in `committee-votes-manifest-87r-89r-20261225.json` that Texas Senate
committee votes are published only as totals.
"""
from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import gzip
import hashlib
import json
import re
import subprocess
import tempfile
import time
import unicodedata
import urllib.error
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

USER_AGENT = "VotePredict-Texas-Stage1-Collector/1.0 (+https://github.com/killjoy00/votepredict)"

WORD_NUMS = {
    "zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6,
    "seven": 7, "eight": 8, "nine": 9, "ten": 10, "eleven": 11, "twelve": 12,
    "thirteen": 13, "fourteen": 14, "fifteen": 15, "sixteen": 16, "seventeen": 17,
}

MONTH_MAP = {
    "january": 1, "february": 2, "march": 3, "april": 4, "may": 5, "june": 6,
    "july": 7, "august": 8, "september": 9, "october": 10, "november": 11, "december": 12,
}


def parse_num(tok: str | None) -> int | None:
    if tok is None:
        return None
    t = tok.strip().lower()
    if t.isdigit():
        return int(t)
    return WORD_NUMS.get(t)


def parse_us_date(s: str | None) -> str | None:
    if not s:
        return None
    m = re.match(r"([A-Za-z]+)\s+(\d{1,2}),\s+(\d{4})", s.strip())
    if not m:
        return None
    mo = MONTH_MAP.get(m.group(1).lower())
    if not mo:
        return None
    return f"{int(m.group(3)):04d}-{mo:02d}-{int(m.group(2)):02d}"


def norm_name(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r"[^a-z\s-]", " ", s.lower())
    return re.sub(r"\s+", " ", s).strip()


def build_matchers(cw: dict[str, Any]):
    senators_by_reg: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for m in cw["members"]:
        for sess, sinfo in (m.get("sessionSeats") or {}).items():
            if sinfo.get("chamber") == "senate":
                senators_by_reg[sess.upper()].append(m)

    def _make(reg: str):
        sens = senators_by_reg[reg]
        by_last: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for m in sens:
            parts = [p for p in norm_name(m["fullName"]).split() if p not in ("jr", "sr", "ii", "iii", "iv", "md", "dr")]
            last = parts[-1] if parts else ""
            by_last[last].append(m)
            if len(parts) >= 2 and parts[-2] in ("de", "la", "del", "van", "st"):
                by_last[f"{parts[-2]} {last}"].append(m)

        def match(raw_name: str) -> dict[str, Any] | None:
            n = norm_name(raw_name)
            if not n:
                return None
            if "hinojosa" in n:
                if "nuece" in n or n.startswith("a ") or "adam" in n:
                    c = [m for m in sens if "hinojosa" in norm_name(m["fullName"]) and ("adam" in norm_name(m["fullName"]) or "nueces" in norm_name(m.get("homeCityCounty", "")))]
                    if len(c) == 1:
                        return c[0]
                if "hidal" in n or n.startswith("j ") or "juan" in n or "chuy" in n:
                    c = [m for m in sens if "hinojosa" in norm_name(m["fullName"]) and ("juan" in norm_name(m["fullName"]) or "hidalgo" in norm_name(m.get("homeCityCounty", "")))]
                    if len(c) == 1:
                        return c[0]
            if n in by_last and len(by_last[n]) == 1:
                return by_last[n][0]
            toks = n.split()
            if toks and toks[-1] in by_last and len(by_last[toks[-1]]) == 1:
                return by_last[toks[-1]][0]
            hits = [m for m in sens if n in norm_name(m["fullName"])]
            if len(hits) == 1:
                return hits[0]
            return None

        return match

    return {s: _make(s) for s in ("87R", "88R", "89R")}


def clean_tlo_text(lines: list[str]) -> str:
    # Strip left-margin bill line numbers like " 1-5   " BEFORE joining lines so multi-line tallies never grab line numbers!
    stripped = [re.sub(r"^\s*\d+-\d+\s+", "", l) for l in lines]
    s = " ".join(stripped)
    s = s.replace("¯", "é").replace("¡", "á").replace("¢", "í").replace("£", "ó").replace("¤", "ú").replace("¥", "ñ")
    s = re.sub(r"A{2,}", " ", s)
    s = re.sub(r"(?<=[a-z0-9.,;:\-])A(?=[A-Za-z0-9\s,;:\-]|$)", " ", s)
    s = re.sub(r"(?<=\s)A(?=[A-Z0-9])", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def parse_senate_cv_pdf(raw_bytes: bytes, session_code: str, matchers: dict[str, Any]) -> dict[str, Any]:
    with tempfile.NamedTemporaryFile(suffix=".pdf") as tf:
        tf.write(raw_bytes)
        tf.flush()
        txt = subprocess.check_output(["pdftotext", "-layout", "-f", "1", "-l", "4", tf.name, "-"], text=True, stderr=subprocess.DEVNULL)
    lines = txt.splitlines()
    hdr_idx = None
    for i, l in enumerate(lines):
        if re.search(r"\bYeaA?\b.*\bNayA?\b.*\bAbsentA?\b.*\bPNVA?\b", l):
            hdr_idx = i
            break
    if hdr_idx is None:
        return {"status": "no_committee_vote_table", "ballots": [], "tallyVerified": False}

    hdr_line = lines[hdr_idx]
    cols: dict[str, float] = {}
    for col in ("Yea", "Nay", "Absent", "PNV"):
        m = re.search(rf"\b{col}", hdr_line)
        if m:
            cols[col] = (m.start() + m.end()) / 2.0
    if len(cols) < 4:
        return {"status": "missing_columns", "ballots": [], "tallyVerified": False}
    col_start = int(min(cols.values())) - 3

    matcher = matchers[session_code[:2] + "R"]
    ballots: list[dict[str, Any]] = []
    unresolved: list[str] = []
    blank_rows: list[str] = []
    for l in lines[hdr_idx + 1:]:
        if not l.strip():
            if ballots:
                break
            continue
        if re.search(r"A BILL TO BE ENTITLED|BE IT ENACTED|COMMITTEE SUBSTITUTE|AN ACT|JOINT RESOLUTION|CONCURRENT RESOLUTION|SENATE RESOLUTION|HOUSE RESOLUTION", l):
            break
        m_ln = re.match(r"^\s*\d+-\d+\s+", l)
        start_x = m_ln.end() if m_ln else 0
        name_raw = l[start_x:col_start]
        name_clean = re.sub(r"A{2,}", " ", name_raw)
        name_clean = re.sub(r"(?<=[a-z.])A(?=\s|$)", "", name_clean)
        name_clean = re.sub(r"\s+", " ", name_clean).strip(" .A")
        name_clean = name_clean.replace("¯", "é").replace("¡", "á").replace("¢", "í").replace("£", "ó").replace("¤", "ú").replace("¥", "ñ")
        if not name_clean or not re.search(r"[A-Za-z]{2,}", name_clean):
            continue
        right_part = l[col_start:]
        xs = [col_start + m.start() + 0.5 for m in re.finditer(r"[Xx]", right_part)]
        if len(xs) == 0:
            blank_rows.append(name_clean)
            continue
        if len(xs) > 1:
            return {"status": "ambiguous_x_mark", "line": l, "ballots": [], "tallyVerified": False}
        choice_col = min(cols.keys(), key=lambda c: abs(cols[c] - xs[0]))
        mem = matcher(name_clean)
        if not mem:
            unresolved.append(name_clean)
        ballots.append({
            "printedName": name_clean,
            "lrlMemberId": mem["lrlMemberId"] if mem else None,
            "fullName": mem["fullName"] if mem else None,
            "choice": choice_col.lower(),
        })

    top_clean = clean_tlo_text(lines[:hdr_idx])
    num_pat = r"\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen"
    ym = re.search(rf"\bYeas\s+({num_pat})\b", top_clean, re.I)
    nm = re.search(rf"\bNays\s+({num_pat})\b", top_clean, re.I)
    pm = re.search(rf"\b({num_pat})\s+present,?\s+not\s+voting\b", top_clean, re.I)
    if not pm:
        pm = re.search(rf"\bpresent,?\s+not\s+voting\s+({num_pat})\b", top_clean, re.I)
    cmte_m = re.search(r"Committee\s+on\s+([^;\n]+)", top_clean, re.I)
    rep_date_m = re.search(r"((?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4}),\s+reported\b", top_clean, re.I)
    printer_date_m = re.search(r"((?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4}),\s+sent to printer\b", top_clean, re.I)

    cy = sum(1 for b in ballots if b["choice"] == "yea")
    cn = sum(1 for b in ballots if b["choice"] == "nay")
    ca = sum(1 for b in ballots if b["choice"] == "absent")
    cp = sum(1 for b in ballots if b["choice"] == "pnv")
    py = parse_num(ym.group(1)) if ym else None
    pn = parse_num(nm.group(1)) if nm else None
    pp = parse_num(pm.group(1)) if pm else 0

    tally_ok = (
        py is not None
        and pn is not None
        and cy == py
        and cn == pn
        and cp == pp
        and len(unresolved) == 0
        and len(blank_rows) == 0
        and len(ballots) > 0
    )
    status = "ok"
    if unresolved:
        status = "unresolved_names"
    elif blank_rows:
        status = "blank_member_row"
    elif not tally_ok:
        status = "tally_mismatch"

    return {
        "status": status,
        "committeeHint": " ".join(cmte_m.group(1).split())[:100] if cmte_m else None,
        "reportedOn": parse_us_date(rep_date_m.group(1)) if rep_date_m else None,
        "publishedOn": parse_us_date(printer_date_m.group(1)) if printer_date_m else None,
        "printedTally": {"yeas": py, "nays": pn, "pnv": pp},
        "countedTally": {"yeas": cy, "nays": cn, "absent": ca, "pnv": cp},
        "tallyVerified": tally_ok,
        "unresolvedNames": unresolved,
        "blankMemberRows": blank_rows,
        "ballots": ballots,
    }


def fetch_one(pair: tuple[str, str], matchers: dict[str, Any]) -> dict[str, Any]:
    sess, bill = pair
    m = re.match(r"^([A-Z]+)(\d+)$", bill)
    if not m:
        return {"session": sess, "billIdentifier": bill, "status": "bad_bill_id", "ballots": [], "tallyVerified": False}
    bcode = f"{m.group(1)}{int(m.group(2)):05d}"
    url = f"https://capitol.texas.gov/tlodocs/{sess}/billtext/pdf/{bcode}S.pdf"
    last_err = None
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=25) as resp:
                raw = resp.read()
            sha = hashlib.sha256(raw).hexdigest()
            fetched = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            parsed = parse_senate_cv_pdf(raw, sess, matchers)
            return {
                "key": f"{sess}:{bill}:senate_committee_report",
                "session": sess,
                "billIdentifier": bill,
                "sourceUrl": url,
                "sourceSha256": sha,
                "sourceBytes": len(raw),
                "fetchedAtUtc": fetched,
                **parsed,
            }
        except urllib.error.HTTPError as he:
            if he.code == 404:
                return {
                    "key": f"{sess}:{bill}:senate_committee_report",
                    "session": sess,
                    "billIdentifier": bill,
                    "sourceUrl": url,
                    "status": "http_404",
                    "tallyVerified": False,
                    "ballots": [],
                }
            last_err = he
            time.sleep(0.8 * (attempt + 1))
        except Exception as exc:
            last_err = exc
            time.sleep(0.8 * (attempt + 1))
    return {
        "key": f"{sess}:{bill}:senate_committee_report",
        "session": sess,
        "billIdentifier": bill,
        "sourceUrl": url,
        "status": f"fetch_error:{last_err}",
        "tallyVerified": False,
        "ballots": [],
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--seed-cache", default="", help="Optional prior results .json.gz to reuse already-ok records")
    parser.add_argument("--out-data", default="data/texas/senate-committee-votes-87r-89r-20261230.json.gz")
    parser.add_argument("--out-manifest", default="data/texas/senate-committee-votes-manifest-20261230.json")
    parser.add_argument("--workers", type=int, default=8)
    args = parser.parse_args()

    repo_root = Path.cwd()
    cw = json.loads((repo_root / "data/texas/identity-crosswalk-20261225.json").read_text())
    matchers = build_matchers(cw)

    cv = json.loads(gzip.decompress((repo_root / "data/texas/committee-votes-87r-89r-20261225.json.gz").read_bytes()))
    senate_minutes_rolls = [v for v in cv["votes"] if v["chamber"] == "senate" and v.get("billId")]
    minutes_by_pair: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for v in senate_minutes_rolls:
        minutes_by_pair[(v["session"].upper(), v["billId"].replace(" ", "").upper())].append(v)
    targets = sorted(minutes_by_pair.keys())

    reused: dict[tuple[str, str], dict[str, Any]] = {}
    if args.seed_cache and Path(args.seed_cache).exists():
        seed_rows = json.loads(gzip.decompress(Path(args.seed_cache).read_bytes()))
        for r in seed_rows:
            if r.get("status") == "ok" and r.get("tallyVerified") and r.get("sourceSha256"):
                # Normalize date fields from headerDates if present
                h_dates = r.get("headerDates") or []
                rep_on = parse_us_date(r.get("reportedDateText"))
                pub_on = parse_us_date(h_dates[-1]) if h_dates else rep_on
                reused[(r["session"], r["billIdentifier"])] = {
                    "key": r["key"],
                    "session": r["session"],
                    "billIdentifier": r["billIdentifier"],
                    "sourceUrl": r["sourceUrl"],
                    "sourceSha256": r["sourceSha256"],
                    "sourceBytes": r["sourceBytes"],
                    "fetchedAtUtc": r["fetchedAtUtc"],
                    "status": "ok",
                    "committeeHint": r.get("committeeHint"),
                    "reportedOn": rep_on,
                    "publishedOn": pub_on,
                    "printedTally": r["printedTally"],
                    "countedTally": r["countedTally"],
                    "tallyVerified": True,
                    "unresolvedNames": [],
                    "blankMemberRows": [],
                    "ballots": r["ballots"],
                }

    to_fetch = [p for p in targets if p not in reused]
    print(f"Targets: {len(targets)} (reused ok={len(reused)}, fetching={len(to_fetch)})", flush=True)

    fetched_map: dict[tuple[str, str], dict[str, Any]] = {}
    if to_fetch:
        with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
            for r in pool.map(lambda p: fetch_one(p, matchers), to_fetch):
                fetched_map[(r["session"], r["billIdentifier"])] = r

    verified_records: list[dict[str, Any]] = []
    held_records: list[dict[str, Any]] = []
    status_counts = Counter()
    session_verified = Counter()
    total_ballots = 0

    for pair in targets:
        rec = reused.get(pair) or fetched_map[pair]
        status_counts[rec["status"]] += 1
        # Attach matching committee minutes metadata (committee code/name, meeting date) where unambiguous
        m_rows = minutes_by_pair[pair]
        rec["minutesRollCount"] = len(m_rows)
        rec["minutesCommittees"] = sorted({m.get("committeeCode") for m in m_rows if m.get("committeeCode")})
        rec["minutesDates"] = sorted({m.get("meetingDate") for m in m_rows if m.get("meetingDate")})
        if rec["status"] == "ok" and rec["tallyVerified"]:
            rec["gapStatus"] = "collected"
            verified_records.append(rec)
            session_verified[rec["session"]] += 1
            total_ballots += len(rec["ballots"])
        else:
            rec["gapStatus"] = "proven_not_published" if rec["status"] in ("http_404", "no_committee_vote_table") else "published_not_yet_collected"
            held_records.append(rec)

    generated_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    payload = {
        "schemaVersion": "texas-senate-committee-votes-v1",
        "collectedAtUtc": generated_at,
        "records": verified_records,
        "holds": held_records,
    }
    raw_json = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    out_data = repo_root / args.out_data
    out_data.write_bytes(gzip.compress(raw_json, mtime=0))

    manifest = {
        "schemaVersion": "texas-senate-committee-votes-manifest-v1",
        "generatedAtUtc": generated_at,
        "dataFile": args.out_data,
        "dataFileSha256": hashlib.sha256(out_data.read_bytes()).hexdigest(),
        "dataFileBytes": out_data.stat().st_size,
        "summary": {
            "totalSenateMinutesRollsIndexed": len(senate_minutes_rolls),
            "distinctSessionBillTargets": len(targets),
            "verifiedSenateCommitteeReports": len(verified_records),
            "totalVerifiedSenatorBallots": total_ballots,
            "heldOrUnpublishedTargets": len(held_records),
            "statusBreakdown": dict(sorted(status_counts.items())),
            "verifiedBySession": dict(sorted(session_verified.items())),
            "unresolvedNames": sum(len(r.get("unresolvedNames") or []) for r in verified_records),
        },
        "gapClassification": {
            "publishedSenateCommitteeReportPdfs": "collected",
            "resolutionsAndBillsWithoutPrintedSenateReportPdf404": "proven_not_published",
            "budgetAndRedistrictingBookPdfsWithoutVoteTable": "proven_not_published",
            "clerkBlankOrMismatchedPdfRows": "published_not_yet_collected",
        },
    }
    (repo_root / args.out_manifest).write_text(json.dumps(manifest, indent=2) + "\n")
    print(json.dumps(manifest["summary"], indent=2))
    print(f"Wrote {args.out_data} ({out_data.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
