#!/usr/bin/env python3
"""
Collect and parse all official Minnesota House Committee Archive Roll-Call PDFs
(94th Legislature, 2025-2026) from https://www.house.mn.gov/Committees/archives.

- Replays the official 94th House archive index with per-document receipts.
- Resolves named ballots against the official 94th House LRL roster.
- Distinguishes reconciled printed totals from verified extractions where the
  original has no totals. Keeps ambiguous rolls separate from served ballots.

Output:
  data/evidence/mn-house-committee-rollcalls-2025-2026-20261225.json
"""

from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import hashlib
import html as htmlmod
import json
import os
import re
import subprocess
import tempfile
import time
import unicodedata
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_PATH = REPO_ROOT / "data" / "evidence" / "mn-house-committee-rollcalls-2025-2026-20261225.json"
UA = "VotePredict/2.0 house-committee-rollcall-collector"

SESSIONS = [("2021-2022", 92), ("2023-2024", 93), ("2025-2026", 94)]
ANCHOR_RE = re.compile(
    r'<a\b[^>]*href=["\']([^"\']+)["\'][^>]*>([\s\S]*?)</a>([\s\S]{0,220}?)(?=<a\b|</li>|<br\s*/?>|\n|$)',
    re.I,
)
ROLLCALL_RE = re.compile(r"roll[ -]?call", re.I)
DATE_RE = re.compile(r"\((\d{1,2})/(\d{1,2})/(\d{4})\)")
BILL_RE_1 = re.compile(r"\b(HF|SF)(?:/SF)?[\s:_.-]*0*(\d{1,5})(?:(?:A|DE|UE|CR)\d+)?(?:\b|(?=[A-Z_]))", re.I)
BILL_RE_2 = re.compile(r"\b([HS])\s*0*(\d{2,5})(?=(?:A\d+|DE\d+|UE\d+|CR\d+|\.PDF|\s))", re.I)
AMEND_RE = re.compile(r"\b([HS]\d{2,5}(?:A|DE|UE|CR)\d+|A\d{1,3}|DE\d{1,2})\b", re.I)


def clean_html(s: str) -> str:
    return re.sub(r"\s+", " ", htmlmod.unescape(re.sub(r"<[^>]+>", " ", s))).strip()


def norm_text(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode("ascii")
    s = re.sub(r"['’`]", "", s)
    return re.sub(r"[^a-z\s]", " ", s.lower()).strip()


def fetch_url(url: str, timeout: int = 25) -> bytes:
    last_err: Exception | None = None
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception as exc:
            last_err = exc
            time.sleep(1.2 * (attempt + 1))
    raise RuntimeError(f"Failed to fetch {url}: {last_err}")


def extract_bills(text: str) -> list[str]:
    found: set[str] = set()
    up = text.upper()
    for m in BILL_RE_1.finditer(up):
        prefix = m.group(1)
        num = int(m.group(2))
        if num > 0:
            found.add(f"{prefix}{num}")
    for m in BILL_RE_2.finditer(up):
        prefix = "HF" if m.group(1) == "H" else "SF"
        num = int(m.group(2))
        if num > 0:
            found.add(f"{prefix}{num}")
    return sorted(found)


def load_94th_house_roster() -> tuple[dict[str, dict[str, Any]], dict[str, Any]]:
    """
    Build complete official 94th Session MN House LRL roster directly from
    lrl.mn.gov (including all mid-session departures & special elections).
    Zero hardcoded fallback LRL IDs.
    """
    roster_by_lrl: dict[str, dict[str, Any]] = {}

    lrl_url = "https://www.lrl.mn.gov/legdb/results?body=House&gender=&q=&search=session&sess=94"
    lrl_raw = fetch_url(lrl_url)
    lrl_sha = hashlib.sha256(lrl_raw).hexdigest()
    lrl_html = lrl_raw.decode("utf-8", "replace")
    for m in re.finditer(
        r'href=["\'][^"\']*fulldetail(?:\.aspx)?\?ID=(\d+)["\'][^>]*>([\s\S]*?)</a>',
        lrl_html,
        re.I,
    ):
        lid = m.group(1)
        nm = clean_html(m.group(2))
        if nm and lid not in roster_by_lrl:
            if "," in nm:
                parts = [p.strip() for p in nm.split(",", 1)]
                display = f"{parts[1]} {parts[0]}".strip()
            else:
                display = nm
            roster_by_lrl[lid] = {"lrlId": lid, "name": display, "lrlName": nm}

    if len(roster_by_lrl) < 134:
        raise RuntimeError(f"Official LRL 94th House roster returned too few members: {len(roster_by_lrl)}")

    source_meta = {
        "lrl94thHouseUrl": lrl_url,
        "lrl94thHouseSha256": lrl_sha,
        "memberCount": len(roster_by_lrl),
    }
    return roster_by_lrl, source_meta


# Known nickname / spelling aliases in MN House committee roll-call sheets
FIRST_ALIASES: dict[str, set[str]] = {
    "jim": {"james"},
    "jimmy": {"james"},
    "dave": {"david"},
    "dan": {"daniel"},
    "bob": {"robert"},
    "rob": {"robert"},
    "mike": {"michael"},
    "matt": {"matthew"},
    "chris": {"christopher", "christine"},
    "greg": {"gregory"},
    "pat": {"patricia", "patrick"},
    "patti": {"patricia"},
    "peggy": {"margaret"},
    "sue": {"susan"},
    "steve": {"steven", "stephen"},
    "tom": {"thomas"},
    "joe": {"joseph"},
    "jeff": {"jeffrey"},
    "jon": {"jonathan"},
    "ron": {"ronald"},
    "pete": {"peter"},
    "tim": {"timothy"},
    "sam": {"samantha", "samuel"},
    "alex": {"alexander", "alexandra"},
    "ben": {"benjamin"},
    "marj": {"marjorie"},
    "brad": {"bradley"},
    "liz": {"elizabeth"},
    "bernie": {"bernard", "bernadette"},
    "bill": {"william"},
    "fred": {"frederick"},
    "rick": {"richard"},
    "dick": {"richard"},
    "tony": {"anthony"},
    "larry": {"lawrence"},
    "frank": {"francis"},
    "katie": {"katherine", "kathryn"},
    "ginny": {"virginia"},
    "josh": {"joshua"},
    "zack": {"zachary"},
    "zach": {"zachary"},
}

SURNAME_ALIASES: dict[str, str] = {
    "coutler": "coulter",
    "schomaker": "schomacker",
    "swedzinksi": "swedzinski",
    "swedzinskl": "swedzinski",
    "friebweg": "freiberg",
    "friebreg": "freiberg",
    "weiner": "wiener",
    "kotyza witthurn": "kotyza witthuhn",
    "kotyza witthumn": "kotyza witthuhn",
    "kotyza witthubn": "kotyza witthuhn",
    "carrol": "carroll",
    "franson": "franson",
    "koznick": "koznick",
    "hortman": "hortman",
    "perez vega": "perez vega",
    "sencer mura": "sencer mura",
    "kotyza witthuhn": "kotyza witthuhn",
    "momanyi hiltsley": "momanyi hiltsley",
    "hemmingsen jaeger": "hemmingsen jaeger",
    "van binsbergen": "van binsbergen",
    "luger nikolai": "luger nikolai",
}


def _levenshtein(a: str, b: str) -> int:
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, start=1):
        cur = [i] + [0] * len(b)
        for j, cb in enumerate(b, start=1):
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (0 if ca == cb else 1))
        prev = cur
    return prev[-1]


