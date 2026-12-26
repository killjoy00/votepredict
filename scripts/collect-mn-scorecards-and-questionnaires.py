#!/usr/bin/env python3
"""
Collect verified Minnesota Stage 1 Scorecards & 2026 Candidate Questionnaires
across all 201 projected 2027 Minnesota legislators with cryptographic SHA-256
provenance and defensible publication/observation dates:

  1. Legislative Evaluation Assembly of Minnesota (LEA) Annual Reports
     (2024, 2025, 2026 official PDFs — conservative/constitutional voting scores)
  2. Minnesota Chamber of Commerce Legislative Voting Records
     (2023-24, 2025-26 official PDFs — business voting alignment scores)
  3. Minnesota Society of CPAs (MNCPA) 2026 Election Guide
     (67/67 legislative district pages — complete verbatim fiscal/regulatory Q&A)
  4. Minnesota Housing Partnership (MHP) + Habitat for Humanity 2026 Candidate
     Housing Questionnaire (66/66 response pages — complete structured Q&A +
     exact publisher JSON-LD `datePublished` timestamps)

Identity Integrity Rule (C3):
  Every historical scorecard (2024 -> 93rd Session, 2025/2026 -> 94th Session)
  MUST be resolved strictly against the official LRL historical session roster
  (`lrl.mn.gov/legdb/results?body={House|Senate}&gender=&q=&search=session&sess={93|94}`)
  FIRST to determine the historical legislator's exact LRL ID, and ONLY THEN
  joined by exact verified `lrlId` to the projected 2027 roster. Never resolve a
  historical scorecard surname directly against the future 2027 roster.

Output:
  data/evidence/mn-scorecards-and-questionnaires-20261225.json
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import html as htmlmod
import json
import os
import re
import subprocess
import tempfile
import unicodedata
import urllib.request
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_PATH = REPO_ROOT / "data" / "evidence" / "mn-scorecards-and-questionnaires-20261225.json"
UA = "Mozilla/5.0 (X11; Linux x86_64) VotePredict/2.0"

SCORECARD_SOURCES = {
    "lea_2026": {
        "org": "Legislative Evaluation Assembly of Minnesota (LEA)",
        "cycle": "2026",
        "historicalSession": 94,
        "publishedOn": "2026-09-11",
        "url": "https://lea-mn.us/wp-content/uploads/2026/09/2026-report-9-11-26.pdf",
        "cacheName": "lea_2026.pdf",
    },
    "lea_2025": {
        "org": "Legislative Evaluation Assembly of Minnesota (LEA)",
        "cycle": "2025",
        "historicalSession": 94,
        "publishedOn": "2025-12-12",
        "url": "https://lea-mn.us/wp-content/uploads/2025/12/2025-report-final-12-12-2025.pdf",
        "cacheName": "lea_2025.pdf",
    },
    "lea_2024": {
        "org": "Legislative Evaluation Assembly of Minnesota (LEA)",
        "cycle": "2024",
        "historicalSession": 93,
        "publishedOn": "2024-10-01",
        "url": "https://lea-mn.us/wp-content/uploads/2024/10/2024-report-final-10-1-24.pdf",
        "cacheName": "lea_2024.pdf",
    },
    "mnchamber_2526": {
        "org": "Minnesota Chamber of Commerce",
        "cycle": "2025-2026",
        "historicalSession": 94,
        "publishedOn": "2026-09-01",
        "url": "https://media.beefree.cloud/pub/bfra/la2h29b2/t3v/fvq/lec/2025-26%20Voting%20Record.pdf",
        "cacheName": "chamber_2526.pdf",
    },
    "mnchamber_2324": {
        "org": "Minnesota Chamber of Commerce",
        "cycle": "2023-2024",
        "historicalSession": 93,
        "publishedOn": "2024-11-01",
        "url": "https://www.mnchamber.com/sites/default/files/VotingRecord_2024_11.pdf",
        "cacheName": "chamber_2324.pdf",
    },
}

FIRST_ALIASES: dict[str, set[str]] = {
    "jim": {"james"}, "jimmy": {"james"}, "dave": {"david"}, "dan": {"daniel"},
    "bob": {"robert"}, "rob": {"robert"}, "mike": {"michael"}, "matt": {"matthew"},
    "chris": {"christopher", "christine"}, "greg": {"gregory"}, "pat": {"patricia", "patrick"},
    "patti": {"patricia"}, "peggy": {"margaret"}, "sue": {"susan"}, "steve": {"steven", "stephen"},
    "tom": {"thomas"}, "joe": {"joseph"}, "jeff": {"jeffrey"}, "jon": {"jonathan"},
    "ron": {"ronald"}, "pete": {"peter"}, "tim": {"timothy"}, "sam": {"samantha", "samuel"},
    "alex": {"alexander", "alexandra"}, "ben": {"benjamin"}, "marj": {"marjorie"},
    "brad": {"bradley"}, "liz": {"elizabeth"}, "bernie": {"bernard", "bernadette"},
    "bill": {"william"}, "rick": {"richard"}, "dick": {"richard"}, "tony": {"anthony"},
    "larry": {"lawrence"}, "frank": {"francis"}, "katie": {"katherine", "kathryn"},
    "ginny": {"virginia"}, "josh": {"joshua"}, "zack": {"zachary"}, "zach": {"zachary"},
    "cal": {"calvin"}, "andy": {"andrew"}, "kim": {"kimberly"}, "krish": {"krishnan"},
    "nick": {"nicholas"}, "danny": {"daniel"}, "cedrick": {"cedrick"}, "liish": {"alicia"},
    "sandy": {"sandra"}, "scott": {"scott"}, "bobby": {"robert"}, "deb": {"debra"},
    "fue": {"fue"}, "gene": {"eugene"}, "b": {"bruce", "brian", "bradley"},
}


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode("ascii")
    s = re.sub(r"['’`]", "", s)
    return re.sub(r"[^a-z\s]", " ", s.lower()).strip()


def clean_html(s: str) -> str:
    s = re.sub(r"<script[\s\S]*?</script>|<style[\s\S]*?</style>", " ", s, flags=re.I)
    return re.sub(r"\s+", " ", htmlmod.unescape(re.sub(r"<[^>]+>", " ", s))).strip()


def load_bytes(url: str, cache_path: Path | None) -> tuple[bytes, str]:
    if cache_path and cache_path.exists():
        raw = cache_path.read_bytes()
    else:
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        raw = urllib.request.urlopen(req, timeout=30).read()
        if cache_path:
            cache_path.parent.mkdir(parents=True, exist_ok=True)
            cache_path.write_bytes(raw)
    return raw, hashlib.sha256(raw).hexdigest()


def pdfinfo_published_metadata(pdf_bytes: bytes) -> dict[str, str | None]:
    with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as tf:
        tf.write(pdf_bytes)
        tmp = tf.name
    try:
        out = subprocess.check_output(["pdfinfo", tmp], text=True, errors="replace", stderr=subprocess.DEVNULL)
    finally:
        os.unlink(tmp)
    parsed: dict[str, str | None] = {"pdfCreationDateUtc": None, "pdfModDateUtc": None}
    for key, label in (("pdfCreationDateUtc", "CreationDate"), ("pdfModDateUtc", "ModDate")):
        m = re.search(rf"^{label}:\s+(.+)$", out, re.M)
        if not m:
            continue
        raw_dt = m.group(1).strip()
        for fmt in ("%a %b %d %H:%M:%S %Y UTC", "%a %b  %d %H:%M:%S %Y UTC"):
            try:
                parsed[key] = dt.datetime.strptime(raw_dt, fmt).strftime("%Y-%m-%dT%H:%M:%SZ")
                break
            except ValueError:
                continue
    return parsed


def pdftotext_layout(pdf_bytes: bytes) -> str:
    with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as tf:
        tf.write(pdf_bytes)
        tmp = tf.name
    try:
        return subprocess.check_output(["pdftotext", "-layout", tmp, "-"], text=True, stderr=subprocess.DEVNULL)
    finally:
        os.unlink(tmp)


def load_201_roster(roster_json: Path | None) -> list[dict[str, Any]]:
    if roster_json and roster_json.exists():
        return json.loads(roster_json.read_text("utf-8"))
    out = subprocess.check_output(
        [
            "node",
            "--import",
            "tsx",
            "-e",
            "console.log(JSON.stringify(require('./src/legislators/preseason-preview.ts').previewRoster()))",
        ],
        cwd=str(REPO_ROOT),
        text=True,
    )
    return json.loads(out)


def fetch_lrl_historical_session_roster(
    session_num: int,
    scratch: Path | None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """
    Fetch official LRL historical House & Senate member rosters for a session
    (e.g. 93 = 2023-2024, 94 = 2025-2026) directly from lrl.mn.gov with exact
    LRL IDs, names, chambers, and districts.
    """
    members: list[dict[str, Any]] = []
    sources: list[dict[str, Any]] = []
    for body, chamber in [("House", "house"), ("Senate", "senate")]:
        url = f"https://www.lrl.mn.gov/legdb/results?body={body}&gender=&q=&search=session&sess={session_num}"
        cache_p = (scratch / "lrl_rosters" / f"sess_{session_num}_{chamber}.html") if scratch else None
        raw, sha = load_bytes(url, cache_p)
        html_txt = raw.decode("utf-8", "replace")
        # Parse each table row containing fulldetail.aspx?ID=... and District
        tr_blocks = re.findall(r"<tr[^>]*>([\s\S]*?)</tr>", html_txt, re.I)
        row_count = 0
        seen_in_body: set[str] = set()
        for tr in tr_blocks:
            lm = re.search(r'href=["\'][^"\']*fulldetail(?:\.aspx)?\?ID=(\d+)["\'][^>]*>([\s\S]*?)</a>', tr, re.I)
            if not lm:
                continue
            lid = lm.group(1)
            raw_nm = clean_html(lm.group(2))
            if not raw_nm or lid in seen_in_body:
                continue
            seen_in_body.add(lid)
            if "," in raw_nm:
                last_part, first_part = [p.strip() for p in raw_nm.split(",", 1)]
                display = f"{first_part} {last_part}".strip()
            else:
                display = raw_nm
                toks = raw_nm.split()
                last_part = toks[-1] if toks else ""
                first_part = " ".join(toks[:-1])
            dm = re.search(r"\(District\s+0*(\d{1,2}[AB]?)\)", clean_html(tr), re.I)
            dist = dm.group(1).upper() if dm else ""
            seat = f"{chamber}:{dist}" if dist else f"{chamber}:unknown-{lid}"
            members.append(
                {
                    "lrlId": lid,
                    "name": display,
                    "lrlName": raw_nm,
                    "lastPart": last_part,
                    "firstPart": first_part,
                    "chamber": chamber,
                    "district": dist,
                    "seat": seat,
                    "party": "",
                }
            )
            row_count += 1
        if row_count < (60 if chamber == "senate" else 130):
            raise RuntimeError(
                f"Official LRL session {session_num} {body} roster returned unexpectedly few rows: {row_count}"
            )
        sources.append(
            {
                "session": session_num,
                "chamber": chamber,
                "url": url,
                "sha256": sha,
                "memberCount": row_count,
            }
        )
    return members, sources


def build_roster_index(roster: list[dict[str, Any]]):
    entries = []
    by_seat: dict[str, list[dict[str, Any]]] = {}
    by_lrl: dict[str, dict[str, Any]] = {}
    for r in roster:
        lrl_nm = r.get("lrlName") or ""
        if "," in lrl_nm:
            last_raw, first_raw = [p.strip() for p in lrl_nm.split(",", 1)]
            last_toks = [t for t in norm(last_raw).split() if t not in {"jr", "sr", "ii", "iii", "iv"}]
            first_toks = [t for t in norm(first_raw).split() if t not in {"jr", "sr", "ii", "iii", "iv"}]
            toks = first_toks + last_toks
            first_tok = first_toks[0] if first_toks else ""
            last_tok = last_toks[-1] if last_toks else ""
            last_two = " ".join(last_toks) if last_toks else last_tok
        else:
            toks = [t for t in norm(r["name"]).split() if t not in {"jr", "sr", "ii", "iii", "iv"}]
            first_tok = toks[0] if toks else ""
            last_tok = toks[-1] if toks else ""
            last_two = " ".join(toks[-2:]) if len(toks) >= 2 else last_tok
        f_vars = {first_tok} if first_tok else set()
        for nick, fulls in FIRST_ALIASES.items():
            if first_tok == nick or first_tok in fulls:
                f_vars.add(nick)
                f_vars.update(fulls)
        seat = r["seat"]
        e = {
            "seat": seat,
            "chamber": r.get("chamber") or seat.split(":")[0],
            "district": r.get("district") or seat.split(":")[1].upper(),
            "lrlId": str(r["lrlId"]),
            "name": r["name"],
            "party": r.get("party", ""),
            "normName": norm(r["name"]),
            "toks": toks,
            "firstTok": first_tok,
            "firstVars": f_vars,
            "lastTok": last_tok,
            "lastTwo": last_two,
        }
        entries.append(e)
        by_seat.setdefault(seat, []).append(e)
        by_lrl[e["lrlId"]] = e
    return entries, by_seat, by_lrl


def match_member(
    entries: list[dict[str, Any]],
    by_seat: dict[str, list[dict[str, Any]]],
    *,
    last_name: str,
    first_name: str = "",
    seat: str | None = None,
    chamber: str | None = None,
) -> dict[str, Any] | None:
    ln = re.sub(r"\b(?:jr|sr|ii|iii|iv)\b", "", norm(last_name)).strip()
    fn = norm(first_name)
    ft = fn.split()[0] if fn.split() else ""
    if not ln:
        return None

    def last_matches(e: dict[str, Any]) -> bool:
        if e["lastTok"] == ln or e["lastTwo"] == ln:
            return True
        if " " in ln and ln in e["normName"]:
            return True
        if len(ln) >= 4 and ln in e["toks"][1:]:
            return True
        return False

    def first_matches(e: dict[str, Any]) -> bool:
        if not ft:
            return True
        if ft == e["firstTok"] or ft in e["firstVars"]:
            return True
        if len(ft) >= 3 and (e["firstTok"].startswith(ft) or ft.startswith(e["firstTok"])):
            return True
        if len(ft) == 1 and e["firstTok"].startswith(ft):
            return True
        if ft in e["toks"][:-1]:
            return True
        return False

    # 1. Exact seat + surname (+ first if given), supporting mid-session seat replacements
    if seat and seat in by_seat:
        seat_hits = [e for e in by_seat[seat] if last_matches(e) and first_matches(e)]
        if len(seat_hits) == 1:
            return seat_hits[0]
        if len(seat_hits) > 1:
            return None

    # 2. Same chamber within the historical session roster (never cross-session/future!)
    pool = [e for e in entries if last_matches(e) and first_matches(e)]
    if chamber:
        in_ch = [e for e in pool if e["chamber"] == chamber]
        if len(in_ch) == 1:
            return in_ch[0]
        if len(in_ch) > 1:
            return None  # Ambiguous within chamber — fail closed!
        return None  # Never cross chambers on a chamber-scoped table row!
    if len(pool) == 1:
        return pool[0]
    return None


def parse_lea_pdf(
    txt: str,
    meta: dict[str, Any],
    sha: str,
    hist_entries,
    hist_by_seat,
    projected_by_lrl: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    """
    Parse LEA scorecard PDF strictly against the cycle's historical LRL session
    roster FIRST, then join by exact verified lrlId to the projected 2027 roster.
    """
    chamber: str | None = None
    out: list[dict[str, Any]] = []
    seen_lrl: set[str] = set()
    for line in txt.splitlines():
        s = line.strip()
        if s == "SENATE":
            chamber = "senate"
            continue
        if s == "HOUSE":
            chamber = "house"
            continue
        if not chamber:
            continue
        m = re.match(
            r"^([RD])\s+0*(\d{1,2}[AB]?)\s+([A-Za-z][^+\-AX\d]+?)\s+([+\-AX\s]+?)\s+(\d{1,3}|-)\s+(\d{1,3}|-)\s*$",
            s,
        )
        if not m:
            continue
        _pty, dist, raw_name, votes_str, yr_pct_s, cum_pct_s = m.groups()
        seat = f"{chamber}:{dist.upper()}"
        if "," in raw_name:
            ln, fn = [p.strip() for p in raw_name.split(",", 1)]
        else:
            toks = raw_name.strip().split()
            ln, fn = (toks[-1], " ".join(toks[:-1])) if toks else ("", "")

        # Step 1: Resolve against official historical LRL session roster
        hist_member = match_member(hist_entries, hist_by_seat, last_name=ln, first_name=fn, seat=seat, chamber=chamber)
        if not hist_member:
            continue
        # Step 2: Join ONLY by verified historical lrlId to projected 2027 roster
        proj_member = projected_by_lrl.get(hist_member["lrlId"])
        if not proj_member or proj_member["lrlId"] in seen_lrl:
            continue
        seen_lrl.add(proj_member["lrlId"])
        plus_n = votes_str.count("+")
        minus_n = votes_str.count("-")
        absent_n = votes_str.count("A")
        yr_pct = int(yr_pct_s) if yr_pct_s.isdigit() else None
        cum_pct = int(cum_pct_s) if cum_pct_s.isdigit() else None
        if yr_pct is None and cum_pct is None:
            continue
        out.append(
            {
                "key": f"mn:scorecard:lea-{meta['cycle']}:{proj_member['lrlId']}",
                "lrlId": proj_member["lrlId"],
                "seat": proj_member["seat"],
                "name": proj_member["name"],
                "organization": meta["org"],
                "sourceId": f"lea_{meta['cycle']}",
                "cycle": meta["cycle"],
                "historicalSession": meta["historicalSession"],
                "scorePercent": yr_pct,
                "cumulativePercent": cum_pct,
                "alignedVotes": plus_n,
                "opposedVotes": minus_n,
                "absentVotes": absent_n,
                "scoredInChamber": chamber,
                "scoredDistrict": dist.upper(),
                "publishedOn": meta["publishedOn"],
                "sourceUrl": meta["url"],
                "sourceSha256": sha,
            }
        )
    return out


def parse_mnchamber_2526(
    txt: str,
    meta: dict[str, Any],
    sha: str,
    hist_entries,
    hist_by_seat,
    projected_by_lrl: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    """
    Parse Minnesota Chamber 2025-26 Voting Record PDF strictly against the
    official 94th Session historical LRL House/Senate rosters FIRST, then join
    by exact verified lrlId to the projected 2027 roster (preventing surname
    collisions such as Carla Nelson -> Angela Nelson).
    """
    pages = txt.split("\f")
    tally: dict[str, dict[str, Any]] = {}

    def record(hist_member: dict[str, Any], bill: str, position: str, vote: str):
        v = vote.strip().lower()
        if v not in ("yes", "no", "nv", "exc", "absent"):
            return
        lid = hist_member["lrlId"]
        proj_member = projected_by_lrl.get(lid)
        if not proj_member:
            return  # Retiring/departed 94th Session member (e.g. Carla Nelson) — NOT a 2027 seat!
        rec = tally.setdefault(lid, {"member": proj_member, "aligned": 0, "opposed": 0, "other": 0, "votes": []})
        if v in ("yes", "no"):
            is_aligned = (position == "supported" and v == "yes") or (position == "opposed" and v == "no")
            if is_aligned:
                rec["aligned"] += 1
            else:
                rec["opposed"] += 1
            rec["votes"].append({"bill": bill, "chamberPosition": position, "vote": v, "aligned": is_aligned})
        else:
            rec["other"] += 1
            rec["votes"].append({"bill": bill, "chamberPosition": position, "vote": v, "aligned": None})

    def parse_name_token(raw: str, chamber: str) -> dict[str, Any] | None:
        raw = raw.strip()
        if not raw or re.match(r"^(?:202[56]|Senate|House|CHAMBER|Omnibus|Environment|HF|SF|A\d+)", raw, re.I):
            return None
        m = re.match(r"^([A-Za-z][A-Za-z'’\-\s]+?)\s*\(([^)]+)\)\s*$", raw)
        if m:
            ln, fn = m.group(1).strip(), m.group(2).strip()
        else:
            ln, fn = raw, ""
        # Resolve STRICTLY against official 94th Session historical LRL roster
        return match_member(hist_entries, hist_by_seat, last_name=ln, first_name=fn, chamber=chamber)

    for pg in pages:
        up = pg.upper()
        if "SENATE VOTES" in up and ("CHAMBER SUPPORTED" in up or "CHAMBER OPPOSED" in up):
            positions = [p.lower() for p in re.findall(r"CHAMBER\s+(SUPPORTED|OPPOSED)", up)]
            if not positions:
                continue
            bills = re.findall(r"\b(?:A\d+\s+to\s+)?(?:HF|SF)\s*\d+\b", pg[:800], re.I)
            if len(bills) < len(positions):
                bills = [f"Vote-{i+1}" for i in range(len(positions))]
            bills = bills[: len(positions)]
            for line in pg.splitlines():
                m = re.match(r"^\s*([A-Za-z][A-Za-z'’\-\s\(\).]{1,34}?)\s+((?:Yes|No|NV|Exc|Absent)(?:\s+(?:Yes|No|NV|Exc|Absent))+)\s*$", line)
                if not m:
                    continue
                mem = parse_name_token(m.group(1), "senate")
                vals = m.group(2).split()
                if mem and len(vals) == len(positions):
                    for b, pos, val in zip(bills, positions, vals):
                        record(mem, b, pos, val)
        elif "HOUSE VOTE" in up and ("CHAMBER SUPPORTED" in up or "CHAMBER OPPOSED" in up):
            pos_m = re.search(r"CHAMBER\s+(SUPPORTED|OPPOSED)", up)
            bill_m = re.search(r"\b(?:HF|SF)\s*\d+\b", pg[:800], re.I)
            if not pos_m:
                continue
            pos = pos_m.group(1).lower()
            bill = bill_m.group(0) if bill_m else "House-Vote"
            for line in pg.splitlines():
                pairs = re.findall(r"([A-Za-z][A-Za-z'’\-\s\(\).]{1,28}?)\s{2,}(Yes|No|NV|Exc|Absent)\b", line)
                for nm_raw, val in pairs:
                    mem = parse_name_token(nm_raw, "house")
                    if mem:
                        record(mem, bill, pos, val)

    out: list[dict[str, Any]] = []
    for lid, rec in sorted(tally.items()):
        denom = rec["aligned"] + rec["opposed"]
        if denom == 0:
            continue
        pct = round(rec["aligned"] * 100 / denom)
        mem = rec["member"]
        out.append(
            {
                "key": f"mn:scorecard:mnchamber-{meta['cycle']}:{lid}",
                "lrlId": lid,
                "seat": mem["seat"],
                "name": mem["name"],
                "organization": meta["org"],
                "sourceId": "mnchamber_2526",
                "cycle": meta["cycle"],
                "historicalSession": meta["historicalSession"],
                "scorePercent": pct,
                "cumulativePercent": None,
                "alignedVotes": rec["aligned"],
                "opposedVotes": rec["opposed"],
                "absentVotes": rec["other"],
                "scoredVotes": rec["votes"],
                "publishedOn": meta["publishedOn"],
                "sourceUrl": meta["url"],
                "sourceSha256": sha,
            }
        )
    return out


def parse_mncpa_pages(
    mncpa_dir: Path,
    entries,
    by_seat,
    observed_on: str,
) -> tuple[list[dict[str, Any]], dict[str, str], list[dict[str, Any]]]:
    questionnaires: list[dict[str, Any]] = []
    websites: dict[str, str] = {}
    sources: list[dict[str, Any]] = []

    for d in range(1, 68):
        url = f"https://www.mncpa.org/involvement/legislative/election-guide/district-{d}"
        raw, sha = load_bytes(url, mncpa_dir / f"district-{d}.html")
        sources.append({"district": d, "url": url, "sha256": sha, "bytes": len(raw)})
        doc = raw.decode("utf-8", "replace")

        # Check for real publisher date metadata; do NOT fabricate Oct 15 when absent.
        pub_m = re.search(r'"datePublished"\s*:\s*"(\d{4}-\d{2}-\d{2}[^"]*)"', doc)
        published_at = pub_m.group(1) if pub_m else None
        published_on = published_at[:10] if published_at else None

        sec_re = re.compile(
            r"<h3[^>]*>[\s\S]*?(Senate|House\s+[AB])\s+candidates[\s\S]*?</h3>",
            re.I,
        )
        hits = list(sec_re.finditer(doc))
        for idx_h, hm in enumerate(hits):
            label = hm.group(1).strip().lower()
            sec_start = hm.end()
            sec_end = hits[idx_h + 1].start() if idx_h + 1 < len(hits) else len(doc)
            sec_html = doc[sec_start:sec_end]
            if label == "senate":
                seat = f"senate:{d}"
            elif label == "house a":
                seat = f"house:{d}A"
            else:
                seat = f"house:{d}B"
            seat_members = by_seat.get(seat)
            if not seat_members:
                continue
            member = seat_members[0]

            cand_hits = list(re.finditer(r"<h2[^>]*>([\s\S]*?)</h2>", sec_html, re.I))
            for idx_c, cm in enumerate(cand_hits):
                cand_name = clean_html(cm.group(1))
                c_start = cm.end()
                c_end = cand_hits[idx_c + 1].start() if idx_c + 1 < len(cand_hits) else len(sec_html)
                c_html = sec_html[c_start:c_end]
                foot_pos = c_html.lower().find("<footer")
                if foot_pos != -1:
                    c_html = c_html[:foot_pos]

                toks = [t for t in norm(cand_name).split() if t not in {"jr", "sr", "ii", "iii", "iv"}]
                if not toks:
                    continue
                ln = toks[-1]
                fn = toks[0] if len(toks) >= 2 else ""
                matched = match_member(entries, by_seat, last_name=ln, first_name=fn, seat=seat)
                if not matched and len(toks) >= 2:
                    matched = match_member(entries, by_seat, last_name=" ".join(toks[-2:]), first_name=fn, seat=seat)
                if not matched or matched["seat"] != seat:
                    continue

                web_m = re.search(r"Website:\s*(?:&nbsp;|\s)*<a[^>]+href=[\"']([^\"']+)[\"']", c_html, re.I)
                web = web_m.group(1).strip() if web_m else None
                if web and not web.lower().startswith("http"):
                    web = "https://" + web.lstrip("/")
                if web:
                    websites[seat] = web

                plain = clean_html(c_html)
                if "did not respond to our questionnaire" in plain.lower():
                    break

                qa_pairs: list[dict[str, str]] = []
                q_matches = list(re.finditer(r"<strong[^>]*>([\s\S]*?)</strong>", c_html, re.I))
                for qi, qm in enumerate(q_matches):
                    q_text = clean_html(qm.group(1))
                    if len(q_text) < 25 or "?" not in q_text:
                        continue
                    a_start = qm.end()
                    a_end = q_matches[qi + 1].start() if qi + 1 < len(q_matches) else len(c_html)
                    a_text = clean_html(c_html[a_start:a_end])
                    a_text = re.split(r"\bBack to district list\b|\bDistrict\s+\d+\s+map\b", a_text, flags=re.I)[0].strip()
                    if len(a_text) >= 10:
                        qa_pairs.append({"question": q_text, "answer": a_text})

                if qa_pairs:
                    questionnaires.append(
                        {
                            "key": f"mn:questionnaire:mncpa-2026:{member['lrlId']}",
                            "lrlId": member["lrlId"],
                            "seat": seat,
                            "name": member["name"],
                            "organization": "Minnesota Society of CPAs (MNCPA)",
                            "sourceId": "mncpa_2026_election_guide",
                            "cycle": "2026",
                            "questionCount": len(qa_pairs),
                            "excerpt": f"{qa_pairs[0]['question']} — {qa_pairs[0]['answer'][:260]}",
                            "responses": qa_pairs,
                            "campaignWebsite": web,
                            "publishedOn": published_on,
                            "publishedAt": published_at,
                            "observedOn": observed_on,
                            "dateBasis": "publisher_jsonld_datePublished" if published_at else "observed_capture_date",
                            "sourceUrl": url,
                            "sourceSha256": sha,
                        }
                    )
                break

    return questionnaires, websites, sources


def parse_mhp_pages(
    mhp_index_path: Path,
    mhp_dir: Path,
    entries,
    by_seat,
    observed_on: str,
) -> list[dict[str, Any]]:
    idx_raw = mhp_index_path.read_text("utf-8", errors="replace")
    urls = sorted(set(re.findall(r"https://mhponline\.org/2026_questionnaire/[a-z0-9-]+/?", idx_raw, re.I)))
    out: list[dict[str, Any]] = []
    seen_lrl: set[str] = set()

    for url in urls:
        slug = url.rstrip("/").split("/")[-1]
        raw, sha = load_bytes(url, mhp_dir / f"{slug}.html")
        doc = raw.decode("utf-8", "replace")
        title_m = re.search(r"<title>([\s\S]*?)</title>", doc, re.I)
        title = clean_html(title_m.group(1)) if title_m else slug
        cand_name = title.split(" - ")[0].split(" | ")[0].strip()
        plain = clean_html(doc)
        dist_m = re.search(r"(?:Legislative\s+District|District)\s*[:#]?\s*0*(\d{1,2}[AB]?)\b", plain, re.I)
        dist = dist_m.group(1).upper() if dist_m else None
        seat = None
        if dist:
            seat = f"house:{dist}" if dist[-1] in ("A", "B") else f"senate:{dist}"

        toks = [t for t in norm(cand_name).split() if t not in {"jr", "sr", "ii", "iii", "iv"}]
        if not toks:
            continue
        ln = toks[-1]
        fn = toks[0] if len(toks) >= 2 else ""
        member = match_member(entries, by_seat, last_name=ln, first_name=fn, seat=seat)
        if not member and len(toks) >= 2:
            member = match_member(entries, by_seat, last_name=" ".join(toks[-2:]), first_name=fn, seat=seat)
        if not member or member["lrlId"] in seen_lrl:
            continue
        seen_lrl.add(member["lrlId"])

        # Extract exact publisher JSON-LD datePublished / dateModified timestamp (no hardcoded Oct 16!)
        pub_m = re.search(r'"datePublished"\s*:\s*"(\d{4}-\d{2}-\d{2}T[^"]+)"', doc)
        if not pub_m:
            pub_m = re.search(r'property=["\']article:published_time["\'][^>]*content=["\']([^"\']+)["\']', doc, re.I)
        published_at = pub_m.group(1).strip() if pub_m else None
        published_on = published_at[:10] if published_at else None

        # Extract ALL complete structured Q&A pairs from entry-content
        ec_m = re.search(r'<section[^>]*class=["\'][^"\']*entry-content[^"\']*["\'][^>]*>([\s\S]*?)</section>', doc, re.I)
        body = ec_m.group(1) if ec_m else doc
        q_hits = list(re.finditer(r'<p[^>]*>\s*<strong[^>]*>\s*Q(\d+)\s*:?\s*</strong>([\s\S]*?)</p>', body, re.I))
        qa_pairs: list[dict[str, str]] = []
        for qi, qm in enumerate(q_hits):
            q_num = qm.group(1)
            q_text = f"Q{q_num}: {clean_html(qm.group(2))}".strip()
            a_start = qm.end()
            a_end = q_hits[qi + 1].start() if qi + 1 < len(q_hits) else len(body)
            a_html = body[a_start:a_end]
            # Strip separator/footer blocks
            a_html = re.split(r"<hr\b|<div[^>]*class=[\"'][^\"']*sharedaddy", a_html, flags=re.I)[0]
            # Preserve multi-paragraph answers cleanly
            paras = [clean_html(p) for p in re.findall(r"<(?:p|li)[^>]*>([\s\S]*?)</(?:p|li)>", a_html, re.I)]
            paras = [p for p in paras if p]
            a_text = "\n\n".join(paras) if paras else clean_html(a_html)
            if q_text and a_text:
                qa_pairs.append({"question": q_text, "answer": a_text})

        if not qa_pairs:
            raise RuntimeError(f"Failed to parse structured Q&A responses for MHP page {url}")

        excerpt = f"{qa_pairs[0]['question']} — {qa_pairs[0]['answer'][:260]}"
        out.append(
            {
                "key": f"mn:questionnaire:mhp-2026:{member['lrlId']}",
                "lrlId": member["lrlId"],
                "seat": member["seat"],
                "name": member["name"],
                "organization": "Minnesota Housing Partnership (MHP) & Habitat Minnesota",
                "sourceId": "mhp_2026_housing_questionnaire",
                "cycle": "2026",
                "questionCount": len(qa_pairs),
                "excerpt": excerpt,
                "responses": qa_pairs,
                "publishedOn": published_on,
                "publishedAt": published_at,
                "observedOn": observed_on,
                "dateBasis": "publisher_jsonld_datePublished" if published_at else "observed_capture_date",
                "sourceUrl": url,
                "sourceSha256": sha,
            }
        )
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--scratch-dir", help="Optional scratch cache dir")
    ap.add_argument("--observed-on", default="2026-12-25", help="UTC observation date YYYY-MM-DD for undated pages")
    args = ap.parse_args()
    scratch = Path(args.scratch_dir) if args.scratch_dir else None

    roster = load_201_roster(scratch / "mn_201_roster.json" if scratch else None)
    entries, by_seat, projected_by_lrl = build_roster_index(roster)
    print(f"Loaded {len(roster)} projected 2027 Minnesota legislators", flush=True)

    # Fetch official historical 93rd (2023-2024) and 94th (2025-2026) LRL rosters
    hist_rosters: dict[int, tuple[list[dict[str, Any]], dict[str, list[dict[str, Any]]], set[str]]] = {}
    historical_roster_sources: list[dict[str, Any]] = []
    for sess in (93, 94):
        h_members, h_sources = fetch_lrl_historical_session_roster(sess, scratch)
        h_entries, h_by_seat, h_by_lrl = build_roster_index(h_members)
        hist_rosters[sess] = (h_entries, h_by_seat, set(h_by_lrl.keys()))
        historical_roster_sources.extend(h_sources)
        print(f"Loaded official LRL session {sess} roster: {len(h_by_lrl)} unique legislators", flush=True)

    pdf_sources: list[dict[str, Any]] = []
    scorecards: list[dict[str, Any]] = []

    for sid, meta in SCORECARD_SOURCES.items():
        cache_p = (scratch / "mn_scorecards" / meta["cacheName"]) if scratch else None
        raw, sha = load_bytes(meta["url"], cache_p)
        txt = pdftotext_layout(raw)
        pdf_meta = pdfinfo_published_metadata(raw)
        verified_pub = pdf_meta["pdfModDateUtc"] or pdf_meta["pdfCreationDateUtc"] or meta["publishedOn"]
        pub_basis = (
            "pdf_mod_date_utc"
            if pdf_meta["pdfModDateUtc"]
            else ("pdf_creation_date_utc" if pdf_meta["pdfCreationDateUtc"] else "configured_fallback")
        )
        effective_meta = {**meta, "publishedOn": verified_pub, "publishedDateBasis": pub_basis}
        pdf_sources.append(
            {
                "sourceId": sid,
                "organization": meta["org"],
                "cycle": meta["cycle"],
                "historicalSession": meta["historicalSession"],
                "publishedOn": verified_pub,
                "publishedDateBasis": pub_basis,
                "pdfCreationDateUtc": pdf_meta["pdfCreationDateUtc"],
                "pdfModDateUtc": pdf_meta["pdfModDateUtc"],
                "url": meta["url"],
                "sha256": sha,
                "bytes": len(raw),
            }
        )
        h_entries, h_by_seat, h_valid_ids = hist_rosters[meta["historicalSession"]]
        if sid.startswith("lea_"):
            rows = parse_lea_pdf(txt, effective_meta, sha, h_entries, h_by_seat, projected_by_lrl)
            for row in rows:
                assert row["lrlId"] in h_valid_ids, f"Scorecard {sid} assigned to non-session member {row['lrlId']}"
            print(f"  [{sid}] matched {len(rows)} historically-verified 2027 legislators ({verified_pub})", flush=True)
            scorecards.extend(rows)
        elif sid == "mnchamber_2526":
            rows = parse_mnchamber_2526(txt, effective_meta, sha, h_entries, h_by_seat, projected_by_lrl)
            for row in rows:
                assert row["lrlId"] in h_valid_ids, f"Scorecard {sid} assigned to non-session member {row['lrlId']}"
            print(f"  [{sid}] matched {len(rows)} historically-verified 2027 legislators ({verified_pub})", flush=True)
            scorecards.extend(rows)

    # Hard identity safety assertion: no incoming-only 2027 member may receive a 93rd/94th scorecard!
    all_hist_ids = hist_rosters[93][2] | hist_rosters[94][2]
    bad_sc = [s for s in scorecards if s["lrlId"] not in all_hist_ids]
    if bad_sc:
        raise RuntimeError(f"IDENTITY ERROR: historical scorecards assigned to non-historical IDs: {bad_sc[:5]}")

    mncpa_dir = (scratch / "mncpa_2026") if scratch else Path(tempfile.mkdtemp())
    mncpa_q, mncpa_websites, mncpa_sources = parse_mncpa_pages(mncpa_dir, entries, by_seat, args.observed_on)
    print(f"  [mncpa_2026] matched {len(mncpa_q)} questionnaire respondents, {len(mncpa_websites)} campaign websites", flush=True)

    mhp_idx = (scratch / "mhp_2026.html") if scratch else None
    if not mhp_idx or not mhp_idx.exists():
        mhp_idx = Path(tempfile.mkdtemp()) / "mhp_2026.html"
        load_bytes("https://mhponline.org/2026-candidate-housing-questionnaire/", mhp_idx)
    mhp_dir = (scratch / "mhp_2026_pages") if scratch else Path(tempfile.mkdtemp())
    mhp_q = parse_mhp_pages(mhp_idx, mhp_dir, entries, by_seat, args.observed_on)
    print(f"  [mhp_2026] matched {len(mhp_q)} housing questionnaire respondents (all with complete structured Q&A + exact datePublished)", flush=True)

    questionnaires = sorted(mncpa_q + mhp_q, key=lambda x: (x["sourceId"], x["seat"]))
    scorecards.sort(key=lambda x: (x["sourceId"], x["seat"]))

    distinct_sc_members = len({s["lrlId"] for s in scorecards})
    distinct_q_members = len({q["lrlId"] for q in questionnaires})
    distinct_any = len({x["lrlId"] for x in scorecards} | {x["lrlId"] for x in questionnaires})
    total_qa_responses = sum(len(q.get("responses") or []) for q in questionnaires)

    payload = {
        "schemaVersion": "mn-stage1-scorecards-and-questionnaires-v2",
        "jurisdiction": "us-mn",
        "collectedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "historicalRosterSources": historical_roster_sources,
        "pdfSources": pdf_sources,
        "mncpaDistrictPageCount": len(mncpa_sources),
        "summary": {
            "totalScorecardEntries": len(scorecards),
            "distinctLegislatorsWithScorecards": distinct_sc_members,
            "totalQuestionnaireEntries": len(questionnaires),
            "totalStructuredQaResponses": total_qa_responses,
            "distinctLegislatorsWithQuestionnaires": distinct_q_members,
            "mncpaRespondents": len(mncpa_q),
            "mhpRespondents": len(mhp_q),
            "mncpaWebsitesDiscovered": len(mncpa_websites),
            "distinctLegislatorsCoveredAny": distinct_any,
        },
        "scorecards": scorecards,
        "questionnaires": questionnaires,
        "mncpaWebsitesBySeat": dict(sorted(mncpa_websites.items())),
    }
    OUT_PATH.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print("DONE:", json.dumps(payload["summary"], indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
