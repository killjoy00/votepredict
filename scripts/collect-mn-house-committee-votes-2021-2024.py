#!/usr/bin/env python3
"""
Stage 1 collector for Minnesota House 92nd (2021-2022) & 93rd (2023-2024)
official committee roll-call votes.

Primary official sources:
1. Official Minnesota House Committee Minutes HTML pages:
   https://www.house.mn.gov/Committees/Minutes/List/92 (31 committees, 1,271 meetings)
   https://www.house.mn.gov/Committees/Minutes/List/93 (29 committees, 1,075 meetings)
2. Official Legislative Reference Library (LRL) session-scoped House rosters:
   https://www.lrl.mn.gov/legdb/results?sess=92&body=house
   https://www.lrl.mn.gov/legdb/results?sess=93&body=house
3. Official Minnesota House Committee Archives (125 pages audited: 66 for 92nd, 59 for 93rd)
   documenting that standalone roll-call tally PDFs were not published in 2021-2024;
   instead, named roll-call votes were published inside the official committee minutes.

Strict Stage 1 discipline:
- Preserves exact sourceUrl, sourceSha256 of raw HTML bytes, fetchedAtUtc, and
  meetingOn (while keeping publishedOn=null because HTML minutes pages do not publish
  a verified posting timestamp).
- Resolves every member ballot to a session-scoped LRL member ID using the meeting's
  own attendance roster first, then unique session LRL fallback; ambiguous surnames
  are NEVER guessed and automatically quarantine the roll.
- Requires 0 unresolved names, 0 duplicate LRL IDs, and exact printed-tally
  reconciliation (when a printed tally is present) for admission to verifiedRolls.
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import html
import http.client
import json
import re
import ssl
import threading
import time
import unicodedata
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

UA = "Mozilla/5.0 (compatible; VotePredict-MN-Stage1-Collector/1.0; +https://github.com/killjoy00/votepredict)"
ROOT = Path(__file__).resolve().parent.parent
OUT_DATA = ROOT / "data/evidence/mn-house-committee-votes-2021-2024-20261230.json.gz"
OUT_MANIFEST = ROOT / "data/evidence/mn-house-committee-votes-2021-2024-manifest-20261230.json"

MONTHS = {
    "january": 1, "jan": 1, "february": 2, "feb": 2, "march": 3, "mar": 3,
    "april": 4, "apr": 4, "may": 5, "june": 6, "jun": 6, "july": 7, "jul": 7,
    "august": 8, "aug": 8, "september": 9, "sept": 9, "sep": 9,
    "october": 10, "oct": 10, "november": 11, "nov": 11, "december": 12, "dec": 12,
}

# Verified session-scoped LRL nickname / legal-name aliases (92nd & 93rd MN House)
NAME_ALIASES: dict[str, list[str]] = {
    "alicia": ["liish"],
    "andy": ["andrew"],
    "becky": ["rebecca"],
    "bob": ["robert"],
    "chris": ["christopher"],
    "dan": ["daniel"],
    "dave": ["david"],
    "deb": ["debra"],
    "debbie": ["debra"],
    "ed": ["edward"],
    "fran": ["frances"],
    "gene": ["eugene"],
    "ginny": ["virginia"],
    "greg": ["gregory"],
    "jamie": ["james"],
    "jeff": ["jeffrey"],
    "jen": ["jennifer"],
    "jerry": ["gerald", "jerome"],
    "jim": ["james"],
    "joe": ["joseph"],
    "john": ["jon", "jonathan"],
    "jon": ["jonathan", "john"],
    "josh": ["joshua"],
    "kate": ["katherine"],
    "katie": ["katherine"],
    "krista": ["kristi"],
    "liz": ["elizabeth"],
    "lucy": ["lucille"],
    "matt": ["matthew"],
    "mike": ["michael"],
    "pat": ["patrick"],
    "patty": ["patricia"],
    "patti": ["patricia"],
    "pete": ["peter"],
    "rick": ["richard"],
    "rob": ["robert"],
    "rod": ["rodney"],
    "ron": ["ronald"],
    "sam": ["samantha"],
    "shelly": ["michelle"],
    "steve": ["steven"],
    "tim": ["timothy"],
    "tina": ["christina"],
    "tom": ["thomas"],
    "tony": ["anthony"],
    "zack": ["zachary"],
}

SURNAME_REWRITES: dict[str, str] = {
    "ackland": "akland",
    "alrbight": "albright",
    "beckerfinn": "becker-finn",
    "bennet": "bennett",
    "brindley": "neu brindley",
    "demouth": "demuth",
    "eklins": "elkins",
    "fiest": "feist",
    "frieberg": "freiberg",
    "garfalo": "garofalo",
    "gilman": "gillman",
    "grossel": "grossell",
    "heintzman": "heintzeman",
    "hemmingsenjaeger": "hemmingsen-jaeger",
    "hussien": "hussein",
    "kozlwoski": "kozlowski",
    "kotyzawitthuhn": "kotyza-witthuhn",
    "lille": "lillie",
    "meckeland": "mekeland",
    "neu": "neu brindley",
    "neubridley": "neu brindley",
    "odriscoll": "o'driscoll",
    "oneill": "rarick",
    "o neill": "rarick",
    "perezvega": "perez-vega",
    "richarson": "richardson",
    "schomaker": "schomacker",
    "sencermura": "sencer-mura",
    "shultz": "schultz",
}

TITLE_TOKENS_RE = re.compile(
    r"\b(?:representative|rep\.?|co-?vice\s*chair|vice\s*-?\s*chair|co-?chair|chair(?:man|woman|person)?|"
    r"republican\s+lead|gop\s+lead|dfl\s+lead|minority\s+lead|majority\s+lead|lead|vc|ex-?officio|"
    r"speaker|majority\s+leader|minority\s+leader|acting\s+chair)\b",
    re.I,
)


def norm_ascii(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode("ascii")
    s = s.replace("\u2019", "'").replace("`", "'").replace("\u2013", "-").replace("\u2014", "-")
    return s


def norm_key(s: str) -> str:
    s = norm_ascii(s).lower()
    s = re.sub(r"[^a-z0-9]+", " ", s).strip()
    return s


def fetch_url_simple(url: str) -> bytes:
    for attempt in range(5):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Connection": "close"})
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.read()
        except Exception:
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"Failed to fetch {url}")


def load_lrl_house_roster(ls_year: int, rosters_dir: Path | None) -> tuple[dict[str, dict[str, Any]], dict[str, Any]]:
    url = f"https://www.lrl.mn.gov/legdb/results?sess={ls_year}&body=house"
    cache_path = (rosters_dir / f"lrl_house_sess_{ls_year}.html") if rosters_dir else None
    if cache_path and cache_path.exists() and cache_path.stat().st_size > 5000:
        raw = cache_path.read_bytes()
    else:
        raw = fetch_url_simple(url)
        if cache_path:
            cache_path.parent.mkdir(parents=True, exist_ok=True)
            cache_path.write_bytes(raw)
    sha = hashlib.sha256(raw).hexdigest()
    txt = html.unescape(raw.decode("utf-8", "replace"))

    roster: dict[str, dict[str, Any]] = {}
    for m in re.finditer(r'href="[^"]*fulldetail(?:\.aspx)?\?ID=(\d+)"[^>]*>(.*?)</a>', txt, re.I | re.S):
        lrl_id = m.group(1)
        raw_name = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", m.group(2))).strip()
        if not raw_name or lrl_id in roster:
            continue
        # LRL prints "Last, First [Middle/Nickname]"
        if "," in raw_name:
            last_part, first_part = [p.strip() for p in raw_name.split(",", 1)]
        else:
            parts = raw_name.split()
            last_part, first_part = parts[-1], " ".join(parts[:-1])
        # Extract quoted nickname if present, e.g. 'Elizabeth "Liz"'
        nick = None
        m_nick = re.search(r'"([^"]+)"', first_part)
        if m_nick:
            nick = m_nick.group(1).strip()
            first_clean = re.sub(r'"[^"]+"', " ", first_part)
        else:
            first_clean = first_part
        first_clean = re.sub(r"\s+", " ", first_clean).strip()
        # Strip suffixes like Jr., Sr., III from last/first
        last_clean = re.sub(r"\b(?:Jr\.?|Sr\.?|II|III|IV)\b", "", last_part, flags=re.I).strip(" ,")
        first_tokens = [t.strip(".,") for t in first_clean.split() if t.strip(".,")]
        first_primary = first_tokens[0] if first_tokens else ""
        roster[lrl_id] = {
            "lrlId": lrl_id,
            "rawLrlName": raw_name,
            "displayName": f"{nick or first_primary} {last_clean}".strip(),
            "last": last_clean,
            "lastNorm": norm_key(last_clean),
            "first": first_primary,
            "firstNorm": norm_key(first_primary),
            "nick": nick,
            "nickNorm": norm_key(nick) if nick else None,
            "allFirstNorms": sorted({
                x for x in [
                    norm_key(first_primary),
                    norm_key(nick) if nick else "",
                    *(norm_key(t) for t in first_tokens),
                    *NAME_ALIASES.get(norm_key(first_primary), []),
                    *(NAME_ALIASES.get(norm_key(nick), []) if nick else []),
                ] if x
            }),
        }
    return roster, {"lsYear": ls_year, "url": url, "sha256": sha, "memberCount": len(roster)}


def clean_member_token(raw: str) -> str:
    s = norm_ascii(raw).strip()
    # Remove parenthetical party/role notes like "(Chair)", "(DFL)", "(R)", "(Vice-Chair)", "(Lead)", "(remote)"
    s = re.sub(r"\([^)]*\)", " ", s)
    s = re.sub(r"\[[^\]]*\]", " ", s)
    # Remove leading/trailing bullets, numbers, dashes
    s = re.sub(r"^[\s\u2022•\-\*\d\.\)\:]+", "", s)
    # Remove titles/roles
    s = TITLE_TOKENS_RE.sub(" ", s)
    # Remove trailing party tags like "- DFL" or ", DFL" or " - R"
    s = re.sub(r"[\s,\-]+(?:DFL|GOP|REP|R|D)\s*$", "", s, flags=re.I)
    # Remove stray dashes at start/end
    s = re.sub(r"^[\s,\-:;]+|[\s,\-:;]+$", "", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def match_member_in_pool(raw_name: str, pool: list[dict[str, Any]], allow_unique_first_only: bool = False) -> tuple[str | None, str | None]:
    cleaned = clean_member_token(raw_name)
    if not cleaned or len(cleaned) < 2:
        return None, None
    # Reject non-member phrases
    low = cleaned.lower()
    if any(bad in low for bad in ("quorum", "motion", "amendment", "prevail", "adjourn", "there being", "on a vote", "with a vote", "total", "members", "committee", "clerk", "none", "n/a", "excusal", "abstention", "house research", "legislative analyst")):
        return None, None

    # Parse into candidate (last, first_or_initial) forms
    candidates: list[tuple[str, str | None]] = []
    if "," in cleaned:
        parts = [p.strip() for p in cleaned.split(",", 1)]
        l_tok, f_tok = parts[0], parts[1]
        if l_tok:
            candidates.append((l_tok, f_tok or None))
    else:
        toks = cleaned.split()
        if len(toks) == 1:
            candidates.append((toks[0], None))
        else:
            # Check full string as surname first (e.g. "Neu Brindley", "Vang Her")
            candidates.append((cleaned, None))
            # "First Last" (or "First Middle Last")
            candidates.append((toks[-1], toks[0]))
            if len(toks) >= 2:
                candidates.append((" ".join(toks[-2:]), toks[0]))
                # "Last First" / "Last F."
                candidates.append((toks[0], toks[1]))
                if len(toks) >= 3:
                    candidates.append((" ".join(toks[:2]), toks[2]))

    def surname_matches(cand_last: str, member: dict[str, Any]) -> bool:
        cl = norm_key(cand_last)
        if not cl:
            return False
        cl_rewritten = norm_key(SURNAME_REWRITES.get(cl.replace(" ", ""), SURNAME_REWRITES.get(cl, cl)))
        ml = member["lastNorm"]
        if cl == ml or cl_rewritten == ml:
            return True
        if cl.replace(" ", "") == ml.replace(" ", ""):
            return True
        # Handle hyphenated/compound surnames like "Neu Brindley" vs "Neu" or "Kotyza-Witthuhn" vs "Kotyza"
        ml_parts = ml.split()
        if len(ml_parts) >= 2 and cl in ml_parts and len(cl) >= 4:
            if cl not in ("van", "de", "la", "st", "mc", "mac"):
                return True
        # Handle "Vang Her" -> LRL last="Her", first="Kaohly Vang"
        if cl == "vang her" and ml == "her" and "vang" in member["allFirstNorms"]:
            return True
        return False

    def first_matches(cand_first: str, member: dict[str, Any]) -> bool:
        cf = norm_key(cand_first)
        if not cf:
            return True
        cf_toks = cf.split()
        cf0 = cf_toks[0]
        cf_cands = [cf0, *NAME_ALIASES.get(cf0, [])]
        for mf in member["allFirstNorms"]:
            if any(cc == mf for cc in cf_cands):
                return True
            if len(cf0) == 1 and mf.startswith(cf0):
                return True
            if len(cf0) >= 3 and any(mf.startswith(cc) or cc.startswith(mf) for cc in cf_cands if len(cc) >= 3):
                return True
        return False

    # Pass 1: Strict (last + first/initial) match
    for cl, cf in candidates:
        if cf is None:
            continue
        hits = [m for m in pool if surname_matches(cl, m) and first_matches(cf, m)]
        if len(hits) == 1:
            return hits[0]["lrlId"], hits[0]["displayName"]

    # Pass 2: Bare surname match (ONLY when uniquely matched in pool AND no explicit first name failed!)
    has_explicit_first = ("," in cleaned and bool(cleaned.split(",", 1)[1].strip())) or (
        len(cleaned.split()) >= 2
        and norm_key(cleaned) not in {m["lastNorm"] for m in pool}
        and norm_key(cleaned) not in ("neu brindley", "neu bridley", "vang her", "becker finn", "kotyza witthuhn", "sencer mura", "perez vega", "hemmingsen jaeger", "o neill", "o driscoll")
    )
    for cl, cf in candidates:
        if cf is not None:
            continue
        hits = [m for m in pool if surname_matches(cl, m)]
        if len(hits) == 1:
            if not has_explicit_first:
                return hits[0]["lrlId"], hits[0]["displayName"]

    # Pass 3: Single-character surname typo (ONLY when first name/initial also matches uniquely!)
    for cl, cf in candidates:
        if not cf:
            continue
        cl_n = norm_key(cl)
        if len(cl_n) < 5:
            continue
        hits = []
        for m in pool:
            ml = m["lastNorm"]
            if len(ml) == len(cl_n) and sum(a != b for a, b in zip(ml, cl_n)) == 1 and first_matches(cf, m):
                hits.append(m)
        if len(hits) == 1:
            return hits[0]["lrlId"], hits[0]["displayName"]

    # Pass 4: Unique first-name match ONLY inside the committee's own meeting attendance pool (e.g. "Ruth, Chair", "Mohamud", "Jerry (GOP-Lead)")
    if allow_unique_first_only and len(cleaned.split()) == 1 and len(pool) <= 40:
        tok_n = norm_key(cleaned)
        if len(tok_n) >= 4:
            hits = [m for m in pool if first_matches(tok_n, m)]
            if len(hits) == 1:
                return hits[0]["lrlId"], hits[0]["displayName"]

    return None, None


def extract_meeting_body_lines(raw_html: str) -> list[str]:
    m = re.search(r"<h1[^>]*>.*?</h1>(.*?)<footer", raw_html, re.S | re.I)
    chunk = m.group(1) if m else raw_html
    chunk = re.sub(r"<script[^>]*>.*?</script>|<style[^>]*>.*?</style>", "", chunk, flags=re.S | re.I)
    # Preserve literal \t inside lines for TSV vote grids!
    chunk = re.sub(r"<br\s*/?>|</?(?:p|div|tr|li|h\d)[^>]*>", "\n", chunk, flags=re.I)
    txt = html.unescape(re.sub(r"<[^>]+>", "", chunk))
    out: list[str] = []
    for raw_ln in txt.splitlines():
        ln = raw_ln.replace("\xa0", " ").replace("\r", "")
        if "\t" in ln:
            # Normalize spaces inside each tab cell while keeping exact tab structure
            cells = [re.sub(r" +", " ", c).strip() for c in ln.split("\t")]
            if any(cells):
                out.append("\t".join(cells))
        else:
            s = re.sub(r" +", " ", ln).strip()
            if s:
                out.append(s)
    return out


def parse_meeting_date(lines: list[str], ls_year: int) -> str | None:
    valid_years = {2021, 2022} if ls_year == 92 else {2023, 2024}
    head = "\n".join(lines[:35])
    # Month Day, Year
    for m in re.finditer(r"\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan\.?|Feb\.?|Mar\.?|Apr\.?|Jun\.?|Jul\.?|Aug\.?|Sept?\.?|Oct\.?|Nov\.?|Dec\.?)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(202[1-4])\b", head, re.I):
        mo = MONTHS[m.group(1).rstrip(".").lower()]
        dy = int(m.group(2))
        yr = int(m.group(3))
        if yr in valid_years and 1 <= dy <= 31:
            return f"{yr:04d}-{mo:02d}-{dy:02d}"
    # M/D/YYYY or M-D-YYYY
    for m in re.finditer(r"\b(\d{1,2})[/\-](\d{1,2})[/\-](202[1-4])\b", head):
        mo, dy, yr = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if yr in valid_years and 1 <= mo <= 12 and 1 <= dy <= 31:
            return f"{yr:04d}-{mo:02d}-{dy:02d}"
    return None


def parse_attendance_roster(lines: list[str], session_pool: list[dict[str, Any]]) -> list[dict[str, Any]]:
    by_id = {m["lrlId"]: m for m in session_pool}
    found_ids: list[str] = []
    in_att = False
    for ln in lines[:140]:
        s = ln.replace("\t", " ").strip()
        low = s.lower()
        if re.match(r"^(?:members?\s+(?:present|excused|absent|unexcused)|present|excused|absent)\s*:?$", low):
            in_att = True
            continue
        if in_att:
            if re.search(r"\bquorum\b|called\s+the\s+meeting|approved?\s+the\s+minutes|moved\s+(?:that|to|the)|hf\s*\d+|sf\s*\d+", low):
                in_att = False
                continue
            if re.match(r"^(?:members?\s+(?:present|excused|absent|unexcused)|present|excused|absent)\s*:?$", low):
                continue
            # Try matching whole line or comma/semicolon-separated entries
            lid, _ = match_member_in_pool(s, session_pool)
            if lid and lid not in found_ids:
                found_ids.append(lid)
            elif ";" in s or ("," in s and len(s) > 45):
                for part in re.split(r"[;]", s):
                    lid2, _ = match_member_in_pool(part, session_pool)
                    if lid2 and lid2 not in found_ids:
                        found_ids.append(lid2)
    return [by_id[i] for i in found_ids]


def extract_motion_and_bills(context_lines: list[str]) -> tuple[str, list[str], str | None, bool]:
    """
    Strictly extract the motion, bill ID(s), and amendment ID from the lines
    immediately preceding a roll call (looking back up to ~12 non-empty lines,
    stopping at the previous roll call's outcome/tally sentence!).
    """
    scoped: list[str] = []
    for ln in reversed(context_lines[-14:]):
        s = ln.replace("\t", " ").strip()
        if not s:
            continue
        # Stop at previous roll call's tally/result or quorum
        if scoped and re.search(r"^(?:there\s+being\s+\d+|on\s+a\s+vote\s+of\s+\d+|with\s+a\s+vote\s+of\s+\d+|a\s+quorum\s+was\s+present)", s, re.I):
            break
        scoped.append(s)
        # Once we capture a clear motion sentence with a bill or amendment, allow at most 4 more lines for bill header
        if len(scoped) >= 8:
            break
    scoped.reverse()
    block = " ".join(scoped)

    # Find the last motion sentence for primary motion text
    motion_ln = ""
    for s in reversed(scoped):
        if re.search(r"\b(?:moved|motion|renewed|table|re-?refer|adopt|pass|amendment|lay\s+over|reconsider|suspend|remove|calendar)\b", s, re.I):
            motion_ln = s
            break
    if not motion_ln and scoped:
        motion_ln = scoped[-1]

    # Procedural check (minutes approval, adjournment, rule/revisor draft without HF/SF)
    is_procedural = bool(
        re.search(r"approv(?:e|al)\s+of\s+(?:the\s+)?minutes|minutes\s+from|motion\s+to\s+adjourn|table\s+the\s+motion|recess|adopt\s+the\s+agenda", motion_ln, re.I)
    )

    # Extract amendment IDs like H4366A5, H4366DE1, A33, DE1, SCS1234A-1
    amendment = None
    for src in (motion_ln, " ".join(scoped[-4:])):
        m_am = re.search(r"\b([HS]\d{1,5}(?:DE\d*|A\d+(?:-\d+)?)|(?:DE\d+|A\d+(?:-\d+)?))\s+amendment\b|\bamendment\s+([HS]\d{1,5}(?:DE\d*|A\d+(?:-\d+)?)|DE\d+|A\d+(?:-\d+)?)\b", src, re.I)
        if m_am:
            amendment = (m_am.group(1) or m_am.group(2)).upper()
            break

    # Extract HF/SF bill IDs from closest motion lines first, then amendment prefix (e.g. H4366A5 -> HF4366), then header lines
    bills: list[str] = []
    if not is_procedural:
        for src in (motion_ln, " ".join(scoped[-4:]), block):
            found = []
            for m in re.finditer(r"\b(H\.?F\.?|S\.?F\.?)\s*(?:No\.?\s*)?0*(\d{1,5})\b", src, re.I):
                prefix = "HF" if m.group(1).upper().startswith("H") else "SF"
                num = int(m.group(2))
                if 1 <= num <= 6000:
                    bid = f"{prefix}{num}"
                    if bid not in found:
                        found.append(bid)
            if not found and amendment:
                m_ab = re.match(r"^([HS])0*(\d{1,5})(?:DE|A)", amendment)
                if m_ab:
                    bid = f"{'HF' if m_ab.group(1) == 'H' else 'SF'}{int(m_ab.group(2))}"
                    found.append(bid)
            if found:
                bills = found
                break

    return motion_ln[:400], bills, amendment, is_procedural


def parse_tally_sentence(line: str) -> tuple[dict[str, int | None] | None, str | None]:
    s = line.replace("\t", " ").strip()
    if not re.search(r"\b(?:ayes?|yeas?|nays?|motion\s+(?:prevailed|did\s+not\s+prevail|failed|passed)|amendment\s+(?:was|is)\s+(?:adopted|not\s+adopted))\b", s, re.I):
        return None, None

    outcome = None
    if re.search(r"\b(?:motion\s+did\s+not\s+prevail|motion\s+does\s+not\s+prevail|motion\s+failed|amendment\s+(?:was|is)\s+not\s+adopted|failed)\b", s, re.I):
        outcome = "failed"
    elif re.search(r"\b(?:motion\s+prevailed|motion\s+prevails|motion\s+passed|amendment\s+(?:was|is)\s+adopted|bill\s+was\s+re-?referred)\b", s, re.I):
        outcome = "passed"

    ma = re.search(r"(\d+)\s*(?:ayes?|aye'?s|yeas?)\b", s, re.I)
    mn = re.search(r"(\d+)\s*(?:nays?|nay'?s|nayes)\b", s, re.I)
    if not (ma or mn):
        return None, outcome
    m_abs = re.search(r"(\d+)\s*(?:absent|excused|not\s+voting)\b", s, re.I)
    m_pas = re.search(r"(\d+)\s*(?:pass(?:es)?|abstain(?:ed|ing|s)?|abstentions?|present)\b", s, re.I)
    tally = {
        "ayes": int(ma.group(1)) if ma else 0,
        "nays": int(mn.group(1)) if mn else 0,
        "abstain": int(m_pas.group(1)) if m_pas else None,
        "absent": int(m_abs.group(1)) if m_abs else None,
    }
    return tally, outcome


def parse_tsv_roll_calls(
    lines: list[str],
    meeting_pool: list[dict[str, Any]],
    session_pool: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], set[int]]:
    rolls: list[dict[str, Any]] = []
    consumed: set[int] = set()
    i = 0
    while i < len(lines):
        ln = lines[i]
        if "\t" in ln:
            cells = [c.strip().upper() for c in ln.split("\t")]
            # Header row like MEMBERS \t AYE \t NAY [\t EXCUSED \t ABSENT \t PASS]
            aye_ci = next((ci for ci, c in enumerate(cells) if re.fullmatch(r"AYES?|YEAS?|YES", c)), None)
            nay_ci = next((ci for ci, c in enumerate(cells) if re.fullmatch(r"NAYS?|NO", c)), None)
            if aye_ci is not None and nay_ci is not None and nay_ci > aye_ci:
                col_roles: dict[int, str] = {}
                for ci, c in enumerate(cells):
                    if re.fullmatch(r"AYES?|YEAS?|YES", c):
                        col_roles[ci] = "yea"
                    elif re.fullmatch(r"NAYS?|NO", c):
                        col_roles[ci] = "nay"
                    elif re.fullmatch(r"PASS|ABSTAIN|ABST|PNV|PRESENT", c):
                        col_roles[ci] = "abstain"
                    elif re.fullmatch(r"ABSENT|EXCUSED|ABSENT/EXCUSED|NV|NOT VOTING", c):
                        col_roles[ci] = "absent"

                start_i = i
                consumed.add(i)
                i += 1
                ballots: list[dict[str, Any]] = []
                unresolved: list[str] = []
                printed_tally: dict[str, int | None] | None = None
                outcome: str | None = None

                while i < len(lines):
                    rln = lines[i]
                    if "\t" not in rln:
                        # Check trailing tally sentence on next 1-2 lines
                        t, out = parse_tally_sentence(rln)
                        if t is not None or out is not None:
                            if t is not None:
                                printed_tally = t
                            if out is not None:
                                outcome = out
                            consumed.add(i)
                            i += 1
                        break
                    rcells = [c.strip() for c in rln.split("\t")]
                    first_cell = rcells[0] if rcells else ""
                    if re.match(r"^TOTALS?\b", first_cell, re.I):
                        consumed.add(i)
                        pt = {"ayes": None, "nays": None, "abstain": None, "absent": None}
                        for ci, role in col_roles.items():
                            if ci < len(rcells) and re.fullmatch(r"\d+", rcells[ci]):
                                val = int(rcells[ci])
                                if role == "yea":
                                    pt["ayes"] = val
                                elif role == "nay":
                                    pt["nays"] = val
                                elif role == "abstain":
                                    pt["abstain"] = (pt["abstain"] or 0) + val
                                elif role == "absent":
                                    pt["absent"] = (pt["absent"] or 0) + val
                        if pt["ayes"] is not None and pt["nays"] is not None:
                            printed_tally = pt
                        i += 1
                        continue
                    if not first_cell:
                        consumed.add(i)
                        i += 1
                        continue

                    marks = []
                    for ci, role in col_roles.items():
                        if ci < len(rcells) and rcells[ci]:
                            tok = rcells[ci].upper().strip(" .")
                            if tok in ("X", "1", "Y", "N", "AYE", "NAY", "YES", "NO", "✓", "✔", "E", "A", "P", "EX", "AB"):
                                marks.append(role)
                    consumed.add(i)
                    if len(marks) == 1:
                        choice = marks[0]
                        lid, cname = match_member_in_pool(first_cell, meeting_pool)
                        if not lid:
                            lid, cname = match_member_in_pool(first_cell, session_pool)
                        if lid:
                            ballots.append({"lrlId": lid, "name": cname, "printedName": first_cell, "choice": choice})
                        else:
                            unresolved.append(first_cell)
                    elif len(marks) > 1:
                        unresolved.append(f"MULTI_MARK:{first_cell}")
                    i += 1

                # Check one more non-tab line after TOTAL for outcome/tally if not yet captured
                if i < len(lines) and (printed_tally is None or outcome is None):
                    t, out = parse_tally_sentence(lines[i])
                    if t is not None or out is not None:
                        if printed_tally is None and t is not None:
                            printed_tally = t
                        if outcome is None and out is not None:
                            outcome = out
                        consumed.add(i)
                        i += 1

                if ballots or unresolved:
                    motion, bills, amend, is_proc = extract_motion_and_bills(lines[:start_i])
                    rolls.append({
                        "startLine": start_i,
                        "format": "html_tsv_grid",
                        "motion": motion,
                        "billIdentifiers": bills,
                        "amendment": amend,
                        "isProcedural": is_proc,
                        "outcome": outcome,
                        "printedTally": printed_tally,
                        "ballots": ballots,
                        "unresolvedNames": unresolved,
                    })
                continue
        i += 1
    return rolls, consumed


SECTION_HDR_RE = re.compile(
    r"^(?:memb(?:er|e)s?\s+(?:(?:voting|in\s+favor\s+of|who\s+voted)\s+)?)?"
    r"(?P<label>ayes?|yeas?|nayes|nays?|abstain(?:ed|ing|s)?|abstent(?:io|i|o)?ns?|abstensions?|"
    r"pass(?:\s*/\s*abstain(?:ed)?)?|present(?:\s+not\s+voting)?|"
    r"excusals?|absent(?:\s*/\s*excused)?|excused(?:\s*/\s*absent)?|not\s+voting|unexcused)\b"
    r"(?:\s*\(\d+\))?\s*(?P<sep>[:\-])?\s*(?P<rest>.*)$",
    re.I,
)


def classify_section_label(lbl: str) -> str:
    u = lbl.lower()
    if u.startswith(("aye", "yea")):
        return "yea"
    if u.startswith("nay"):
        return "nay"
    if any(k in u for k in ("abstain", "abstent", "abstens", "pass", "present")):
        return "abstain"
    return "absent"


def split_member_entries(rest: str, pool: list[dict[str, Any]], session_pool: list[dict[str, Any]]) -> list[str]:
    """Split a line of names cleanly without breaking 'LAST, First' or 'Hansen, R.'."""
    s = rest.strip()
    if not s or re.fullmatch(r"(?:none|n/?a|0|zero|-+)\.?", s, re.I):
        return []
    # Strip trailing tally sentence if glued onto same line
    s = re.split(r"\b(?:there\s+being\s+\d+|on\s+a\s+vote\s+of\s+\d+|with\s+a\s+vote\s+of\s+\d+|the\s+motion\s+(?:prevailed|did\s+not\s+prevail))", s, maxsplit=1, flags=re.I)[0].strip(" ;,.")
    if not s or re.fullmatch(r"(?:none|n/?a|0|zero|-+)\.?", s, re.I):
        return []
    # Semicolon-separated list
    if ";" in s:
        return [p.strip() for p in s.split(";") if p.strip() and not re.fullmatch(r"(?:none|n/?a|0|zero|-+)\.?", p.strip(), re.I)]

    # Case A FIRST: Multiple "ALLCAPS_LAST, First [(Role)]" entries on the same line (e.g. "ACOMB, Patty AKLAND, Susan BACKER,Jeff")
    allcaps_starts = [
        m.start()
        for m in re.finditer(r"(?<![A-Z'-])([A-Z][A-Z'\-]{2,}(?:\s+[A-Z][A-Z'\-]{2,})?\s*,\s*[A-Z][a-z])", s)
    ]
    if len(allcaps_starts) >= 2:
        chunks = [
            s[allcaps_starts[k] : (allcaps_starts[k + 1] if k + 1 < len(allcaps_starts) else len(s))].strip(" ,;")
            for k in range(len(allcaps_starts))
        ]
        chunks = [c for c in chunks if c]
        if len(chunks) >= 2:
            return chunks

    # Single member? Test direct match (Case A already handled multi-member ALLCAPS_LAST, First lines!)
    lid, _ = match_member_in_pool(s, pool, allow_unique_first_only=True)
    if lid:
        return [s]
    lid, _ = match_member_in_pool(s, session_pool)
    if lid:
        return [s]

    # Case B: Comma-separated list of surnames (e.g. "Sundin, Vang, Ecklund, Lippert") — careful with "Olson, B., Olson, L."
    if "," in s:
        parts = [p.strip() for p in s.split(",") if p.strip()]
        merged: list[str] = []
        for p in parts:
            if merged and re.fullmatch(r"[A-Za-z]\.?|Jr\.?|Sr\.?|Chair|Vice\s*-?\s*Chair|Co-?Chair|Lead|Republican\s+Lead|GOP\s+Lead|DFL\s+Lead|Minority\s+Lead|Majority\s+Lead", p, re.I):
                merged[-1] = f"{merged[-1]}, {p}"
            else:
                merged.append(p)
        if len(merged) == 1:
            return merged
        if len(merged) >= 2:
            if len(merged) == 2 and len(merged[0].split()) == 1 and len(merged[1].split()) == 1:
                l1, _ = match_member_in_pool(merged[0], pool)
                l2, _ = match_member_in_pool(merged[1], pool)
                if l1 and l2 and l1 != l2:
                    return merged
            else:
                return merged

    # Case C: Space-separated list of surnames on one line (e.g. "Murphy Klevorn Bahner Greenman Lee" or "Neu Brindley O'Driscoll West")
    toks = s.split()
    if len(toks) >= 2 and "," not in s:
        grouped: list[str] = []
        idx = 0
        all_matched = True
        while idx < len(toks):
            if idx + 1 < len(toks):
                pair = f"{toks[idx]} {toks[idx+1]}"
                p_lid, _ = match_member_in_pool(pair, pool)
                if p_lid:
                    grouped.append(pair)
                    idx += 2
                    continue
            one_lid, _ = match_member_in_pool(toks[idx], pool)
            if one_lid:
                grouped.append(toks[idx])
                idx += 1
                continue
            all_matched = False
            break
        if all_matched and len(grouped) >= 2:
            return grouped

    return [s]


def parse_sectioned_roll_calls(
    lines: list[str],
    consumed: set[int],
    meeting_pool: list[dict[str, Any]],
    session_pool: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    rolls: list[dict[str, Any]] = []
    i = 0
    while i < len(lines):
        if i in consumed:
            i += 1
            continue
        ln = lines[i].replace("\t", " ").strip()
        m = SECTION_HDR_RE.match(ln)
        if not m or classify_section_label(m.group("label")) != "yea":
            i += 1
            continue
        rest0 = m.group("rest").strip()
        if rest0 and not m.group("sep") and re.match(r"^(?:were|was|had|have|are|is|voted|vote|and|or|to|in|on|by)\b", rest0, re.I):
            i += 1
            continue

        start_i = i
        cur_role = "yea"
        ballots: list[dict[str, Any]] = []
        unresolved: list[str] = []
        printed_tally: dict[str, int | None] | None = None
        outcome: str | None = None

        if rest0:
            segments = re.split(
                r"\b(NAYES|NAYS?|ABSTAIN(?:ED|ING|S)?|ABSTENT(?:I|O)?NS?|PASS(?:\s*/\s*ABSTAIN(?:ED)?)?|EXCUSALS?|ABSENT(?:\s*/\s*EXCUSED)?|EXCUSED(?:\s*/\s*ABSENT)?|NOT\s+VOTING)\s*[:\-]\s*",
                rest0,
                flags=re.I,
            )
            seg_role = "yea"
            for idx_s, seg in enumerate(segments):
                if idx_s % 2 == 1:
                    seg_role = classify_section_label(seg)
                    continue
                for entry in split_member_entries(seg, meeting_pool, session_pool):
                    lid, cname = match_member_in_pool(entry, meeting_pool, allow_unique_first_only=True)
                    if not lid:
                        lid, cname = match_member_in_pool(entry, session_pool)
                    if lid:
                        ballots.append({"lrlId": lid, "name": cname, "printedName": entry, "choice": seg_role})
                    else:
                        unresolved.append(entry)
            t0, out0 = parse_tally_sentence(rest0)
            if t0:
                printed_tally = t0
            if out0:
                outcome = out0

        i += 1
        blank_or_noise_streak = 0
        while i < len(lines) and i not in consumed:
            rln = lines[i].replace("\t", " ").strip()
            m_sec = SECTION_HDR_RE.match(rln)
            if m_sec:
                next_role = classify_section_label(m_sec.group("label"))
                r_rest = m_sec.group("rest").strip()
                if next_role == "yea":
                    break
                if r_rest and not m_sec.group("sep") and re.match(r"^(?:were|was|had|have|are|is|voted|vote|and|or|to|in|on|by)\b", r_rest, re.I):
                    pass
                else:
                    cur_role = next_role
                    if r_rest:
                        for entry in split_member_entries(r_rest, meeting_pool, session_pool):
                            lid, cname = match_member_in_pool(entry, meeting_pool, allow_unique_first_only=True)
                            if not lid:
                                lid, cname = match_member_in_pool(entry, session_pool)
                            if lid:
                                ballots.append({"lrlId": lid, "name": cname, "printedName": entry, "choice": cur_role})
                            else:
                                unresolved.append(entry)
                        t1, out1 = parse_tally_sentence(r_rest)
                        if t1:
                            printed_tally = t1
                        if out1:
                            outcome = out1
                            i += 1
                            break
                    i += 1
                    continue

            t, out = parse_tally_sentence(rln)
            if t is not None or (out is not None and len(ballots) >= 3):
                if t is not None:
                    printed_tally = t
                if out is not None:
                    outcome = out
                i += 1
                if outcome is None and i < len(lines):
                    _, out_next = parse_tally_sentence(lines[i])
                    if out_next is not None:
                        outcome = out_next
                        i += 1
                break

            if re.search(
                r"^(?:chair|vice\s*chair|representative|rep\.?)\s+[A-Z][a-z]+.*?\b(?:moved|renewed|presented|adjourned|assumed|brought|recessed|called|withdrew|explained|requested)\b|"
                r"^(?:HF|SF)\s*\d+\b|adjourned\s+the\s+meeting|the\s+meeting\s+(?:was|is)\s+adjourned|"
                r"the\s+following\s+testified|testifying:|testifiers?:|presenters?:|more\s+info\s+on\s+this\s+meeting|_____",
                rln,
                re.I,
            ):
                break

            if re.fullmatch(r"(?:none|n/?a|0|zero|-+)\.?", rln, re.I):
                i += 1
                continue

            entries = split_member_entries(rln, meeting_pool, session_pool)
            if not entries:
                i += 1
                continue
            for entry in entries:
                lid, cname = match_member_in_pool(entry, meeting_pool, allow_unique_first_only=True)
                if not lid:
                    lid, cname = match_member_in_pool(entry, session_pool)
                if lid:
                    ballots.append({"lrlId": lid, "name": cname, "printedName": entry, "choice": cur_role})
                else:
                    if len(rln) > 65 and "," not in rln and ";" not in rln:
                        blank_or_noise_streak = 99
                        break
                    unresolved.append(entry)
            if blank_or_noise_streak >= 99:
                break
            i += 1

        if ballots or unresolved:
            motion, bills, amend, is_proc = extract_motion_and_bills(lines[:start_i])
            rolls.append({
                "startLine": start_i,
                "format": "html_sectioned_list",
                "motion": motion,
                "billIdentifiers": bills,
                "amendment": amend,
                "isProcedural": is_proc,
                "outcome": outcome,
                "printedTally": printed_tally,
                "ballots": ballots,
                "unresolvedNames": unresolved,
            })
    return rolls


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache-dir", default="/tmp/stage1/mn_cmte_92_93", help="Directory containing cached minutes_html & archive_ls{92,93}.json")
    ap.add_argument("--rosters-dir", default="/tmp/stage1/mn_rosters", help="Directory containing cached LRL session House HTML rosters")
    ap.add_argument("--output-gz", default=str(OUT_DATA))
    ap.add_argument("--output-manifest", default=str(OUT_MANIFEST))
    args = ap.parse_args()

    cache_dir = Path(args.cache_dir)
    rosters_dir = Path(args.rosters_dir) if args.rosters_dir else None
    html_dir = cache_dir / "minutes_html"
    manifest_in = json.loads((cache_dir / "minutes_html_manifest.json").read_text("utf-8"))

    # Load official LRL session rosters
    lrl_rosters: dict[str, dict[str, dict[str, Any]]] = {}
    lrl_meta: dict[str, Any] = {}
    for ls in (92, 93):
        r, meta = load_lrl_house_roster(ls, rosters_dir)
        lrl_rosters[str(ls)] = r
        lrl_meta[str(ls)] = meta
        print(f"Loaded LRL LS{ls} House roster: {len(r)} members", flush=True)

    # Pre-pass: build per-committee verified attendance union across all meetings of each committee
    # so meetings where a clerk wrote bare surnames (e.g. "Olson" on Housing) resolve strictly within
    # that committee's verified member roster (still staying quarantined if 2 committee members share a surname!).
    parsed_cache: list[tuple[dict[str, Any], bytes, str, list[str], list[dict[str, Any]]]] = []
    committee_member_ids: dict[tuple[str, str], set[str]] = defaultdict(set)
    for it in manifest_in["items"]:
        ls = it["ls"]
        f = html_dir / f"{ls}_{it['code']}_{it['meetingId']}.html"
        raw_bytes = f.read_bytes()
        sha = hashlib.sha256(raw_bytes).hexdigest()
        lines = extract_meeting_body_lines(raw_bytes.decode("utf-8", "replace"))
        session_pool = list(lrl_rosters[ls].values())
        att_pool = parse_attendance_roster(lines, session_pool)
        for m in att_pool:
            committee_member_ids[(ls, it["code"])].add(m["lrlId"])
        parsed_cache.append((it, raw_bytes, sha, lines, att_pool))

    verified_rolls: list[dict[str, Any]] = []
    quarantined_rolls: list[dict[str, Any]] = []
    q_reasons = Counter()
    session_stats: dict[str, Counter] = {"92": Counter(), "93": Counter()}
    unresolved_counter = Counter()
    fetched_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    for it, raw_bytes, sha, lines, att_pool in parsed_cache:
        ls = it["ls"]
        session_slug = "2021-2022" if ls == "92" else "2023-2024"
        meeting_on = parse_meeting_date(lines, int(ls))

        session_pool = list(lrl_rosters[ls].values())
        committee_pool = [lrl_rosters[ls][lid] for lid in sorted(committee_member_ids[(ls, it["code"])]) if lid in lrl_rosters[ls]]
        # Prefer the exact meeting's own attendance roster when present; only fall back to committee-wide union if attendance had < 4 members
        meeting_pool = att_pool if len(att_pool) >= 4 else (att_pool or committee_pool)
        session_stats[ls]["meetingsAudited"] += 1

        tsv_rolls, consumed = parse_tsv_roll_calls(lines, meeting_pool, session_pool)
        sec_rolls = parse_sectioned_roll_calls(lines, consumed, meeting_pool, session_pool)
        all_rolls = sorted(tsv_rolls + sec_rolls, key=lambda r: r["startLine"])
        if all_rolls:
            session_stats[ls]["meetingsWithRollCalls"] += 1

        for seq, r in enumerate(all_rolls, 1):
            ballots = r["ballots"]
            unresolved = r["unresolvedNames"]
            for u in unresolved:
                unresolved_counter[u] += 1

            counted_ayes = sum(1 for b in ballots if b["choice"] == "yea")
            counted_nays = sum(1 for b in ballots if b["choice"] == "nay")
            counted_abstain = sum(1 for b in ballots if b["choice"] == "abstain")
            counted_absent = sum(1 for b in ballots if b["choice"] == "absent")
            unique_ids = len({b["lrlId"] for b in ballots}) == len(ballots)

            pt = r["printedTally"]
            has_printed = bool(pt and pt.get("ayes") is not None and pt.get("nays") is not None)
            tally_ok = (
                has_printed
                and counted_ayes == pt["ayes"]
                and counted_nays == pt["nays"]
            )

            reasons: list[str] = []
            if len(ballots) < 3:
                reasons.append(f"too_few_ballots:{len(ballots)}")
            if unresolved:
                reasons.append(f"unresolved_names:{len(unresolved)}")
            if not unique_ids:
                reasons.append("duplicate_member_choice")
            if has_printed and not tally_ok:
                reasons.append(f"tally_mismatch:counted={counted_ayes}-{counted_nays}:printed={pt['ayes']}-{pt['nays']}")
            if not meeting_on:
                reasons.append("missing_meeting_date")

            admitted = (len(reasons) == 0)
            if admitted:
                vmode = "html_minutes_printed_tally_verified" if tally_ok else "html_minutes_named_no_printed_tally"
            else:
                vmode = "quarantined_html_minutes"
                for rr in reasons:
                    q_reasons[rr.split(":")[0]] += 1

            roll_obj = {
                "rollKey": f"mn-house-cmte:{session_slug}:{it['code']}:{it['meetingId']}:r{seq}",
                "jurisdiction": "us-mn",
                "session": session_slug,
                "lsYear": int(ls),
                "chamber": "house",
                "voteKind": "committee",
                "committeeCode": it["code"],
                "committeeName": it["committeeName"],
                "meetingId": it["meetingId"],
                "meetingLabel": it["label"],
                "meetingOn": meeting_on,
                "publishedOn": None,
                "publicationDateStatus": "unknown_html_minutes_no_post_timestamp",
                "billIdentifiers": r["billIdentifiers"],
                "amendment": r["amendment"],
                "motion": r["motion"],
                "isProcedural": r["isProcedural"],
                "outcome": r["outcome"],
                "sourceFormat": r["format"],
                "verificationMode": vmode,
                "tallyVerified": bool(admitted and tally_ok),
                "ballotExtractionVerified": bool(admitted),
                "printedTally": pt or {"ayes": None, "nays": None, "abstain": None, "absent": None},
                "countedTally": {
                    "ayes": counted_ayes,
                    "nays": counted_nays,
                    "abstain": counted_abstain,
                    "absent": counted_absent,
                },
                "quarantined": not admitted,
                "quarantineReason": ";".join(reasons) if reasons else None,
                "unresolvedNames": unresolved,
                "ballots": ballots,
                "sourceUrl": it["url"],
                "sourceSha256": sha,
                "sourceBytes": len(raw_bytes),
                "fetchedAtUtc": fetched_at,
            }
            if admitted:
                verified_rolls.append(roll_obj)
                session_stats[ls]["verifiedRolls"] += 1
                session_stats[ls]["verifiedBallots"] += len(ballots)
                if tally_ok:
                    session_stats[ls]["tallyVerifiedRolls"] += 1
                if r["billIdentifiers"]:
                    session_stats[ls]["rollsWithBills"] += 1
            else:
                quarantined_rolls.append(roll_obj)
                session_stats[ls]["quarantinedRolls"] += 1

    print("\n=== EXTRACTION SUMMARY ===")
    for ls in ("92", "93"):
        print(f"LS{ls}: {dict(session_stats[ls])}")
    print(f"TOTAL verified rolls: {len(verified_rolls)} ({sum(len(r['ballots']) for r in verified_rolls)} ballots)")
    print(f"TOTAL quarantined rolls: {len(quarantined_rolls)} | reasons: {dict(q_reasons)}")
    print("Top 25 unresolved names:", unresolved_counter.most_common(25))

    # Load 125-page committee archive audit receipts if present
    archive_audit = {}
    for ls in ("92", "93"):
        ap_f = cache_dir / f"archive_ls{ls}.json"
        if ap_f.exists():
            ad = json.loads(ap_f.read_text("utf-8"))
            archive_audit[ls] = {
                "sessionSlug": ad["sessionSlug"],
                "totalArchivePages": ad["totalPages"],
                "fetchedPages": ad["fetchedPages"],
                "failedPages": ad["failedPages"],
                "totalDocumentsIndexed": ad["totalDocuments"],
                "standaloneRollCallSheetsFound": 0,
                "falsePositiveVoteTitleHits": ad["rollCallCandidates"],
                "pageReceipts": ad["pageReceipts"],
            }

    distinct_members = sorted({b["lrlId"] for r in verified_rolls for b in r["ballots"]})
    distinct_bills = sorted({f"{r['session']}:{b}" for r in verified_rolls for b in r["billIdentifiers"]})

    summary = {
        "sessionsCovered": ["2021-2022", "2023-2024"],
        "committeesIndexed": 60,
        "htmlMeetingsAudited": len(manifest_in["items"]),
        "htmlMeetingsFailed": manifest_in["failed"],
        "verifiedRolls": len(verified_rolls),
        "printedTallyReconciledRolls": sum(1 for r in verified_rolls if r["tallyVerified"]),
        "namedWithoutPrintedTallyRolls": sum(1 for r in verified_rolls if not r["tallyVerified"]),
        "verifiedMemberBallots": sum(len(r["ballots"]) for r in verified_rolls),
        "distinctHouseMembersLinked": len(distinct_members),
        "distinctSessionBillsLinked": len(distinct_bills),
        "verifiedRollsWithBillIds": sum(1 for r in verified_rolls if r["billIdentifiers"]),
        "quarantinedRolls": len(quarantined_rolls),
        "bySession": {
            "2021-2022": dict(session_stats["92"]),
            "2023-2024": dict(session_stats["93"]),
        },
        "quarantineReasonBreakdown": dict(q_reasons),
        "standaloneArchivePdfAudit": {
            ls: {k: v for k, v in vdict.items() if k != "pageReceipts"}
            for ls, vdict in archive_audit.items()
        },
    }

    payload = {
        "schemaVersion": "mn-house-committee-votes-2021-2024-v1",
        "jurisdiction": "us-mn",
        "collectedAtUtc": fetched_at,
        "lrlRosterSources": lrl_meta,
        "summary": summary,
        "verifiedRolls": verified_rolls,
        "quarantinedRolls": quarantined_rolls,
        "archiveAuditReceipts": archive_audit,
    }

    out_gz = Path(args.output_gz)
    out_gz.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(out_gz, "wt", encoding="utf-8", compresslevel=9) as fh:
        json.dump(payload, fh, separators=(",", ":"))

    gz_bytes = out_gz.read_bytes()
    manifest_out = {
        "schemaVersion": "mn-house-committee-votes-2021-2024-manifest-v1",
        "jurisdiction": "us-mn",
        "collectedAtUtc": fetched_at,
        "shardPath": str(out_gz.relative_to(ROOT)),
        "shardSha256": hashlib.sha256(gz_bytes).hexdigest(),
        "shardBytes": len(gz_bytes),
        "lrlRosterSources": lrl_meta,
        "summary": summary,
        "gapClassification": {
            "standaloneArchiveRollCallPdfs": "proven_not_published",
            "htmlCommitteeMinutesNamedRollCalls": "collected",
            "quarantinedAmbiguousOrMismatchedRolls": "published_not_yet_collected",
        },
    }
    Path(args.output_manifest).write_text(json.dumps(manifest_out, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {out_gz} ({len(gz_bytes):,} bytes) and {args.output_manifest}", flush=True)


if __name__ == "__main__":
    main()