def build_member_matcher(roster_by_lrl: dict[str, dict[str, Any]]):
    entries = []
    for lid, m in roster_by_lrl.items():
        lrl_nm = m.get("lrlName") or m["name"]
        if "," in lrl_nm:
            last_part, first_part = [p.strip() for p in lrl_nm.split(",", 1)]
        else:
            toks = m["name"].split()
            last_part = toks[-1] if toks else ""
            first_part = " ".join(toks[:-1])
        last_norm = norm_text(last_part)
        last_norm = re.sub(r"\b(?:jr|sr|ii|iii|iv)\b", "", last_norm).strip()
        first_norm = norm_text(first_part)
        first_tok = first_norm.split()[0] if first_norm.split() else ""
        first_variants = {first_tok} if first_tok else set()
        for nick, fulls in FIRST_ALIASES.items():
            if first_tok == nick or first_tok in fulls:
                first_variants.add(nick)
                first_variants.update(fulls)
        entries.append(
            {
                "lrlId": lid,
                "name": m["name"],
                "lastNorm": last_norm,
                "lastToks": last_norm.split(),
                "firstNorm": first_norm,
                "firstTok": first_tok,
                "firstVariants": first_variants,
            }
        )

    def _first_matches(e: dict[str, Any], ft: str) -> bool:
        if not ft:
            return False
        return (
            ft == e["firstTok"]
            or ft in e["firstVariants"]
            or e["firstTok"].startswith(ft)
            or ft.startswith(e["firstTok"])
            or (len(ft) >= 4 and len(e["firstTok"]) >= 4 and _levenshtein(ft, e["firstTok"]) <= 2)
        )

    def match_name(printed: str) -> tuple[str | None, str | None]:
        s = printed.strip()
        s = re.sub(r"\([^)]*\)", " ", s)
        s = re.sub(
            r"\b(?:Representative|Rep\.?|DFL|GOP|Republican|Co-?Vice\s*Chair|Vice\s*Chair|Co-?Chair|Chair|VC|Lead|Minority\s+Lead|Majority\s+Lead|Non-?Voting|Ex-?Officio)\b",
            " ",
            s,
            flags=re.I,
        )
        s = re.sub(r"\s*[-–—]\s*(?:R|D|DFL|GOP)\s*$", "", s, flags=re.I)
        s = re.sub(r"\s*[-–—]\s*$", "", s)
        s = re.sub(r",\s*$", "", s).strip()
        if not s:
            return None, None

        if "," in s:
            last_raw, first_raw = [p.strip() for p in s.split(",", 1)]
        else:
            # Could be "First Last" or just "Last" or "Last First"
            toks = [t for t in norm_text(s).split() if t not in {"r", "d", "dfl", "gop", "jr", "sr", "ii", "iii"}]
            if not toks:
                return None, None
            if len(toks) == 1:
                last_raw, first_raw = toks[0], ""
            else:
                # Try matching last token as surname first, else first token
                last_raw, first_raw = toks[-1], " ".join(toks[:-1])

        last_n = re.sub(r"\b(?:jr|sr|ii|iii|iv)\b", "", norm_text(last_raw)).strip()
        last_n = SURNAME_ALIASES.get(last_n, last_n)
        first_n = norm_text(first_raw)
        first_tok = first_n.split()[0] if first_n.split() else ""

        def find_candidates(ln: str, ft: str) -> list[dict[str, Any]]:
            cands = [e for e in entries if e["lastNorm"] == ln]
            if not cands and " " in ln:
                # Try last word of hyphenated/compound surname if unique
                last_w = ln.split()[-1]
                cands = [e for e in entries if last_w in e["lastToks"]]
            if not cands and ln:
                cands = [e for e in entries if ln in e["lastToks"]]
            if len(cands) <= 1 or not ft:
                return cands
            # Disambiguate by first name / nickname / prefix
            exact_f = [
                e for e in cands
                if ft == e["firstTok"]
                or ft in e["firstVariants"]
                or e["firstTok"].startswith(ft)
                or ft.startswith(e["firstTok"])
            ]
            if exact_f:
                return exact_f
            # First initial fallback
            init_f = [e for e in cands if e["firstTok"].startswith(ft[0])]
            return init_f if init_f else cands

        def find_fuzzy_ocr_candidate(ln: str, ft: str) -> list[dict[str, Any]]:
            # Strict OCR typo recovery: require both a substantial surname (>= 5 chars)
            # and a matching first name (>= 3 chars), with a unique Levenshtein <= 2 match
            # and ZERO competing 94th House members within distance <= 3.
            if len(ln) < 5 or len(ft) < 3:
                return []
            close = [e for e in entries if _first_matches(e, ft) and _levenshtein(ln, e["lastNorm"]) <= 2]
            if len(close) != 1:
                return []
            best = close[0]
            competitors = [
                e for e in entries
                if e["lrlId"] != best["lrlId"]
                and _levenshtein(ln, e["lastNorm"]) <= 3
                and e["firstTok"][:1] == ft[:1]
            ]
            return [best] if not competitors else []

        cands = find_candidates(last_n, first_tok)
        if not cands and "," not in s:
            # Maybe printed as "LAST FIRST" without comma (e.g., "ANDERSON Patti")
            toks = [t for t in norm_text(s).split() if t not in {"r", "d", "dfl", "gop", "jr", "sr", "ii", "iii"}]
            if len(toks) >= 2:
                cands = find_candidates(toks[0], toks[1])
                if not cands:
                    cands = find_fuzzy_ocr_candidate(SURNAME_ALIASES.get(toks[0], toks[0]), toks[1])
        if not cands:
            cands = find_fuzzy_ocr_candidate(last_n, first_tok)
        if len(cands) == 1:
            return cands[0]["lrlId"], cands[0]["name"]
        return None, None

    return match_name


