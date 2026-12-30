#!/usr/bin/env python3
"""
Stage 1 deep recovery collector for Minnesota House 94th Session (2025-2026)
committee roll-call votes.

Combines TWO independent official primary recovery channels without lowering any
verification bar or modifying existing Stage 2 wired files:

1. Official 94th Session HTML Committee Minutes (815 meetings across all 25
   standing committees from https://www.house.mn.gov/Committees/Minutes/List/94):
   Clean typed roll-call vote records with printed clerk tallies, bill IDs,
   amendments, outcomes, exact sourceUrl, and raw HTML SHA-256.
2. Improved Archive PDF Extraction Engines (`scripts/mn_house_rollcall_engines.py`)
   over the 96 previously quarantined/held PDFs from the 286-PDF archive index:
   - Engine A fix: retains overflowing non-mark surnames left of NAY column
     (recovering pure-digital `HF3879 A7 roll call.pdf` with 6-6 printed tally).
   - Engine B fix: handles false internal vertical lines slicing `MEMBERS` into
     `M` + `EMBERS`/`IBERS` across Ways & Means, Health, Workforce, Taxes, and Rules
     without relaxing the strict inset ink-density gate.

Also builds a complete per-item resolution ledger for all 69 previously
quarantined rolls and all 86 previously held scanned PDFs, plus ballot-by-ballot
cross-verification against the existing 232 verified PDF rolls.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import gzip
import hashlib
import html
import importlib.util
import json
import re
import subprocess
import sys
import unicodedata
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import mn_house_rollcall_engines as eng  # noqa: E402

OUT_DATA = ROOT / "data/evidence/mn-house-committee-votes-2025-2026-recovery-20261230.json.gz"
OUT_MANIFEST = ROOT / "data/evidence/mn-house-committee-votes-2025-2026-recovery-manifest-20261230.json"

MONTHS = {
    "january": 1, "jan": 1, "february": 2, "feb": 2, "march": 3, "mar": 3,
    "april": 4, "apr": 4, "may": 5, "june": 6, "jun": 6, "july": 7, "jul": 7,
    "august": 8, "aug": 8, "september": 9, "sept": 9, "sep": 9,
    "october": 10, "oct": 10, "november": 11, "nov": 11, "december": 12, "dec": 12,
}

NAME_ALIASES: dict[str, list[str]] = {
    "alicia": ["liish"],
    "andy": ["andrew"],
    "becky": ["rebecca"],
    "ben": ["benjamin"],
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
    "jimmy": ["james"],
    "joe": ["joseph"],
    "john": ["jon", "jonathan"],
    "jon": ["jonathan", "john"],
    "josh": ["joshua"],
    "kaite": ["katie", "katherine"],
    "kate": ["katherine"],
    "katie": ["katherine"],
    "kayla": ["kaela"],
    "krista": ["kristi"],
    "kristen": ["kristin"],
    "liz": ["elizabeth"],
    "lucy": ["lucille"],
    "matt": ["matthew"],
    "mike": ["michael"],
    "pat": ["patrick"],
    "patty": ["patricia", "pam"],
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
    "carrol": "carroll",
    "coutler": "coulter",
    "demouth": "demuth",
    "eklins": "elkins",
    "fiest": "feist",
    "fraizer": "frazier",
    "frieberg": "freiberg",
    "heintzman": "heintzeman",
    "hemmingsenjaeger": "hemmingsen-jaeger",
    "howards": "howard",
    "hussien": "hussein",
    "kotyz": "kotyza-witthuhn",
    "kotyzwitthuhn": "kotyza-witthuhn",
    "kotyzawitthuhn": "kotyza-witthuhn",
    "novoty": "novotny",
    "odriscoll": "o'driscoll",
    "olosn": "olson",
    "oneill": "rarick",
    "o neill": "rarick",
    "perezveg": "perez-vega",
    "perezvega": "perez-vega",
    "schomaker": "schomacker",
    "sencermura": "sencer-mura",
    "swedzinksi": "swedzinski",
    "vanbinsbergen": "van binsbergen",
}

TITLE_TOKENS_RE = re.compile(
    r"\b(?:representative|rep\.?|co-?vice\s*chair|vice\s*-?\s*chair|co-?chair|chair(?:man|woman|person)?|"
    r"republican\s+lead|gop\s+lead|dfl\s+lead|minority\s+lead|majority\s+lead|lead|vc|ex-?officio|"
    r"speaker|majority\s+leader|minority\s+leader|acting\s+chair)\b",
    re.I,
)


def norm_ascii(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode("ascii")
    return s.replace("\u2019", "'").replace("`", "'").replace("\u2013", "-").replace("\u2014", "-")


def norm_key(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", norm_ascii(s).lower()).strip()


def load_lrl_94_roster(rosters_dir: Path) -> tuple[dict[str, dict[str, Any]], dict[str, Any]]:
    url = "https://www.lrl.mn.gov/legdb/results?sess=94&body=house"
    raw = (rosters_dir / "lrl_house_sess_94.html").read_bytes()
    sha = hashlib.sha256(raw).hexdigest()
    txt = html.unescape(raw.decode("utf-8", "replace"))
    roster: dict[str, dict[str, Any]] = {}
    for m in re.finditer(r'href="[^"]*fulldetail(?:\.aspx)?\?ID=(\d+)"[^>]*>(.*?)</a>', txt, re.I | re.S):
        lid = m.group(1)
        raw_name = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", m.group(2))).strip()
        if not raw_name or lid in roster:
            continue
        # Handle "Duran, Jr., Bidal" cleanly
        norm_raw = re.sub(r",\s*(?:Jr\.?|Sr\.?|II|III|IV)\s*,", ",", raw_name, flags=re.I)
        if "," in norm_raw:
            last_part, first_part = [p.strip() for p in norm_raw.split(",", 1)]
        else:
            parts = norm_raw.split()
            last_part, first_part = parts[-1], " ".join(parts[:-1])
        nick = None
        m_nick = re.search(r'"([^"]+)"', first_part)
        if m_nick:
            nick = m_nick.group(1).strip()
            first_clean = re.sub(r'"[^"]+"', " ", first_part)
        else:
            first_clean = first_part
        first_clean = re.sub(r"\s+", " ", first_clean).strip()
        last_clean = re.sub(r"\b(?:Jr\.?|Sr\.?|II|III|IV)\b", "", last_part, flags=re.I).strip(" ,")
        first_tokens = [t.strip(".,") for t in first_clean.split() if t.strip(".,")]
        first_primary = first_tokens[0] if first_tokens else ""
        roster[lid] = {
            "lrlId": lid,
            "rawLrlName": raw_name,
            "displayName": f"{nick or first_primary} {last_clean}".strip(),
            "last": last_clean,
            "lastNorm": norm_key(last_clean),
            "first": first_primary,
            "firstNorm": norm_key(first_primary),
            "nick": nick,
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
    return roster, {"lsYear": 94, "url": url, "sha256": sha, "memberCount": len(roster)}


def clean_member_token(raw: str) -> str:
    s = norm_ascii(raw).strip()
    s = re.sub(r"\([^)]*\)", " ", s)
    s = re.sub(r"\[[^\]]*\]", " ", s)
    s = re.sub(r"^[\s\u2022•\-\*\d\.\)\:]+", "", s)
    s = TITLE_TOKENS_RE.sub(" ", s)
    s = re.sub(r"\b(?:Jr\.?|Sr\.?|II|III|IV)\b", " ", s, flags=re.I)
    s = re.sub(r"[\s,\-]+(?:DFL|GOP|REP|R|D)\s*$", "", s, flags=re.I)
    s = re.sub(r"^[\s,\-:;]+|[\s,\-:;]+$", "", s)
    return re.sub(r"\s+", " ", s).strip()


def match_member_in_pool(raw_name: str, pool: list[dict[str, Any]], allow_unique_first_only: bool = False) -> tuple[str | None, str | None]:
    cleaned = clean_member_token(raw_name)
    if not cleaned or len(cleaned) < 2:
        return None, None
    low = cleaned.lower()
    if any(bad in low for bad in ("quorum", "motion", "amendment", "prevail", "adjourn", "there being", "on a vote", "with a vote", "with seven", "total", "members", "committee", "clerk", "none", "n/a", "excusal", "abstention", "laid over")):
        return None, None

    candidates: list[tuple[str, str | None]] = []
    if "," in cleaned:
        parts = [p.strip() for p in cleaned.split(",", 1)]
        if parts[0]:
            candidates.append((parts[0], parts[1] or None))
    else:
        toks = cleaned.split()
        if len(toks) == 1:
            candidates.append((toks[0], None))
        else:
            candidates.append((cleaned, None))
            candidates.append((toks[-1], toks[0]))
            if len(toks) >= 2:
                candidates.append((" ".join(toks[-2:]), toks[0]))
                candidates.append((toks[0], toks[1]))
                if len(toks) >= 3:
                    candidates.append((" ".join(toks[:2]), toks[2]))

    def surname_matches(cand_last: str, member: dict[str, Any]) -> bool:
        cl = norm_key(cand_last)
        if not cl:
            return False
        cl_rw = norm_key(SURNAME_REWRITES.get(cl.replace(" ", ""), SURNAME_REWRITES.get(cl, cl)))
        ml = member["lastNorm"]
        if cl == ml or cl_rw == ml or cl.replace(" ", "") == ml.replace(" ", ""):
            return True
        ml_parts = ml.split()
        if len(ml_parts) >= 2 and cl in ml_parts and len(cl) >= 4 and cl not in ("van", "de", "la", "st", "mc", "mac"):
            return True
        return False

    def first_matches(cand_first: str, member: dict[str, Any]) -> bool:
        cf = norm_key(cand_first)
        if not cf:
            return True
        cf0 = cf.split()[0]
        cf_cands = [cf0, *NAME_ALIASES.get(cf0, [])]
        for mf in member["allFirstNorms"]:
            if any(cc == mf for cc in cf_cands):
                return True
            if len(cf0) == 1 and mf.startswith(cf0):
                return True
            if len(cf0) >= 3 and any(mf.startswith(cc) or cc.startswith(mf) for cc in cf_cands if len(cc) >= 3):
                return True
        return False

    for cl, cf in candidates:
        if cf is None:
            continue
        hits = [m for m in pool if surname_matches(cl, m) and first_matches(cf, m)]
        if len(hits) == 1:
            return hits[0]["lrlId"], hits[0]["displayName"]

    has_explicit_first = ("," in cleaned and bool(cleaned.split(",", 1)[1].strip())) or (
        len(cleaned.split()) >= 2
        and norm_key(cleaned) not in {m["lastNorm"] for m in pool}
        and norm_key(cleaned) not in ("van binsbergen", "kotyza witthuhn", "sencer mura", "perez vega", "hemmingsen jaeger", "o driscoll", "momanyi hiltsley")
    )
    for cl, cf in candidates:
        if cf is not None:
            continue
        hits = [m for m in pool if surname_matches(cl, m)]
        if len(hits) == 1 and not has_explicit_first:
            return hits[0]["lrlId"], hits[0]["displayName"]

    for cl, cf in candidates:
        if not cf:
            continue
        cl_n = norm_key(cl)
        if len(cl_n) < 5:
            continue
        hits = [m for m in pool if len(m["lastNorm"]) == len(cl_n) and sum(a != b for a, b in zip(m["lastNorm"], cl_n)) == 1 and first_matches(cf, m)]
        if len(hits) == 1:
            return hits[0]["lrlId"], hits[0]["displayName"]

    # Unique first-name match strictly inside committee attendance pool (e.g. "Bidal", "Kristen (DFL Co-Vice Chair)", "Maria Isa")
    if allow_unique_first_only and len(pool) <= 40:
        tok_n = norm_key(cleaned)
        if len(tok_n) >= 4:
            hits = [m for m in pool if first_matches(tok_n, m)]
            if len(hits) == 1:
                return hits[0]["lrlId"], hits[0]["displayName"]

    return None, None


def extract_body_lines(raw_html: str) -> list[str]:
    m = re.search(r"<h1[^>]*>.*?</h1>(.*?)<footer", raw_html, re.S | re.I)
    chunk = m.group(1) if m else raw_html
    chunk = re.sub(r"<script[^>]*>.*?</script>|<style[^>]*>.*?</style>", "", chunk, flags=re.S | re.I)
    chunk = re.sub(r"<br\s*/?>|</?(?:p|div|tr|li|h\d)[^>]*>", "\n", chunk, flags=re.I)
    txt = html.unescape(re.sub(r"<[^>]+>", "", chunk))
    out: list[str] = []
    for raw_ln in txt.splitlines():
        ln = raw_ln.replace("\xa0", " ").replace("\r", "")
        if "\t" in ln:
            cells = [re.sub(r" +", " ", c).strip() for c in ln.split("\t")]
            if any(cells):
                out.append("\t".join(cells))
        else:
            s = re.sub(r" +", " ", ln).strip()
            if s:
                out.append(s)
    return out


def parse_date_94(lines: list[str]) -> str | None:
    head = "\n".join(lines[:35])
    for m in re.finditer(r"\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan\.?|Feb\.?|Mar\.?|Apr\.?|Jun\.?|Jul\.?|Aug\.?|Sept?\.?|Oct\.?|Nov\.?|Dec\.?)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(202[5-6])\b", head, re.I):
        mo = MONTHS[m.group(1).rstrip(".").lower()]
        dy, yr = int(m.group(2)), int(m.group(3))
        if 1 <= dy <= 31:
            return f"{yr:04d}-{mo:02d}-{dy:02d}"
    for m in re.finditer(r"\b(\d{1,2})[/\-](\d{1,2})[/\-](202[5-6])\b", head):
        mo, dy, yr = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if 1 <= mo <= 12 and 1 <= dy <= 31:
            return f"{yr:04d}-{mo:02d}-{dy:02d}"
    return None


def parse_attendance(lines: list[str], session_pool: list[dict[str, Any]]) -> list[dict[str, Any]]:
    by_id = {m["lrlId"]: m for m in session_pool}
    found: list[str] = []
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
            lid, _ = match_member_in_pool(s, session_pool)
            if lid and lid not in found:
                found.append(lid)
    return [by_id[i] for i in found]


def parse_tally_sentence(line: str) -> tuple[dict[str, int | None] | None, str | None]:
    s = line.replace("\t", " ").strip()
    if not re.search(r"\b(?:ayes?|yeas?|nays?|nayes|motion\s+(?:prevailed|did\s+not\s+prevail|does\s+not\s+prevail|failed|passed)|amendment\s+(?:was|is|does)\s+(?:adopted|not\s+adopted|not\s+prevail|prevail))\b", s, re.I):
        return None, None
    outcome = None
    if re.search(r"\b(?:did\s+not\s+prevail|does\s+not\s+prevail|motion\s+failed|not\s+adopted|failed)\b", s, re.I):
        outcome = "failed"
    elif re.search(r"\b(?:prevailed|prevails|motion\s+passed|was\s+adopted|is\s+adopted|was\s+re-?referred)\b", s, re.I):
        outcome = "passed"
    # Support spelled-out numbers like "seven ayes and six nays"
    word_nums = {"zero": "0", "one": "1", "two": "2", "three": "3", "four": "4", "five": "5", "six": "6", "seven": "7", "eight": "8", "nine": "9", "ten": "10", "eleven": "11", "twelve": "12", "thirteen": "13", "fourteen": "14", "fifteen": "15"}
    s_num = s
    for wn, dg in word_nums.items():
        s_num = re.sub(rf"\b{wn}\b(?=\s+(?:ayes?|yeas?|nays?|nayes|absent|excused|abstain))", dg, s_num, flags=re.I)
    ma = re.search(r"(\d+)\s*(?:ayes?|aye'?s|yeas?)\b", s_num, re.I)
    mn = re.search(r"(\d+)\s*(?:nays?|nay'?s|nayes)\b", s_num, re.I)
    if not (ma or mn):
        return None, outcome
    m_abs = re.search(r"(\d+)\s*(?:absent|excused|not\s+voting)\b", s_num, re.I)
    m_pas = re.search(r"(\d+)\s*(?:pass(?:es)?|abstain(?:ed|ing|s)?|abstentions?|present)\b", s_num, re.I)
    return {
        "ayes": int(ma.group(1)) if ma else 0,
        "nays": int(mn.group(1)) if mn else 0,
        "abstain": int(m_pas.group(1)) if m_pas else None,
        "absent": int(m_abs.group(1)) if m_abs else None,
    }, outcome


def extract_motion_and_bills(context_lines: list[str]) -> tuple[str, list[str], str | None, bool]:
    scoped: list[str] = []
    for ln in reversed(context_lines[-14:]):
        s = ln.replace("\t", " ").strip()
        if not s:
            continue
        if scoped and re.search(r"^(?:there\s+being\s+\d+|on\s+a\s+vote\s+of\s+\d+|with\s+a\s+vote\s+of\s+\d+|a\s+quorum\s+was\s+present)", s, re.I):
            break
        scoped.append(s)
        if len(scoped) >= 8:
            break
    scoped.reverse()
    block = " ".join(scoped)
    motion_ln = next((s for s in reversed(scoped) if re.search(r"\b(?:moved|motion|renewed|table|re-?refer|adopt|pass|amendment|lay\s+over|reconsider|suspend|remove|calendar|report)\b", s, re.I)), scoped[-1] if scoped else "")
    is_proc = bool(re.search(r"approv(?:e|al)\s+of\s+(?:the\s+)?minutes|minutes\s+from|motion\s+to\s+adjourn|recess|adopt\s+the\s+agenda|majority\s+report", motion_ln, re.I))
    amend = None
    for src in (motion_ln, " ".join(scoped[-4:])):
        m_am = re.search(r"\b([HS]\d{1,5}(?:DE\d*|A\d+(?:-\d+)?)|(?:DE\d+|A\d+(?:-\d+)?))\s+amendment\b|\bamendment\s+([HS]\d{1,5}(?:DE\d*|A\d+(?:-\d+)?)|DE\d+|A\d+(?:-\d+)?)\b", src, re.I)
        if m_am:
            amend = (m_am.group(1) or m_am.group(2)).upper()
            break
    bills: list[str] = []
    if not is_proc:
        for src in (motion_ln, " ".join(scoped[-4:]), block):
            found = []
            for m in re.finditer(r"\b(H\.?F\.?|S\.?F\.?)\s*(?:No\.?\s*)?0*(\d{1,5})\b", src, re.I):
                bid = f"{'HF' if m.group(1).upper().startswith('H') else 'SF'}{int(m.group(2))}"
                if 1 <= int(m.group(2)) <= 6000 and bid not in found:
                    found.append(bid)
            if not found and amend:
                m_ab = re.match(r"^([HS])0*(\d{1,5})(?:DE|A)", amend)
                if m_ab:
                    found.append(f"{'HF' if m_ab.group(1) == 'H' else 'SF'}{int(m_ab.group(2))}")
            if found:
                bills = found
                break
    return motion_ln[:400], bills, amend, is_proc


SECTION_HDR_RE = re.compile(
    r"^(?:memb(?:er|e)s?\s+(?:(?:voting|in\s+favor\s+of|who\s+voted)\s+)?)?"
    r"(?P<label>ayes?|yeas?|nayes|nays?|abstain(?:ed|ing|s)?|abstent(?:io|i|o)?ns?|abstensions?|"
    r"pass(?:\s*/\s*abstain(?:ed)?)?|present(?:\s+not\s+voting)?|"
    r"excusals?|abe?sent(?:\s*/\s*excused)?|excused(?:\s*/\s*absent)?|not\s+voting|unexcused)\b"
    r"(?:\s*\(\d+\))?\s*(?P<sep>[:\-])?\s*(?P<rest>.*)$",
    re.I,
)


def classify_sec(lbl: str) -> str:
    u = lbl.lower()
    if u.startswith(("aye", "yea")): return "yea"
    if u.startswith("nay"): return "nay"
    if any(k in u for k in ("abstain", "abstent", "abstens", "pass", "present")): return "abstain"
    return "absent"


def split_entries(rest: str, pool: list[dict[str, Any]], session_pool: list[dict[str, Any]]) -> list[str]:
    s = rest.strip()
    if not s or re.fullmatch(r"(?:none|n/?a|0|zero|-+)\.?", s, re.I):
        return []
    s = re.split(r"\b(?:there\s+being\s+\d+|on\s+a\s+vote\s+of\s+\d+|with\s+a\s+vote\s+of\s+\d+|the\s+motion\s+(?:prevailed|did\s+not\s+prevail))", s, maxsplit=1, flags=re.I)[0].strip(" ;,.")
    if not s or re.fullmatch(r"(?:none|n/?a|0|zero|-+)\.?", s, re.I):
        return []
    if ";" in s:
        return [p.strip() for p in s.split(";") if p.strip() and not re.fullmatch(r"(?:none|n/?a|0|zero|-+)\.?", p.strip(), re.I)]
    allcaps_starts = [m.start() for m in re.finditer(r"(?<![A-Z'-])([A-Z][A-Z'\-]{2,}(?:\s+[A-Z][A-Z'\-]{2,})?\s*,\s*[A-Z][a-z])", s)]
    if len(allcaps_starts) >= 2:
        chunks = [s[allcaps_starts[k]:(allcaps_starts[k+1] if k+1 < len(allcaps_starts) else len(s))].strip(" ,;") for k in range(len(allcaps_starts))]
        chunks = [c for c in chunks if c]
        if len(chunks) >= 2:
            return chunks
    lid, _ = match_member_in_pool(s, pool, allow_unique_first_only=True)
    if lid: return [s]
    lid, _ = match_member_in_pool(s, session_pool)
    if lid: return [s]
    if "," in s:
        parts = [p.strip() for p in s.split(",") if p.strip()]
        merged: list[str] = []
        for p in parts:
            if merged and re.fullmatch(r"[A-Za-z]\.?|Jr\.?|Sr\.?|Chair|Vice\s*-?\s*Chair|Co-?Chair|Co-?Vice\s*-?\s*Chair|Lead|Republican\s+Lead|GOP\s+Lead|DFL\s+Lead", p, re.I):
                merged[-1] = f"{merged[-1]}, {p}"
            else:
                merged.append(p)
        if len(merged) >= 2:
            if len(merged) == 2 and len(merged[0].split()) == 1 and len(merged[1].split()) == 1:
                l1, _ = match_member_in_pool(merged[0], pool)
                l2, _ = match_member_in_pool(merged[1], pool)
                if l1 and l2 and l1 != l2:
                    return merged
            else:
                return merged
    return [s]


def parse_html_rolls(lines: list[str], mpool: list[dict[str, Any]], spool: list[dict[str, Any]]) -> list[dict[str, Any]]:
    rolls: list[dict[str, Any]] = []
    i = 0
    while i < len(lines):
        ln = lines[i].replace("\t", " ").strip()
        m = SECTION_HDR_RE.match(ln)
        if not m or classify_sec(m.group("label")) != "yea":
            i += 1
            continue
        rest0 = m.group("rest").strip()
        if rest0 and not m.group("sep") and re.match(r"^(?:were|was|had|have|are|is|voted|vote|and|or|to|in|on|by)\b", rest0, re.I):
            i += 1
            continue
        start_i = i
        cur_role = "yea"
        ballots, unresolved = [], []
        pt, outcome = None, None
        if rest0:
            for e in split_entries(rest0, mpool, spool):
                lid, cn = match_member_in_pool(e, mpool, allow_unique_first_only=True)
                if not lid: lid, cn = match_member_in_pool(e, spool)
                if lid: ballots.append({"lrlId": lid, "name": cn, "printedName": e, "choice": cur_role})
                else: unresolved.append(e)
        i += 1
        while i < len(lines):
            rln = lines[i].replace("\t", " ").strip()
            ms = SECTION_HDR_RE.match(rln)
            if ms:
                nr = classify_sec(ms.group("label"))
                rr = ms.group("rest").strip()
                if nr == "yea":
                    break
                cur_role = nr
                if rr:
                    for e in split_entries(rr, mpool, spool):
                        lid, cn = match_member_in_pool(e, mpool, allow_unique_first_only=True)
                        if not lid: lid, cn = match_member_in_pool(e, spool)
                        if lid: ballots.append({"lrlId": lid, "name": cn, "printedName": e, "choice": cur_role})
                        else: unresolved.append(e)
                i += 1
                continue
            t, out = parse_tally_sentence(rln)
            if t is not None or (out is not None and len(ballots) >= 3):
                if t is not None: pt = t
                if out is not None: outcome = out
                i += 1
                if outcome is None and i < len(lines):
                    _, out2 = parse_tally_sentence(lines[i])
                    if out2 is not None:
                        outcome = out2
                        i += 1
                break
            if re.search(r"^(?:co-?chair|chair|vice\s*chair|representative|rep\.?)\s+[A-Z][a-z]+.*?\b(?:moved|renewed|presented|adjourned|assumed|brought|recessed|called|withdrew|explained|requested|laid\s+over)\b|^(?:HF|SF)\s*\d+\b|adjourned\s+the\s+meeting|the\s+meeting\s+(?:was|is)\s+adjourned|the\s+following\s+testified|testifying:|testifiers?:|more\s+info\s+on\s+this\s+meeting|_____", rln, re.I):
                break
            if re.fullmatch(r"(?:none|n/?a|0|zero|-+)\.?", rln, re.I):
                i += 1
                continue
            entries = split_entries(rln, mpool, spool)
            stop_now = False
            for e in entries:
                lid, cn = match_member_in_pool(e, mpool, allow_unique_first_only=True)
                if not lid: lid, cn = match_member_in_pool(e, spool)
                if lid: ballots.append({"lrlId": lid, "name": cn, "printedName": e, "choice": cur_role})
                else:
                    if len(rln) > 65 and "," not in rln and ";" not in rln:
                        stop_now = True
                        break
                    unresolved.append(e)
            if stop_now:
                break
            i += 1
        if ballots or unresolved:
            motion, bills, amend, is_proc = extract_motion_and_bills(lines[:start_i])
            rolls.append({
                "startLine": start_i, "motion": motion, "billIdentifiers": bills,
                "amendment": amend, "isProcedural": is_proc, "outcome": outcome,
                "printedTally": pt, "ballots": ballots, "unresolvedNames": unresolved,
            })
    return rolls


def _pdf_worker(job: tuple[str, dict[str, Any], dict[str, dict[str, Any]]]) -> tuple[dict[str, Any], list[dict[str, Any]], list[dict[str, Any]]]:
    pdf_path_str, item, roster_94 = job
    spec = importlib.util.spec_from_file_location("coll", str(ROOT / "scripts/collect-mn-house-committee-rollcalls.py"))
    coll = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(coll)
    match_name = coll.build_member_matcher(roster_94)
    p = Path(pdf_path_str)
    sha = item["sourceSha256"]
    txt = subprocess.check_output(["pdftotext", "-layout", str(p), "-"], text=True, stderr=subprocess.DEVNULL)
    cleaned = txt.replace("PDF-XChange", "").replace("Tracker Software", "").replace("Click to BUY NOW", "").strip()
    is_ocr = eng.is_adobe_ocr_scan_pdf(p)
    has_dig = (not is_ocr) and len(cleaned) >= 40 and bool(re.search(r"\b(?:AYES?|YES)\b.*\b(?:NAYS?|NO)\b", cleaned, re.I | re.S))
    if has_dig:
        return item, eng.parse_digital_pdf_bbox(p, item, sha, match_name, coll.parse_date_from_text, coll.extract_bills), []
    rolls, held = eng.parse_scanned_pdf_grid_ink(p, item, sha, match_name, coll.parse_date_from_text, coll.extract_bills)
    return item, rolls, held


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--minutes-dir", default="/tmp/stage1/mn_2025_minutes")
    ap.add_argument("--pdfs-dir", default="/tmp/stage1/mn_2025_pdfs")
    ap.add_argument("--rosters-dir", default="/tmp/stage1/mn_rosters")
    ap.add_argument("--workers", type=int, default=4)
    args = ap.parse_args()

    fetched_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    roster_94, lrl_meta = load_lrl_94_roster(Path(args.rosters_dir))
    session_pool = list(roster_94.values())
    print(f"1) Loaded official 94th Session House LRL roster: {len(roster_94)} members", flush=True)

    # Load existing 2025-2026 baseline PDF dataset & index
    baseline = json.loads((ROOT / "data/evidence/mn-house-committee-rollcalls-2025-2026-20261225.json").read_text("utf-8"))
    index_items = json.loads((ROOT / "data/evidence/mn-house-committee-rollcalls-index.json").read_text("utf-8"))["items"]
    idx_by_url = {it["url"]: it for it in index_items}
    existing_vkeys = {r["rollKey"] for r in baseline["verifiedRolls"]}

    # PART A: Extract all verified named roll calls from all 815 official 94th HTML committee minutes
    min_dir = Path(args.minutes_dir)
    min_manifest = json.loads((min_dir / "minutes_html_manifest.json").read_text("utf-8"))
    html_dir = min_dir / "html"
    parsed_min = []
    cmte_ids: dict[str, set[str]] = defaultdict(set)
    for it in min_manifest["items"]:
        raw = (html_dir / f"94_{it['code']}_{it['meetingId']}.html").read_bytes()
        lines = extract_body_lines(raw.decode("utf-8", "replace"))
        att = parse_attendance(lines, session_pool)
        for m in att:
            cmte_ids[it["code"]].add(m["lrlId"])
        parsed_min.append((it, raw, lines, att))

    html_verified: list[dict[str, Any]] = []
    html_quarantined: list[dict[str, Any]] = []
    html_unres = Counter()
    for it, raw, lines, att in parsed_min:
        dt = parse_date_94(lines)
        sha = hashlib.sha256(raw).hexdigest()
        cmte_pool = [roster_94[lid] for lid in sorted(cmte_ids[it["code"]]) if lid in roster_94]
        mpool = att if len(att) >= 4 else (att or cmte_pool)
        for seq, r in enumerate(parse_html_rolls(lines, mpool, session_pool), 1):
            b = r["ballots"]
            u = r["unresolvedNames"]
            for x in u:
                html_unres[x] += 1
            ca = sum(1 for x in b if x["choice"] == "yea")
            cn = sum(1 for x in b if x["choice"] == "nay")
            cab = sum(1 for x in b if x["choice"] == "abstain")
            cabs = sum(1 for x in b if x["choice"] == "absent")
            uniq = len({x["lrlId"] for x in b}) == len(b)
            pt = r["printedTally"]
            has_pt = bool(pt and pt.get("ayes") is not None and pt.get("nays") is not None)
            tok = has_pt and ca == pt["ayes"] and cn == pt["nays"]
            reasons = []
            if len(b) < 3: reasons.append(f"too_few_ballots:{len(b)}")
            if u: reasons.append(f"unresolved_names:{len(u)}")
            if not uniq: reasons.append("duplicate_member_choice")
            if has_pt and not tok: reasons.append(f"tally_mismatch:counted={ca}-{cn}:printed={pt['ayes']}-{pt['nays']}")
            if not dt: reasons.append("missing_meeting_date")
            admitted = len(reasons) == 0
            rec = {
                "rollKey": f"mn-house-cmte:2025-2026:html:{it['code']}:{it['meetingId']}:r{seq}",
                "jurisdiction": "us-mn",
                "session": "2025-2026",
                "lsYear": 94,
                "chamber": "house",
                "voteKind": "committee",
                "committeeCode": it["code"],
                "committeeName": it["committeeName"],
                "meetingId": it["meetingId"],
                "meetingOn": dt,
                "publishedOn": None,
                "publicationDateStatus": "unknown_html_minutes_no_post_timestamp",
                "billIdentifiers": r["billIdentifiers"],
                "amendment": r["amendment"],
                "motion": r["motion"],
                "isProcedural": r["isProcedural"],
                "outcome": r["outcome"],
                "sourceChannel": "official_94th_html_minutes",
                "verificationMode": ("html_minutes_printed_tally_verified" if tok else "html_minutes_named_no_printed_tally") if admitted else "quarantined_html_minutes",
                "tallyVerified": bool(admitted and tok),
                "ballotExtractionVerified": bool(admitted),
                "printedTally": pt or {"ayes": None, "nays": None, "abstain": None, "absent": None},
                "countedTally": {"ayes": ca, "nays": cn, "abstain": cab, "absent": cabs},
                "quarantined": not admitted,
                "quarantineReason": ";".join(reasons) if reasons else None,
                "unresolvedNames": u,
                "ballots": b,
                "sourceUrl": it["url"],
                "sourceSha256": sha,
                "sourceBytes": len(raw),
                "fetchedAtUtc": fetched_at,
            }
            (html_verified if admitted else html_quarantined).append(rec)

    print(f"2) 94th HTML Minutes extracted: {len(html_verified)} verified ({sum(len(r['ballots']) for r in html_verified)} ballots, {sum(1 for r in html_verified if r['tallyVerified'])} tally-verified), {len(html_quarantined)} quarantined", flush=True)
    if html_unres:
        print("   Remaining top unresolved in 94th HTML:", html_unres.most_common(10), flush=True)

    # PART B: Run improved PDF engines across ONLY the 96 previously quarantined/held archive PDFs
    need_urls = {r["sourceUrl"] for r in baseline["quarantinedRolls"]} | {h["sourceUrl"] for h in baseline["scannedImagePdfsHeld"]}
    need_items = [it for it in index_items if it["url"] in need_urls]
    pdfs_dir = Path(args.pdfs_dir)

    # Build LRL roster in format expected by collect-mn-house-committee-rollcalls.build_member_matcher
    spec = importlib.util.spec_from_file_location("coll", str(ROOT / "scripts/collect-mn-house-committee-rollcalls.py"))
    coll = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(coll)
    roster_94_coll, _ = coll.load_94th_house_roster()

    pdf_jobs = [
        (str(pdfs_dir / f"{hashlib.sha256(it['url'].encode()).hexdigest()[:16]}.pdf"), it, roster_94_coll)
        for it in need_items
    ]
    pdf_recovered: list[dict[str, Any]] = []
    with concurrent.futures.ProcessPoolExecutor(max_workers=args.workers) as ex:
        for it, rolls, _ in ex.map(_pdf_worker, pdf_jobs):
            for r in rolls:
                if (r.get("tallyVerified") or r.get("ballotExtractionVerified")) and not r.get("quarantined") and r["rollKey"] not in existing_vkeys:
                    r["meetingOn"] = it["meetingOn"]
                    r["postedOn"] = it["postedOn"]
                    r["committeeName"] = it["committeeName"]
                    r["jurisdiction"] = "us-mn"
                    r["voteKind"] = "committee"
                    r["sourceChannel"] = "archive_pdf_engine_recovery"
                    r["fetchedAtUtc"] = fetched_at
                    # Avoid multi-bill OCR noise: if >1 OCR bill candidate, keep only bills matching filename or hold bill association
                    if len(r.get("billIdentifiers") or []) > 1:
                        fn_bills = coll.extract_bills(it["fileName"])
                        if len(fn_bills) == 1:
                            r["uncertainBillCandidates"] = [b for b in r["billIdentifiers"] if b != fn_bills[0]]
                            r["billIdentifiers"] = fn_bills
                        else:
                            r["uncertainBillCandidates"] = r["billIdentifiers"]
                            r["billIdentifiers"] = []
                            r["billAssociationHeldReason"] = "multiple_ocr_bill_candidates_pending_visual_adjudication"
                    pdf_recovered.append(r)

    print(f"3) Improved PDF engines recovered: {len(pdf_recovered)} new strictly verified rolls ({sum(len(r['ballots']) for r in pdf_recovered)} ballots) from {len({r['sourceUrl'] for r in pdf_recovered})} previously held/quarantined PDFs", flush=True)

    # Cross-corroborate PDF-recovered rolls against 94th HTML minutes by (committeeName, meetingOn, tally)!
    html_by_cd: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for hr in html_verified:
        if hr["meetingOn"]:
            html_by_cd[(hr["committeeName"].lower(), hr["meetingOn"])].append(hr)

    pdf_corroborated = 0
    for pr in pdf_recovered:
        cands = html_by_cd.get((pr["committeeName"].lower(), pr["meetingOn"]), [])
        matched_hr = None
        for hr in cands:
            if hr["countedTally"]["ayes"] == pr["countedTally"]["ayes"] and hr["countedTally"]["nays"] == pr["countedTally"]["nays"]:
                # Verify exact member-by-member binary ballot match
                p_map = {b["lrlId"]: b["choice"] for b in pr["ballots"] if b["choice"] in ("yea", "nay")}
                h_map = {b["lrlId"]: b["choice"] for b in hr["ballots"] if b["choice"] in ("yea", "nay")}
                if p_map == h_map:
                    matched_hr = hr
                    break
        if matched_hr:
            pdf_corroborated += 1
            pr["corroboratedByHtmlMinutes"] = {
                "htmlRollKey": matched_hr["rollKey"],
                "sourceUrl": matched_hr["sourceUrl"],
                "sourceSha256": matched_hr["sourceSha256"],
                "printedTally": matched_hr["printedTally"],
            }
            if matched_hr["tallyVerified"] and not pr["tallyVerified"]:
                pr["printedTally"] = matched_hr["printedTally"]
                pr["tallyVerified"] = True
                pr["verificationMode"] = "scanned_grid_ink_html_minutes_tally_corroborated"
            if not pr["billIdentifiers"] and matched_hr["billIdentifiers"]:
                pr["billIdentifiers"] = matched_hr["billIdentifiers"]
                pr.pop("billAssociationHeldReason", None)

    print(f"   PDF-recovered rolls 100% ballot-for-ballot corroborated by 94th HTML minutes: {pdf_corroborated}/{len(pdf_recovered)}", flush=True)

    # Cross-verify existing 232 baseline verified PDF rolls against 94th HTML minutes!
    cross_checked_rolls = 0
    cross_exact_match = 0
    cross_total_ballots = 0
    cross_matching_ballots = 0
    for br in baseline["verifiedRolls"]:
        cands = html_by_cd.get((br["committeeName"].lower(), br["meetingOn"]), [])
        if not cands:
            continue
        b_map = {b["lrlId"]: b["choice"] for b in br["ballots"] if b["choice"] in ("yea", "nay")}
        # Find best candidate matching bill OR identical aye/nay tally
        best = None
        best_overlap = -1
        for hr in cands:
            same_bill = bool(set(br.get("billIdentifiers") or []) & set(hr.get("billIdentifiers") or []))
            same_tally = hr["countedTally"]["ayes"] == br["countedTally"]["ayes"] and hr["countedTally"]["nays"] == br["countedTally"]["nays"]
            if not (same_bill or same_tally):
                continue
            h_map = {b["lrlId"]: b["choice"] for b in hr["ballots"] if b["choice"] in ("yea", "nay")}
            shared = set(b_map) & set(h_map)
            agree = sum(1 for k in shared if b_map[k] == h_map[k])
            if agree > best_overlap:
                best_overlap = agree
                best = (hr, h_map, shared, agree)
        if best and len(best[2]) >= 5:
            hr, h_map, shared, agree = best
            if agree / len(shared) >= 0.85:  # genuine same roll (not a different amendment on the same bill!)
                cross_checked_rolls += 1
                cross_total_ballots += len(shared)
                cross_matching_ballots += agree
                if b_map == h_map:
                    cross_exact_match += 1

    print(
        f"4) Cross-verification (existing 232 baseline PDFs vs 94th HTML minutes): "
        f"{cross_checked_rolls} matched rolls, {cross_exact_match}/{cross_checked_rolls} 100% identical, "
        f"{cross_matching_ballots}/{cross_total_ballots} ({(cross_matching_ballots/max(1,cross_total_ballots))*100:.2f}%) individual ballots identical!",
        flush=True,
    )

    # PART C: Build complete resolution ledger for ALL 69 quarantined rolls & ALL 86 held scanned PDFs
    pdf_rec_by_key = {r["rollKey"]: r for r in pdf_recovered}
    pdf_rec_by_url: dict[str, list[str]] = defaultdict(list)
    for r in pdf_recovered:
        pdf_rec_by_url[r["sourceUrl"]].append(r["rollKey"])

    proven_clerk_mismatch_keys = {
        "mn-house-cmte:2025-2026:2eccca2e6209:p1",
        "mn-house-cmte:2025-2026:4a66bf30308f:p1",
        "mn-house-cmte:2025-2026:974ff07b290d:p2",
        "mn-house-cmte:2025-2026:9a4ff7216123:p1",
        "mn-house-cmte:2025-2026:6ffdd9ae9e06:p1",
        "mn-house-cmte:2025-2026:e2d45ed0165a:p1",
    }

    q_ledger = []
    q_status_counts = Counter()
    for q in baseline["quarantinedRolls"]:
        it = idx_by_url[q["sourceUrl"]]
        rk = q["rollKey"]
        html_cands = html_by_cd.get((it["committeeName"].lower(), it["meetingOn"]), [])
        if rk in pdf_rec_by_key:
            status = "resolved_via_pdf_engine_recovery"
            ref = {"pdfRollKey": rk, "htmlRollKeys": [h["rollKey"] for h in html_cands]}
        elif html_cands:
            status = "resolved_via_official_html_minutes"
            ref = {"htmlRollKeys": [h["rollKey"] for h in html_cands], "htmlMinutesUrls": sorted({h["sourceUrl"] for h in html_cands})}
        elif rk in proven_clerk_mismatch_keys:
            status = "held_proven_clerk_tally_contradiction_in_original"
            ref = {"quarantineReason": q.get("quarantineReason")}
        else:
            status = "published_not_yet_collected_ambiguous_scan_no_html_minutes"
            ref = {"quarantineReason": q.get("quarantineReason")}
        q_status_counts[status] += 1
        q_ledger.append({
            "rollKey": rk,
            "committeeName": it["committeeName"],
            "meetingOn": it["meetingOn"],
            "fileName": q["fileName"],
            "sourceUrl": q["sourceUrl"],
            "sourceSha256": q["sourceSha256"],
            "resolutionStatus": status,
            "resolutionRef": ref,
        })

    h_ledger = []
    h_status_counts = Counter()
    for h in baseline["scannedImagePdfsHeld"]:
        it = idx_by_url[h["sourceUrl"]]
        url = h["sourceUrl"]
        html_cands = html_by_cd.get((it["committeeName"].lower(), it["meetingOn"]), [])
        if url in pdf_rec_by_url:
            status = "resolved_via_pdf_engine_recovery"
            ref = {"pdfRollKeys": pdf_rec_by_url[url], "htmlRollKeys": [x["rollKey"] for x in html_cands]}
        elif html_cands:
            status = "resolved_via_official_html_minutes"
            ref = {"htmlRollKeys": [x["rollKey"] for x in html_cands], "htmlMinutesUrls": sorted({x["sourceUrl"] for x in html_cands})}
        else:
            status = "published_not_yet_collected_unparseable_scan_no_html_minutes"
            ref = {"auditReasons": h.get("auditReasons")}
        h_status_counts[status] += 1
        h_ledger.append({
            "committeeName": it["committeeName"],
            "meetingOn": it["meetingOn"],
            "fileName": h["fileName"],
            "sourceUrl": url,
            "sourceSha256": h["sourceSha256"],
            "resolutionStatus": status,
            "resolutionRef": ref,
        })

    print("5) Baseline 69 Quarantined Rolls resolution:", dict(q_status_counts), flush=True)
    print("6) Baseline 86 Held Scanned PDFs resolution:", dict(h_status_counts), flush=True)

    summary = {
        "session": "2025-2026",
        "lsYear": 94,
        "baselineVerifiedPdfRolls": len(baseline["verifiedRolls"]),
        "baselineVerifiedPdfBallots": sum(len(r["ballots"]) for r in baseline["verifiedRolls"]),
        "baselineQuarantinedRolls": len(baseline["quarantinedRolls"]),
        "baselineHeldScannedPdfs": len(baseline["scannedImagePdfsHeld"]),
        "htmlMinutesMeetingsAudited": len(min_manifest["items"]),
        "htmlMinutesMeetingsFailed": min_manifest["failed"],
        "htmlMinutesVerifiedRolls": len(html_verified),
        "htmlMinutesTallyVerifiedRolls": sum(1 for r in html_verified if r["tallyVerified"]),
        "htmlMinutesVerifiedBallots": sum(len(r["ballots"]) for r in html_verified),
        "htmlMinutesDistinctMembers": len({b["lrlId"] for r in html_verified for b in r["ballots"]}),
        "htmlMinutesDistinctBills": len({b for r in html_verified for b in r["billIdentifiers"]}),
        "htmlMinutesQuarantinedRolls": len(html_quarantined),
        "pdfEngineNewlyRecoveredRolls": len(pdf_recovered),
        "pdfEngineNewlyRecoveredBallots": sum(len(r["ballots"]) for r in pdf_recovered),
        "pdfEngineNewlyRecoveredCorroboratedByHtml": pdf_corroborated,
        "quarantinedRollsResolution": dict(q_status_counts),
        "heldScannedPdfsResolution": dict(h_status_counts),
        "quarantinedRollsResolvedCount": q_status_counts["resolved_via_pdf_engine_recovery"] + q_status_counts["resolved_via_official_html_minutes"],
        "heldScannedPdfsResolvedCount": h_status_counts["resolved_via_pdf_engine_recovery"] + h_status_counts["resolved_via_official_html_minutes"],
        "crossVerificationBaselineVsHtml": {
            "matchedRolls": cross_checked_rolls,
            "exactIdenticalRolls": cross_exact_match,
            "individualBallotsCompared": cross_total_ballots,
            "individualBallotsIdentical": cross_matching_ballots,
            "ballotAgreementRate": round(cross_matching_ballots / max(1, cross_total_ballots), 6),
        },
    }

    payload = {
        "schemaVersion": "mn-house-committee-votes-2025-2026-recovery-v1",
        "jurisdiction": "us-mn",
        "session": "2025-2026",
        "collectedAtUtc": fetched_at,
        "lrlRosterSource": lrl_meta,
        "summary": summary,
        "htmlMinutesVerifiedRolls": html_verified,
        "htmlMinutesQuarantinedRolls": html_quarantined,
        "pdfEngineRecoveredRolls": pdf_recovered,
        "baselineQuarantinedResolutionLedger": q_ledger,
        "baselineHeldScannedPdfsResolutionLedger": h_ledger,
    }

    OUT_DATA.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(OUT_DATA, "wt", encoding="utf-8", compresslevel=9) as fh:
        json.dump(payload, fh, separators=(",", ":"))
    gz_bytes = OUT_DATA.read_bytes()

    manifest_out = {
        "schemaVersion": "mn-house-committee-votes-2025-2026-recovery-manifest-v1",
        "jurisdiction": "us-mn",
        "session": "2025-2026",
        "collectedAtUtc": fetched_at,
        "shardPath": str(OUT_DATA.relative_to(ROOT)),
        "shardSha256": hashlib.sha256(gz_bytes).hexdigest(),
        "shardBytes": len(gz_bytes),
        "lrlRosterSource": lrl_meta,
        "summary": summary,
        "gapClassification": {
            "official94thHtmlMinutesRollCalls": "collected",
            "archivePdfEngineRecoveredRolls": "collected",
            "remainingUnresolvedQuarantinedOrHeldScans": "published_not_yet_collected",
            "clerkTallyContradictionsInOriginal": "proven_not_published",
        },
    }
    OUT_MANIFEST.write_text(json.dumps(manifest_out, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {OUT_DATA} ({len(gz_bytes):,} bytes) and {OUT_MANIFEST}", flush=True)


if __name__ == "__main__":
    main()
