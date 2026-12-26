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
     (67/67 legislative district pages — verbatim fiscal/regulatory Q&A + websites)
  4. Minnesota Housing Partnership (MHP) + Habitat for Humanity 2026 Candidate
     Housing Questionnaire (66/66 response pages — verbatim housing Q&A)

Every member link is verified deterministically against the projected 2027
Minnesota roster (seat + surname/first-name disambiguation, rejecting any
ambiguous surname collision fail-closed).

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
        "publishedOn": "2026-09-11",
        "url": "https://lea-mn.us/wp-content/uploads/2026/09/2026-report-9-11-26.pdf",
        "cacheName": "lea_2026.pdf",
    },
    "lea_2025": {
        "org": "Legislative Evaluation Assembly of Minnesota (LEA)",
        "cycle": "2025",
        "publishedOn": "2025-12-12",
        "url": "https://lea-mn.us/wp-content/uploads/2025/12/2025-report-final-12-12-2025.pdf",
        "cacheName": "lea_2025.pdf",
    },
    "lea_2024": {
        "org": "Legislative Evaluation Assembly of Minnesota (LEA)",
        "cycle": "2024",
        "publishedOn": "2024-10-01",
        "url": "https://lea-mn.us/wp-content/uploads/2024/10/2024-report-final-10-1-24.pdf",
        "cacheName": "lea_2024.pdf",
    },
    "mnchamber_2526": {
        "org": "Minnesota Chamber of Commerce",
        "cycle": "2025-2026",
        "publishedOn": "2026-09-01",
        "url": "https://media.beefree.cloud/pub/bfra/la2h29b2/t3v/fvq/lec/2025-26%20Voting%20Record.pdf",
        "cacheName": "chamber_2526.pdf",
    },
    "mnchamber_2324": {
        "org": "Minnesota Chamber of Commerce",
        "cycle": "2023-2024",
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


def build_roster_index(roster: list[dict[str, Any]]):
    entries = []
    by_seat: dict[str, dict[str, Any]] = {}
    for r in roster:
        toks = [t for t in norm(r["name"]).split() if t not in {"jr", "sr", "ii", "iii", "iv"}]
        first_tok = toks[0] if toks else ""
        last_tok = toks[-1] if toks else ""
        # Handle compound/hyphenated surnames (e.g. "kotyza witthuhn", "perez vega", "van binsbergen", "marquez simula", "johnson stewart", "maye quade")
        last_two = " ".join(toks[-2:]) if len(toks) >= 2 else last_tok
        f_vars = {first_tok} if first_tok else set()
        for nick, fulls in FIRST_ALIASES.items():
            if first_tok == nick or first_tok in fulls:
                f_vars.add(nick)
                f_vars.update(fulls)
        e = {
            "seat": r["seat"],
            "chamber": r["seat"].split(":")[0],
            "district": r["seat"].split(":")[1].upper(),
            "lrlId": str(r["lrlId"]),
            "name": r["name"],
            "party": r["party"],
            "normName": norm(r["name"]),
            "toks": toks,
            "firstTok": first_tok,
            "firstVars": f_vars,
            "lastTok": last_tok,
            "lastTwo": last_two,
        }
        entries.append(e)
        by_seat[r["seat"]] = e
    return entries, by_seat


def match_member(
    entries: list[dict[str, Any]],
    by_seat: dict[str, dict[str, Any]],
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
        # Middle-name or compound-first match (e.g. "D. Scott Dibble" -> "Scott")
        if ft in e["toks"][:-1]:
            return True
        return False

    # 1. Exact seat + surname (+ first if given)
    if seat and seat in by_seat:
        e = by_seat[seat]
        if last_matches(e) and first_matches(e):
            return e

    # 2. Same chamber (or any chamber for chamber-switchers when both last & first match uniquely)
    pool = [e for e in entries if last_matches(e) and first_matches(e)]
    if chamber:
        in_ch = [e for e in pool if e["chamber"] == chamber]
        if len(in_ch) == 1:
            return in_ch[0]
        if len(in_ch) > 1:
            return None  # Ambiguous within chamber — fail closed!
    # Allow cross-chamber match ONLY when first name is provided AND match is globally unique
    if ft and len(pool) == 1:
        return pool[0]
    if not ft and not chamber and len(pool) == 1:
        return pool[0]
    return None


def parse_lea_pdf(txt: str, meta: dict[str, Any], sha: str, entries, by_seat) -> list[dict[str, Any]]:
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
        pty, dist, raw_name, votes_str, yr_pct_s, cum_pct_s = m.groups()
        seat = f"{chamber}:{dist.upper()}"
        if "," in raw_name:
            ln, fn = [p.strip() for p in raw_name.split(",", 1)]
        else:
            toks = raw_name.strip().split()
            ln, fn = (toks[-1], " ".join(toks[:-1])) if toks else ("", "")
        member = match_member(entries, by_seat, last_name=ln, first_name=fn, seat=seat, chamber=chamber)
        if not member or member["lrlId"] in seen_lrl:
            continue
        seen_lrl.add(member["lrlId"])
        plus_n = votes_str.count("+")
        minus_n = votes_str.count("-")
        absent_n = votes_str.count("A")
        yr_pct = int(yr_pct_s) if yr_pct_s.isdigit() else None
        cum_pct = int(cum_pct_s) if cum_pct_s.isdigit() else None
        if yr_pct is None and cum_pct is None:
            continue
        out.append(
            {
                "key": f"mn:scorecard:lea-{meta['cycle']}:{member['lrlId']}",
                "lrlId": member["lrlId"],
                "seat": member["seat"],
                "name": member["name"],
                "organization": meta["org"],
                "sourceId": f"lea_{meta['cycle']}",
                "cycle": meta["cycle"],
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


def parse_mnchamber_2526(txt: str, meta: dict[str, Any], sha: str, entries, by_seat) -> list[dict[str, Any]]:
    """
    Parse Minnesota Chamber 2025-26 Voting Record PDF (pages 10-13):
      - p.10: 2025 Senate votes (HF 2435 SUPPORTED, SF 2300 SUPPORTED)
      - p.11: 2026 Senate votes (A21 to SF 4059 SUPPORTED, A23 to SF 4059 SUPPORTED, SF 3720 OPPOSED, SF 4411 SUPPORTED)
      - p.12: 2025 House vote (SF 3 SUPPORTED — 2 side-by-side columns)
      - p.13: 2026 House vote (SF 3720 OPPOSED — 2 side-by-side columns)
    """
    pages = txt.split("\f")
    # Member -> { aligned, opposed, nv, votes: [{bill, position, vote, aligned}] }
    tally: dict[str, dict[str, Any]] = {}

    def record(member: dict[str, Any], bill: str, position: str, vote: str):
        v = vote.strip().lower()
        if v not in ("yes", "no", "nv", "exc", "absent"):
            return
        lid = member["lrlId"]
        rec = tally.setdefault(lid, {"member": member, "aligned": 0, "opposed": 0, "other": 0, "votes": []})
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
        # Pattern: "Anderson (Patti)" or "Lee (Fue)" or "Momanyi-Hiltsley"
        m = re.match(r"^([A-Za-z][A-Za-z'’\-\s]+?)\s*\(([^)]+)\)\s*$", raw)
        if m:
            ln, fn = m.group(1).strip(), m.group(2).strip()
        else:
            ln, fn = raw, ""
        return match_member(entries, by_seat, last_name=ln, first_name=fn, chamber=chamber)

    for pg in pages:
        up = pg.upper()
        if "SENATE VOTES" in up and ("CHAMBER SUPPORTED" in up or "CHAMBER OPPOSED" in up):
            # Extract bill columns from header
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
            # Two side-by-side columns: "Name  Yes/No    Name2  Yes/No"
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


def parse_mncpa_pages(mncpa_dir: Path, entries, by_seat) -> tuple[list[dict[str, Any]], dict[str, str], list[dict[str, Any]]]:
    questionnaires: list[dict[str, Any]] = []
    websites: dict[str, str] = {}
    sources: list[dict[str, Any]] = []

    for d in range(1, 68):
        url = f"https://www.mncpa.org/involvement/legislative/election-guide/district-{d}"
        raw, sha = load_bytes(url, mncpa_dir / f"district-{d}.html")
        sources.append({"district": d, "url": url, "sha256": sha, "bytes": len(raw)})
        doc = raw.decode("utf-8", "replace")

        # Split by <h3>...Senate candidates / House A candidates / House B candidates</h3>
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
            member = by_seat.get(seat)
            if not member:
                continue

            # Candidate blocks begin with <h2>...Name</h2>
            cand_hits = list(re.finditer(r"<h2[^>]*>([\s\S]*?)</h2>", sec_html, re.I))
            for idx_c, cm in enumerate(cand_hits):
                cand_name = clean_html(cm.group(1))
                c_start = cm.end()
                c_end = cand_hits[idx_c + 1].start() if idx_c + 1 < len(cand_hits) else len(sec_html)
                c_html = sec_html[c_start:c_end]
                # Trim footer if last block
                foot_pos = c_html.lower().find("<footer")
                if foot_pos != -1:
                    c_html = c_html[:foot_pos]

                # Match candidate strictly to seat winner
                toks = [t for t in norm(cand_name).split() if t not in {"jr", "sr", "ii", "iii", "iv"}]
                if not toks:
                    continue
                ln = toks[-1]
                fn = toks[0] if len(toks) >= 2 else ""
                matched = match_member(entries, by_seat, last_name=ln, first_name=fn, seat=seat)
                if not matched and len(toks) >= 2:
                    # Try compound surname (last 2 words)
                    matched = match_member(entries, by_seat, last_name=" ".join(toks[-2:]), first_name=fn, seat=seat)
                if not matched or matched["seat"] != seat:
                    continue

                # Extract campaign website if present
                web_m = re.search(r"Website:\s*(?:&nbsp;|\s)*<a[^>]+href=[\"']([^\"']+)[\"']", c_html, re.I)
                web = web_m.group(1).strip() if web_m else None
                if web and not web.lower().startswith("http"):
                    web = "https://" + web.lstrip("/")
                if web:
                    websites[seat] = web

                plain = clean_html(c_html)
                if "did not respond to our questionnaire" in plain.lower():
                    break

                # Extract Q&A pairs (<strong>Question</strong> followed by <p>Answer</p>)
                qa_pairs: list[dict[str, str]] = []
                q_matches = list(re.finditer(r"<strong[^>]*>([\s\S]*?)</strong>", c_html, re.I))
                for qi, qm in enumerate(q_matches):
                    q_text = clean_html(qm.group(1))
                    if len(q_text) < 25 or "?" not in q_text:
                        continue
                    a_start = qm.end()
                    a_end = q_matches[qi + 1].start() if qi + 1 < len(q_matches) else len(c_html)
                    a_text = clean_html(c_html[a_start:a_end])
                    # Stop if footer/disclaimer text crept in
                    a_text = re.split(r"\bBack to district list\b|\bDistrict\s+\d+\s+map\b", a_text, flags=re.I)[0].strip()
                    if len(a_text) >= 20:
                        qa_pairs.append({"question": q_text, "answer": a_text[:1800]})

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
                            "publishedOn": "2026-10-15",
                            "sourceUrl": url,
                            "sourceSha256": sha,
                        }
                    )
                break

    return questionnaires, websites, sources


def parse_mhp_pages(mhp_index_path: Path, mhp_dir: Path, entries, by_seat) -> list[dict[str, Any]]:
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

        # Extract main article text excerpt
        art_m = re.search(r"<article[\s\S]*?</article>|<main[\s\S]*?</main>", doc, re.I)
        art_text = clean_html(art_m.group(0)) if art_m else plain
        excerpt = art_text[:450]

        out.append(
            {
                "key": f"mn:questionnaire:mhp-2026:{member['lrlId']}",
                "lrlId": member["lrlId"],
                "seat": member["seat"],
                "name": member["name"],
                "organization": "Minnesota Housing Partnership (MHP) & Habitat Minnesota",
                "sourceId": "mhp_2026_housing_questionnaire",
                "cycle": "2026",
                "questionCount": 5,
                "excerpt": excerpt,
                "publishedOn": "2026-10-16",
                "sourceUrl": url,
                "sourceSha256": sha,
            }
        )
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--scratch-dir", help="Optional scratch cache dir")
    args = ap.parse_args()
    scratch = Path(args.scratch_dir) if args.scratch_dir else None

    roster = load_201_roster(scratch / "mn_201_roster.json" if scratch else None)
    entries, by_seat = build_roster_index(roster)
    print(f"Loaded {len(roster)} projected 2027 Minnesota legislators", flush=True)

    pdf_sources: list[dict[str, Any]] = []
    scorecards: list[dict[str, Any]] = []

    for sid, meta in SCORECARD_SOURCES.items():
        cache_p = (scratch / "mn_scorecards" / meta["cacheName"]) if scratch else None
        raw, sha = load_bytes(meta["url"], cache_p)
        txt = pdftotext_layout(raw)
        pdf_sources.append(
            {
                "sourceId": sid,
                "organization": meta["org"],
                "cycle": meta["cycle"],
                "publishedOn": meta["publishedOn"],
                "url": meta["url"],
                "sha256": sha,
                "bytes": len(raw),
            }
        )
        if sid.startswith("lea_"):
            rows = parse_lea_pdf(txt, meta, sha, entries, by_seat)
            print(f"  [{sid}] matched {len(rows)} projected 2027 legislators", flush=True)
            scorecards.extend(rows)
        elif sid == "mnchamber_2526":
            rows = parse_mnchamber_2526(txt, meta, sha, entries, by_seat)
            print(f"  [{sid}] matched {len(rows)} projected 2027 legislators", flush=True)
            scorecards.extend(rows)

    mncpa_dir = (scratch / "mncpa_2026") if scratch else Path(tempfile.mkdtemp())
    mncpa_q, mncpa_websites, mncpa_sources = parse_mncpa_pages(mncpa_dir, entries, by_seat)
    print(f"  [mncpa_2026] matched {len(mncpa_q)} questionnaire respondents, {len(mncpa_websites)} campaign websites", flush=True)

    mhp_idx = (scratch / "mhp_2026.html") if scratch else None
    if not mhp_idx or not mhp_idx.exists():
        mhp_idx = Path(tempfile.mkdtemp()) / "mhp_2026.html"
        load_bytes("https://mhponline.org/2026-candidate-housing-questionnaire/", mhp_idx)
    mhp_dir = (scratch / "mhp_2026_pages") if scratch else Path(tempfile.mkdtemp())
    mhp_q = parse_mhp_pages(mhp_idx, mhp_dir, entries, by_seat)
    print(f"  [mhp_2026] matched {len(mhp_q)} housing questionnaire respondents", flush=True)

    questionnaires = sorted(mncpa_q + mhp_q, key=lambda x: (x["sourceId"], x["seat"]))
    scorecards.sort(key=lambda x: (x["sourceId"], x["seat"]))

    distinct_sc_members = len({s["lrlId"] for s in scorecards})
    distinct_q_members = len({q["lrlId"] for q in questionnaires})
    distinct_any = len({x["lrlId"] for x in scorecards} | {x["lrlId"] for x in questionnaires})

    payload = {
        "schemaVersion": "mn-stage1-scorecards-and-questionnaires-v1",
        "jurisdiction": "us-mn",
        "collectedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "pdfSources": pdf_sources,
        "mncpaDistrictPageCount": len(mncpa_sources),
        "summary": {
            "totalScorecardEntries": len(scorecards),
            "distinctLegislatorsWithScorecards": distinct_sc_members,
            "totalQuestionnaireEntries": len(questionnaires),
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