def parse_date_from_text(text: str, file_name: str) -> str | None:
    # Look for Date: M/D/YYYY or M.D.YYYY or M-D-YY or Month D, YYYY
    for src in (text[:1200], file_name):
        m = re.search(r"Date\s*[:_]*\s*(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})", src, re.I)
        if m:
            mo, da, yr = int(m.group(1)), int(m.group(2)), int(m.group(3))
            if yr < 100:
                yr += 2000
            if 1 <= mo <= 12 and 1 <= da <= 31 and 2021 <= yr <= 2027:
                return f"{yr:04d}-{mo:02d}-{da:02d}"
        m2 = re.search(
            r"(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(202[1-6])",
            src,
            re.I,
        )
        if m2:
            months = {
                "january": 1, "february": 2, "march": 3, "april": 4, "may": 5, "june": 6,
                "july": 7, "august": 8, "september": 9, "october": 10, "november": 11, "december": 12,
            }
            return f"{int(m2.group(3)):04d}-{months[m2.group(1).lower()]:02d}-{int(m2.group(2)):02d}"
        m3 = re.search(r"(\d{1,2})[.-](\d{1,2})[.-](2[56]|202[56])\b", src)
        if m3:
            mo, da, yr = int(m3.group(1)), int(m3.group(2)), int(m3.group(3))
            if yr < 100:
                yr += 2000
            if 1 <= mo <= 12 and 1 <= da <= 31:
                return f"{yr:04d}-{mo:02d}-{da:02d}"
    return None


def parse_rollcall_page(
    page_text: str,
    page_num: int,
    item: dict[str, Any],
    sha256: str,
    match_name,
) -> dict[str, Any] | None:
    lines = page_text.splitlines()
    # Find header line containing AYE/YES and NAY/NO
    hdr_idx = None
    col_positions: dict[str, int] = {}
    for idx, line in enumerate(lines):
        up = line.upper()
        m_aye = re.search(r"\b(AYES?|YES)\b", up)
        m_nay = re.search(r"\b(NAYS?|NO)\b", up)
        if m_aye and m_nay and m_nay.start() > m_aye.start():
            # Ensure it's a table header (not TOTAL: 14 Ayes 14 Nays)
            if "TOTAL" in up:
                continue
            hdr_idx = idx
            col_positions["yea"] = (m_aye.start() + m_aye.end()) // 2
            col_positions["nay"] = (m_nay.start() + m_nay.end()) // 2
            m_abs_t = re.search(r"\b(ABSTAIN|PASS|PNV|PRESENT)\b", up)
            if m_abs_t and m_abs_t.start() > m_nay.start():
                col_positions["abstain"] = (m_abs_t.start() + m_abs_t.end()) // 2
            m_absent = re.search(r"\b(ABSENT|EXCUSED|NOT\s+VOTING|NV)\b", up)
            if m_absent and m_absent.start() > m_nay.start():
                col_positions["absent"] = (m_absent.start() + m_absent.end()) // 2
            break

    if hdr_idx is None:
        return None

    header_block = "\n".join(lines[:hdr_idx])
    footer_block = "\n".join(lines[hdr_idx + 1 :])

    # Extract committee name from header lines
    committee = item.get("committeeHeader") or ""
    for hl in lines[:hdr_idx]:
        s = hl.strip()
        if not s:
            continue
        if re.search(r"COMMITTEE|FINANCE|POLICY|WAYS AND MEANS|TAXES|JUDICIARY|HEALTH|COMMERCE|ENVIRONMENT|TRANSPORTATION|PUBLIC SAFETY|ELECTIONS|HOUSING|LABOR|ENERGY|AGRICULTURE|RULES|FRAUD|CAPITAL INVESTMENT|EDUCATION|HUMAN SERVICES|VETERANS|LEGACY|STATE GOVERNMENT|HIGHER EDUCATION|WORKFORCE|CHILDREN|CLIMATE", s, re.I):
            if not re.match(r"^(?:Date|HF/SF|Bill|Motion|Author|Requested|ROLL|94th|2025)", s, re.I):
                committee = re.sub(r"\s+", " ", s).strip()
                break

    bills = sorted(set(item.get("billIdentifiers", []) + extract_bills(header_block + " " + item["fileName"])))
    amend_m = re.search(r"Amendment\s*(?:#|No\.?)?\s*[:_]*\s*([A-Za-z0-9_-]+)", header_block, re.I)
    amendment = amend_m.group(1).strip("_") if amend_m and amend_m.group(1).strip("_") else None
    motion_m = re.search(r"Motion\s*[:_]*\s*(.+)", header_block, re.I)
    motion = re.sub(r"\s+", " ", motion_m.group(1)).strip() if motion_m else ""
    meeting_on = parse_date_from_text(header_block, item["fileName"])

    # Determine left boundary of vote mark area without clipping long names or left-aligned AYE marks
    aye_col = col_positions["yea"]
    nay_col = col_positions["nay"]
    half_gap = max(3, (nay_col - aye_col) // 2)
    mark_start = max(12, aye_col - half_gap)

    ballots: list[dict[str, Any]] = []
    unresolved_names: list[str] = []
    printed_ayes: int | None = None
    printed_nays: int | None = None
    printed_abstain: int | None = None
    printed_absent: int | None = None
    pending_name = ""

    for line in lines[hdr_idx + 1 :]:
        s = line.strip()
        if not s:
            pending_name = ""
            continue
        up = s.upper()
        # Check for TOTAL / TOTALS line OR an unlabelled indented numeric totals row under Aye/Nay columns
        is_labeled_total = bool(
            re.match(r"^(?:TOTALS?|RESULT)\b", up) or re.search(r"\b(?:TOTALS?|RESULT)\s*[:_]*\s*\d+", up)
        )
        is_bare_numeric_total = bool(
            len(ballots) >= 3
            and re.match(r"^\s{10,}\d+(?:\s+\d+){1,5}\s*$", line)
        )
        if is_labeled_total or is_bare_numeric_total:
            ma = re.search(r"(\d+)\s*AYES?", up)
            mn = re.search(r"(\d+)\s*NAYS?", up)
            if ma and mn:
                printed_ayes = int(ma.group(1))
                printed_nays = int(mn.group(1))
            else:
                nums = [(int(nm.group(0)), (nm.start() + nm.end()) // 2) for nm in re.finditer(r"\d+", line)]
                col_nums = [(val, pos) for val, pos in nums if pos >= mark_start - 4]
                for val, pos in col_nums:
                    best_col, best_dist = min(((k, abs(c - pos)) for k, c in col_positions.items()), key=lambda kv: kv[1])
                    if best_dist > max(12, nay_col - aye_col):
                        continue
                    if best_col == "yea" and printed_ayes is None:
                        printed_ayes = val
                    elif best_col == "nay" and printed_nays is None:
                        printed_nays = val
                    elif best_col == "abstain" and printed_abstain is None:
                        printed_abstain = val
                    elif best_col == "absent" and printed_absent is None:
                        printed_absent = val
            break
        if re.match(r"^(?:PASSED|FAILED|PREVAILED|NOT\s+PREVAILED|MOTION\s+PREVAILED|MOTION\s+FAILED)\b", up):
            continue
        if re.search(r"\bNON-?VOTING\b", up):
            continue

        # Ensure we don't slice mid-word if a long surname reaches mark_start
        split_at = mark_start
        while split_at < len(line) and split_at > 0 and line[split_at - 1].isalpha() and line[split_at].isalpha():
            split_at += 1
        name_part = line[:split_at].strip()
        vote_part = line[split_at:]

        # Find standalone vote mark(s) in vote_part (including `1` used by Health Finance & Policy digital roll-call sheets)
        marks = list(
            re.finditer(
                r"(?:(?<!\w)(?:YES|NO|AYE|NAY|ABSENT|ABSTAIN|EXCUSED|NV|[XxYyNn1])(?!\w)|[✓✔*])",
                vote_part,
            )
        )
        # Filter marks to those reasonably close to one of the vote columns (avoid trailing right-margin notes like "HF 3879 roll call")
        max_col = max(col_positions.values())
        marks = [mk for mk in marks if (split_at + (mk.start() + mk.end()) // 2) <= max_col + 10]
        if not marks:
            if name_part and re.search(r"[A-Za-z]", name_part):
                pending_name = (pending_name + " " + name_part).strip()
            continue

        if pending_name and (not name_part or re.match(r"^(?:Vice\s+)?Chair\b", name_part, re.I) or len(name_part) <= 10):
            full_name_raw = (pending_name + " " + name_part).strip()
        else:
            full_name_raw = name_part
        pending_name = ""

        if not full_name_raw or not re.search(r"[A-Za-z]", full_name_raw):
            continue

        chosen_cols: set[str] = set()
        for mk in marks:
            tok = mk.group(0).upper()
            abs_pos = split_at + (mk.start() + mk.end()) // 2
            if tok in ("YES", "AYE"):
                chosen_cols.add("yea")
            elif tok in ("NO", "NAY"):
                chosen_cols.add("nay")
            elif tok in ("ABSTAIN",):
                chosen_cols.add("abstain")
            elif tok in ("ABSENT", "EXCUSED", "NV"):
                chosen_cols.add("absent")
            else:
                best_col = min(col_positions.items(), key=lambda kv: abs(kv[1] - abs_pos))[0]
                chosen_cols.add(best_col)

        if len(chosen_cols) != 1:
            unresolved_names.append(f"AMBIGUOUS_MARK:{full_name_raw}")
            continue
        choice = next(iter(chosen_cols))
        lrl_id, canon_name = match_name(full_name_raw)
        if not lrl_id:
            unresolved_names.append(full_name_raw)
            continue
        ballots.append(
            {
                "lrlId": lrl_id,
                "name": canon_name,
                "printedName": full_name_raw,
                "choice": choice,
            }
        )

    if not ballots:
        return None

    counted_ayes = sum(1 for b in ballots if b["choice"] == "yea")
    counted_nays = sum(1 for b in ballots if b["choice"] == "nay")
    counted_abstain = sum(1 for b in ballots if b["choice"] == "abstain")
    counted_absent = sum(1 for b in ballots if b["choice"] == "absent")

    unique_ids = len({b["lrlId"] for b in ballots}) == len(ballots)
    tally_verified = (
        printed_ayes is not None
        and printed_nays is not None
        and counted_ayes == printed_ayes
        and counted_nays == printed_nays
        and len(unresolved_names) == 0
        and unique_ids
    )

    quarantine_reasons: list[str] = []
    if printed_ayes is None or printed_nays is None:
        quarantine_reasons.append("missing_printed_totals")
    elif counted_ayes != printed_ayes or counted_nays != printed_nays:
        quarantine_reasons.append(f"tally_mismatch:counted={counted_ayes}-{counted_nays}:printed={printed_ayes}-{printed_nays}")
    if unresolved_names:
        quarantine_reasons.append(f"unresolved_names:{len(unresolved_names)}")
    if not unique_ids:
        quarantine_reasons.append("duplicate_member_choice")

    # Outcome
    outcome = None
    if re.search(r"PASSED\s*[:_]*\s*X", footer_block, re.I) or re.search(r"\bMOTION\s+PREVAILED\b", footer_block, re.I):
        outcome = "passed"
    elif re.search(r"FAILED\s*[:_]*\s*X", footer_block, re.I) or re.search(r"\bMOTION\s+FAILED\b", footer_block, re.I):
        outcome = "failed"

    key_seed = f"{item['session']}:{sha256[:12]}:p{page_num}"
    return {
        "rollKey": f"mn-house-cmte:{key_seed}",
        "session": item["session"],
        "chamber": "house",
        "committeeName": committee or "Minnesota House Committee",
        "meetingOn": meeting_on,
        "postedOn": item.get("postedOn"),
        "billIdentifiers": bills,
        "amendment": amendment,
        "motion": motion or item["fileName"],
        "outcome": outcome,
        "printedTally": {
            "ayes": printed_ayes,
            "nays": printed_nays,
            "abstain": printed_abstain,
            "absent": printed_absent,
        },
        "countedTally": {
            "ayes": counted_ayes,
            "nays": counted_nays,
            "abstain": counted_abstain,
            "absent": counted_absent,
        },
        "tallyVerified": tally_verified,
        "uniqueMemberChoices": unique_ids,
        "quarantined": not tally_verified,
        "quarantineReason": ";".join(quarantine_reasons) if quarantine_reasons else None,
        "unresolvedNames": unresolved_names,
        "ballots": ballots,
        "sourceUrl": item["url"],
        "sourceSha256": sha256,
        "fileName": item["fileName"],
        "pdfPage": page_num,
    }


def _scan_worker(args_tuple: tuple[str, dict[str, Any], str, dict[str, dict[str, Any]]]):
    pdf_path_str, item, sha, roster_by_lrl = args_tuple
    from mn_house_rollcall_engines import parse_scanned_pdf_grid_ink

    match_name = build_member_matcher(roster_by_lrl)
    rolls, held = parse_scanned_pdf_grid_ink(
        Path(pdf_path_str),
        item,
        sha,
        match_name,
        parse_date_from_text,
        extract_bills,
    )
    return item, sha, Path(pdf_path_str).stat().st_size, rolls, held


def main() -> int:
    import concurrent.futures
    import sys

    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from mn_house_rollcall_engines import is_adobe_ocr_scan_pdf, parse_digital_pdf_bbox

    ap = argparse.ArgumentParser()
    ap.add_argument("--index-json", default=OUT_PATH.with_name("mn-house-committee-rollcalls-index.json"),
                    help="Official archive index with posting dates and PDF hashes")
    ap.add_argument("--cache-dir", help="Optional directory containing cached PDFs keyed by sha256(url)[:16].pdf")
    ap.add_argument("--scan-workers", type=int, default=4, help="Parallel workers for scanned PDF grid/ink extraction")
    args = ap.parse_args()

    print("1) Loading official 94th Session MN House LRL roster...", flush=True)
    roster_by_lrl, roster_meta = load_94th_house_roster()
    match_name = build_member_matcher(roster_by_lrl)
    print(f"   Loaded {len(roster_by_lrl)} official MN House LRL members", flush=True)

    items = json.loads(Path(args.index_json).read_text("utf-8"))["items"]
    by_url = {item["url"]: item for item in items}
    if len(items) != len(by_url) or not items:
        raise ValueError("Empty archive or duplicate URL")
    print(f"2) Loaded {len(items)} archive roll-call entries from {args.index_json}", flush=True)

    cache_dir = Path(args.cache_dir) if args.cache_dir else None
    verified_rolls: list[dict[str, Any]] = []
    quarantined_rolls: list[dict[str, Any]] = []
    scanned_pdfs_held: list[dict[str, Any]] = []
    unparsed_digital: list[dict[str, Any]] = []
    scan_queue: list[tuple[str, dict[str, Any], str, dict[str, dict[str, Any]]]] = []
    temp_files: list[Path] = []

    print(f"3) Classifying and parsing all {len(items)} official House committee roll-call PDFs...", flush=True)
    for item in items:
        url = item["url"]
        key = hashlib.sha256(url.encode()).hexdigest()[:16]
        pdf_path = (cache_dir / f"{key}.pdf") if cache_dir else None
        if pdf_path and pdf_path.exists():
            raw = pdf_path.read_bytes()
            work_path = pdf_path
        else:
            raw = fetch_url(url)
            if pdf_path:
                pdf_path.parent.mkdir(parents=True, exist_ok=True)
                pdf_path.write_bytes(raw)
                work_path = pdf_path
            else:
                tf = tempfile.NamedTemporaryFile(suffix=".pdf", delete=False)
                tf.write(raw)
                tf.close()
                work_path = Path(tf.name)
                temp_files.append(work_path)

        sha = hashlib.sha256(raw).hexdigest()
        if sha != item["sourceSha256"] or len(raw) != item["sourceBytes"]:
            raise ValueError(f"Archive PDF differs from indexed receipt: {url}")
        try:
            txt = subprocess.check_output(["pdftotext", "-layout", str(work_path), "-"], text=True, stderr=subprocess.DEVNULL)
        except Exception:
            txt = ""

        cleaned = txt.replace("PDF-XChange", "").replace("Tracker Software", "").replace("Click to BUY NOW", "").strip()
        is_ocr_scan = is_adobe_ocr_scan_pdf(work_path)
        has_digital_table = (
            not is_ocr_scan
            and len(cleaned) >= 40
            and bool(re.search(r"\b(?:AYES?|YES)\b.*\b(?:NAYS?|NO)\b", cleaned, re.I | re.S))
        )

        if not has_digital_table:
            scan_queue.append((str(work_path), item, sha, roster_by_lrl))
            continue

        # Engine A: Precision pdftotext -bbox parser (with layout parser fallback per page)
        bbox_rolls = parse_digital_pdf_bbox(work_path, item, sha, match_name, parse_date_from_text, extract_bills)
        layout_pages = [p for p in txt.split("\f") if p.strip()]
        layout_by_page: dict[int, dict[str, Any]] = {}
        for pno, pg in enumerate(layout_pages, start=1):
            parsed = parse_rollcall_page(pg, pno, item, sha, match_name)
            if parsed:
                parsed.setdefault("verificationMode", "digital_printed_tally_verified" if parsed["tallyVerified"] else "quarantined_digital")
                layout_by_page[pno] = parsed

        bbox_by_page = {r["pdfPage"]: r for r in bbox_rolls}
        all_pnos = sorted(set(bbox_by_page.keys()) | set(layout_by_page.keys()))
        found_any = False
        def _is_admissible(roll_obj: dict[str, Any] | None) -> bool:
            return bool(
                roll_obj
                and not roll_obj.get("quarantined")
                and (roll_obj.get("tallyVerified") or roll_obj.get("ballotExtractionVerified"))
            )

        for pno in all_pnos:
            br = bbox_by_page.get(pno)
            lr = layout_by_page.get(pno)
            # Prefer whichever passes strict verification (bbox preferred over layout; printed-tally verified preferred)
            chosen = None
            if _is_admissible(br) and br.get("tallyVerified"):
                chosen = br
            elif _is_admissible(lr) and lr.get("tallyVerified"):
                chosen = lr
            elif _is_admissible(br):
                chosen = br
            elif _is_admissible(lr):
                chosen = lr
            else:
                chosen = br or lr
            if not chosen:
                continue
            found_any = True
            if _is_admissible(chosen):
                verified_rolls.append(chosen)
            else:
                quarantined_rolls.append(chosen)

        if not found_any:
            unparsed_digital.append(
                {
                    "fileName": item["fileName"],
                    "sourceUrl": url,
                    "sourceSha256": sha,
                    "postedOn": item.get("postedOn"),
                    "status": "digital_pdf_unparsed_layout_held",
                }
            )

    digital_verified_count = len(verified_rolls)
    print(
        f"   Engine A (digital bbox) finished: {digital_verified_count} verified digital rolls, "
        f"{len(quarantined_rolls)} quarantined digital rolls, {len(scan_queue)} scanned/OCR PDFs queued for Engine B",
        flush=True,
    )

    # Engine B: Parallel computer-vision grid-line + single-pass TSV + strict 4.5x ink-box extraction on scanned PDFs
    scanned_verified_count = 0
    scanned_quarantined_count = 0
    with concurrent.futures.ProcessPoolExecutor(max_workers=args.scan_workers) as ex:
        futs = [ex.submit(_scan_worker, job) for job in scan_queue]
        for idx, fut in enumerate(concurrent.futures.as_completed(futs), 1):
            item, sha, byte_len, rolls, held = fut.result()
            admitted_here = False
            for r in rolls:
                if (r.get("tallyVerified") or r.get("ballotExtractionVerified")) and not r.get("quarantined"):
                    verified_rolls.append(r)
                    scanned_verified_count += 1
                    admitted_here = True
                else:
                    quarantined_rolls.append(r)
                    scanned_quarantined_count += 1
            if not admitted_here:
                reasons = [h["reason"] for h in held] + [r["quarantineReason"] for r in rolls if r.get("quarantineReason")]
                scanned_pdfs_held.append(
                    {
                        "session": item["session"],
                        "fileName": item["fileName"],
                        "postedOn": item.get("postedOn"),
                        "billIdentifiers": extract_bills(item["fileName"]),
                        "sourceUrl": item["url"],
                        "sourceSha256": sha,
                        "bytes": byte_len,
                        "status": "scanned_image_pdf_held_strict_gate",
                        "auditReasons": reasons[:6],
                    }
                )
            if idx % 40 == 0 or idx == len(scan_queue):
                print(
                    f"   Engine B (scanned grid/ink) {idx}/{len(scan_queue)} PDFs | "
                    f"verified={scanned_verified_count}, quarantined={scanned_quarantined_count}, held={len(scanned_pdfs_held)}",
                    flush=True,
                )

    for tf_p in temp_files:
        try:
            tf_p.unlink()
        except OSError:
            pass

    # Apply checked-in visually audited overrides (bill IDs, amendments, outcomes, dates, handwritten totals, mismatch quarantines)
    overrides_path = OUT_PATH.parent / "mn-house-committee-rollcalls-audited-overrides.json"
    if overrides_path.exists():
        ov_map = json.loads(overrides_path.read_text(encoding="utf-8")).get("overrides") or {}
        kept_verified: list[dict[str, Any]] = []
        for r in verified_rolls:
            ov = ov_map.get(r["rollKey"])
            if ov:
                r.update(ov)
            if r.get("quarantined"):
                quarantined_rolls.append(r)
            else:
                kept_verified.append(r)
        verified_rolls = kept_verified

    # Archive order gives duplicate publications a stable primary URL regardless of worker order.
    rank = {url: i for i, url in enumerate(by_url)}
    for rolls, verified in ((verified_rolls, True), (quarantined_rolls, False)):
        rolls.sort(key=lambda row: rank[row["sourceUrl"]])
        for row in rolls:
            entry = by_url[row["sourceUrl"]]
            if not entry["meetingOn"] <= entry["postedOn"]:
                raise ValueError(f"Invalid archive chronology: {entry['url']}")
            if verified and row.get("meetingOn") not in (None, entry["meetingOn"]):
                raise ValueError(f"Resolve conflicting meeting date for {row['rollKey']}")
            row["meetingOn"] = entry["meetingOn"]
            row["committeeName"] = entry["committeeName"]
            row["ballotExtractionVerified"] = verified

    for r in verified_rolls:
        # Re-validate ballots, identities, printed tallies, and bill IDs AFTER overrides
        counted_ayes = sum(1 for b in r["ballots"] if b.get("choice") == "yea")
        counted_nays = sum(1 for b in r["ballots"] if b.get("choice") == "nay")
        counted_abstain = sum(1 for b in r["ballots"] if b.get("choice") == "abstain")
        counted_absent = sum(1 for b in r["ballots"] if b.get("choice") == "absent")
        r["countedTally"] = {
            "ayes": counted_ayes,
            "nays": counted_nays,
            "abstain": counted_abstain,
            "absent": counted_absent,
        }
        if r.get("tallyVerified") is True:
            pt = r.get("printedTally") or {}
            if pt.get("ayes") != counted_ayes or pt.get("nays") != counted_nays:
                raise RuntimeError(
                    f"TALLY RECONCILIATION ERROR after overrides on {r['rollKey']}: "
                    f"printed={pt} vs counted={r['countedTally']}"
                )
        uncertain = set(r.get("uncertainBillCandidates") or [])
        confirmed_bills = list(dict.fromkeys(r.get("billIdentifiers") or []))
        overlap = [b for b in confirmed_bills if b in uncertain]
        if overlap or len(confirmed_bills) > 1 or (confirmed_bills and r.get("billAssociationHeldReason")):
            raise RuntimeError(
                f"BILL ID ERROR after overrides on {r['rollKey']}: unsupported bill association {confirmed_bills}, uncertain {uncertain}"
            )
        r["billIdentifiers"] = confirmed_bills
        voters = {b["lrlId"] for b in r["ballots"]}
        if not voters or len(voters) != len(r["ballots"]) or sum(r["countedTally"].values()) != len(voters):
            raise ValueError(f"Empty, duplicate or unsupported ballot on {r['rollKey']}")
        for b in r["ballots"]:
            if b["lrlId"] not in roster_by_lrl:
                raise RuntimeError(f"IDENTITY ERROR: ballot lrlId {b['lrlId']} not in official 94th House LRL roster")

    dedup_verified: dict[str, dict] = {}
    for r in verified_rolls:
        rk = r["rollKey"]
        if rk not in dedup_verified:
            dedup_verified[rk] = r
    verified_rolls = list(dedup_verified.values())

    dedup_quarantined: dict[str, dict] = {}
    for q in quarantined_rolls:
        rk = q["rollKey"]
        if rk not in dedup_quarantined:
            dedup_quarantined[rk] = q
    quarantined_rolls = list(dedup_quarantined.values())

    if dedup_verified.keys() & dedup_quarantined.keys():
        raise ValueError("Conflicting dispositions for the same PDF page")
    verified_rolls.sort(key=lambda r: (r["postedOn"] or "", r["meetingOn"] or "", r["rollKey"]))
    quarantined_rolls.sort(key=lambda r: (r["postedOn"] or "", r["rollKey"]))
    scanned_pdfs_held.sort(key=lambda r: (r["postedOn"] or "", r["sourceUrl"]))

    total_verified_ballots = sum(len(r["ballots"]) for r in verified_rolls)
    distinct_members = len({b["lrlId"] for r in verified_rolls for b in r["ballots"]})
    distinct_bills = sorted({b for r in verified_rolls for b in r["billIdentifiers"]})
    verified_with_bills = sum(1 for r in verified_rolls if r["billIdentifiers"])
    verified_with_held_bill = sum(1 for r in verified_rolls if r.get("billAssociationHeldReason"))
    printed_tally_reconciled = sum(1 for r in verified_rolls if r.get("tallyVerified") is True)
    extraction_only_count = sum(1 for r in verified_rolls if r.get("tallyVerified") is not True)
    verified_by_mode: dict[str, int] = {}
    for r in verified_rolls:
        mode = r.get("verificationMode", "digital_printed_tally_verified")
        verified_by_mode[mode] = verified_by_mode.get(mode, 0) + 1

    detected_tesseract_version = "unknown"
    try:
        tv = subprocess.run(["tesseract", "--version"], capture_output=True, text=True, check=False)
        first_line = (tv.stdout or tv.stderr or "").splitlines()[0] if (tv.stdout or tv.stderr) else ""
        m_tv = re.search(r"(\d+\.\d+(?:\.\d+)?)", first_line)
        if m_tv:
            detected_tesseract_version = m_tv.group(1)
    except OSError:
        pass

    payload = {
        "schemaVersion": "mn-stage1-house-committee-rollcalls-v2",
        "jurisdiction": "us-mn",
        "session": "2025-2026",
        "collectedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "rosterSources": roster_meta,
        "summary": {
            "totalArchiveRollCallPdfs": len(items),
            "verifiedNamedRolls": len(verified_rolls),
            "printedTallyReconciledRolls": printed_tally_reconciled,
            "extractionOnlyNoPrintedTotalsRolls": extraction_only_count,
            "verifiedRollsByMode": verified_by_mode,
            "verifiedRollsWithBillIds": verified_with_bills,
            "verifiedRollsWithHeldBillAssociation": verified_with_held_bill,
            "proceduralNonBillRolls": sum(r.get("motionKind") == "procedural_non_bill" for r in verified_rolls),
            "billIdOmittedOnOriginalSheetRolls": sum(bool(r.get("billIdOmittedOnOriginalSheet")) for r in verified_rolls),
            "verifiedMemberBallots": total_verified_ballots,
            "distinctHouseMembersLinked": distinct_members,
            "distinctBillsLinked": len(distinct_bills),
            "quarantinedRolls": len(quarantined_rolls),
            "quarantinedDigitalRolls": sum(1 for q in quarantined_rolls if q.get("verificationMode") == "quarantined_digital"),
            "unparsedDigitalPdfsHeld": len(unparsed_digital),
            "scannedImagePdfsHeld": len(scanned_pdfs_held),
            "ocrAuditSummary": {
                "scannedPdfsAudited": len(scan_queue),
                "scannedRollsStrictlyVerified": sum(n for mode, n in verified_by_mode.items() if mode.startswith("scanned_")),
                "scannedRollsQuarantined": sum(q.get("verificationMode") != "quarantined_digital" for q in quarantined_rolls),
                "scannedPdfsRemainingHeld": len(scanned_pdfs_held),
                "engine": f"pil-grid-ink-4.5x + tesseract-{detected_tesseract_version}",
                "tesseractVersion": detected_tesseract_version,
                "verdict": "strict_grid_ink_extraction_applied_remaining_sheets_explicitly_held",
            },
        },
        "verifiedRolls": verified_rolls,
        "quarantinedRolls": quarantined_rolls,
        "unparsedDigitalPdfsHeld": unparsed_digital,
        "scannedImagePdfsHeld": scanned_pdfs_held,
    }
    OUT_PATH.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print("DONE:", json.dumps(payload["summary"], indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
