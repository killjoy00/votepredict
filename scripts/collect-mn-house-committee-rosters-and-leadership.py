#!/usr/bin/env python3
"""
Collect and verify Minnesota House committee rosters, chairs, committee leadership,
and chamber leadership roles for 2021-2026 (92nd, 93rd, 94th sessions) plus 2027-2028 (95th).

Official sources:
  - Committee rosters: Official Minnesota House Public Information Services `comroster.pdf`
    (live for 95th; Wayback Machine archived official captures for 92nd, 93rd, 94th).
  - Chamber leadership: Official Minnesota House `/members/leadership` pages
    (live/Wayback captures for 92nd, 93rd, 94th).
  - Legislator identities: Official Minnesota Legislative Reference Library (LRL)
    session-scoped House rosters (`lrl.mn.gov/legdb/results?body=House&...&sess={92,93,94,95}`).
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import html
import json
import re
import subprocess
import time
import unicodedata
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

USER_AGENT = "VotePredict-MN-Stage1-Collector/1.0 (+https://github.com/killjoy00/votepredict)"
NS = {"x": "http://www.w3.org/1999/xhtml"}

SESSIONS: list[dict[str, Any]] = [
    {
        "legislature": 92,
        "sessionSlug": "2021-2022",
        "comrosterUrl": "https://web.archive.org/web/20220310090942id_/https://www.house.leg.state.mn.us/hinfo/leginfo/comroster.pdf",
        "comrosterCanonicalUrl": "https://www.house.leg.state.mn.us/hinfo/leginfo/comroster.pdf",
        "comrosterCache": "92_2021_2022.pdf",
        "leadershipUrl": "https://web.archive.org/web/20220310091034id_/https://www.house.leg.state.mn.us/members/leadership",
        "leadershipCanonicalUrl": "https://www.house.leg.state.mn.us/members/leadership",
        "leadershipCache": "lead_92_2021_2022.html",
        "lrlRosterUrl": "https://www.lrl.mn.gov/legdb/results?body=House&gender=&q=&search=session&sess=92",
        "lrlRosterCache": "lrl_house_sess_92.html",
        "format": "classic_members_count",
        "colBounds": [(0, 210), (210, 390), (390, 999)],
    },
    {
        "legislature": 93,
        "sessionSlug": "2023-2024",
        "comrosterUrl": "https://web.archive.org/web/20240511120346id_/https://www.house.mn.gov/hinfo/leginfo/comroster.pdf",
        "comrosterCanonicalUrl": "https://www.house.mn.gov/hinfo/leginfo/comroster.pdf",
        "comrosterCache": "93_2023_2024.pdf",
        "leadershipUrl": "https://web.archive.org/web/20240511120345id_/https://www.house.mn.gov/members/leadership",
        "leadershipCanonicalUrl": "https://www.house.mn.gov/members/leadership",
        "leadershipCache": "lead_93_2023_2024.html",
        "lrlRosterUrl": "https://www.lrl.mn.gov/legdb/results?body=House&gender=&q=&search=session&sess=93",
        "lrlRosterCache": "lrl_house_sess_93.html",
        "format": "classic_members_count",
        "colBounds": [(0, 210), (210, 390), (390, 999)],
    },
    {
        "legislature": 94,
        "sessionSlug": "2025-2026",
        "comrosterUrl": "https://web.archive.org/web/20260702033832id_/https://www.house.mn.gov/hinfo/leginfo/comroster.pdf",
        "comrosterCanonicalUrl": "https://www.house.mn.gov/hinfo/leginfo/comroster.pdf",
        "comrosterCache": "94_2025_2026.pdf",
        "leadershipUrl": "https://web.archive.org/web/20260403110155id_/https://www.house.mn.gov/members/leadership",
        "leadershipCanonicalUrl": "https://www.house.mn.gov/members/leadership",
        "leadershipCache": "lead_94_2025_2026_wb.html",
        "lrlRosterUrl": "https://www.lrl.mn.gov/legdb/results?body=House&gender=&q=&search=session&sess=94",
        "lrlRosterCache": "lrl_house_sess_94.html",
        "format": "classic_members_count",
        "colBounds": [(0, 210), (210, 390), (390, 999)],
    },
    {
        "legislature": 95,
        "sessionSlug": "2027-2028",
        "comrosterUrl": "https://www.house.mn.gov/hinfo/leginfo/comroster.pdf",
        "comrosterCanonicalUrl": "https://www.house.mn.gov/hinfo/leginfo/comroster.pdf",
        "comrosterCache": "95_2027_2028.pdf",
        "leadershipUrl": None,
        "leadershipCanonicalUrl": None,
        "leadershipCache": None,
        "lrlRosterUrl": "https://www.lrl.mn.gov/legdb/results?body=House&gender=&q=&search=session&sess=95",
        "lrlRosterCache": "lrl_house_sess_95.html",
        "format": "compact_2027",
        "colBounds": [(0, 200), (200, 395), (395, 999)],
    },
]

ROLE_PREFIXES = [
    ("Co-Chair:", "co_chair"),
    ("Chair:", "chair"),
    ("Co-Vice Chair:", "co_vice_chair"),
    ("Vice Chair:", "vice_chair"),
    ("Co-Republican Lead:", "minority_lead"),
    ("Republican Lead:", "minority_lead"),
    ("GOP Lead:", "minority_lead"),
    ("DFL Lead:", "minority_lead"),
    ("alternate:", "alternate"),
    ("Alternate:", "alternate"),
]

# Known historical House name disambiguations (normalized keys, verified against session-scoped LRL roster)
MANUAL_NAME_HINTS: dict[tuple[int, str], str] = {
    (92, "anderson"): "15301",     # Paul H. Anderson (LRL 15301)
    (92, "lee"): "15468",          # Fue Lee (LRL 15468)
    (92, "o'neill"): "15409",      # Marion O'Neill -> Marion Rarick (LRL 15409)
    (93, "anderson, p e"): "15610",  # Patricia (Patti) Anderson (LRL 15610)
    (93, "anderson, p h"): "15301",  # Paul H. Anderson (LRL 15301)
    (93, "anderson, patti"): "15610",
    (93, "anderson, paul"): "15301",
    (94, "anderson, p e"): "15610",
    (94, "anderson, p h"): "15301",
    (95, "anderson"): "15301",
}


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = s.replace("’", "'").replace("‘", "'").replace("–", "-").replace("—", "-")
    s = re.sub(r"[^a-z0-9\s,'\-]", " ", s.lower())
    return re.sub(r"\s+", " ", s).strip()


def fetch_cached(url: str, cache_path: Path) -> bytes:
    if cache_path.exists() and cache_path.stat().st_size > 100:
        return cache_path.read_bytes()
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=45) as resp:
                raw = resp.read()
            cache_path.write_bytes(raw)
            return raw
        except Exception:
            if attempt == 3:
                raise
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"Failed to fetch {url}")


def parse_lrl_house_roster(raw_html: bytes) -> list[dict[str, Any]]:
    decoded = html.unescape(raw_html.decode("utf-8", "replace"))
    rows = re.findall(r'<tr[^>]*>.*?fulldetail(?:\.aspx)?\?id=(\d+)["\'][^>]*>(.*?)</a>(.*?)</tr>', decoded, re.I | re.S)
    members: list[dict[str, Any]] = []
    seen = set()
    for lrl_id, raw_name, rest in rows:
        if lrl_id in seen:
            continue
        seen.add(lrl_id)
        name = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", raw_name)).strip()
        rest_txt = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", rest)).strip()
        # Extract last, first
        parts = [p.strip() for p in name.split(",", 1)]
        last = parts[0]
        first = parts[1] if len(parts) > 1 else ""
        members.append({
            "lrlId": lrl_id,
            "lrlDisplayName": name,
            "lastName": last,
            "firstName": first,
            "serviceSummary": rest_txt[:200],
        })
    return members


def build_mn_matcher(legislature: int, roster: list[dict[str, Any]]):
    by_id = {m["lrlId"]: m for m in roster}
    by_last: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for m in roster:
        ln = norm(m["lastName"])
        by_last[ln].append(m)
        # Also index last token of compound/hyphenated surname (e.g., "Neu Brindley" -> "neu brindley", "Kotyza-Witthuhn")
        toks = ln.replace("-", " ").split()
        if len(toks) >= 2:
            by_last[toks[-1]].append(m)

    def match(raw_token: str) -> dict[str, Any] | None:
        # Strip party suffix (-DFL, -R, -I, (DFL), (GOP)) and footnote stars
        cleaned = re.sub(r"\*+$", "", raw_token.strip()).strip()
        cleaned = re.sub(r"\s*\((?:DFL|GOP|R|I)\)\s*$", "", cleaned, flags=re.I).strip()
        cleaned = re.sub(r"-(?:DFL|R|GOP|I)\s*$", "", cleaned, flags=re.I).strip()
        cleaned = re.sub(r"\*+$", "", cleaned).strip()
        n = norm(cleaned)
        if not n:
            return None

        # Check explicit manual hint ONLY if that member is actually in this session's LRL roster!
        hint_id = MANUAL_NAME_HINTS.get((legislature, n))
        if hint_id and hint_id in by_id:
            return by_id[hint_id]

        # Split "Last, First/Initials"
        if "," in n:
            last_part, first_part = [p.strip() for p in n.split(",", 1)]
            cands = by_last.get(last_part, [])
            if not cands:
                # Try matching normalized lastName prefix
                cands = [m for m in roster if norm(m["lastName"]) == last_part or norm(m["lastName"]).startswith(last_part)]
            if len(cands) == 1:
                return cands[0]
            if len(cands) > 1 and first_part:
                fp_toks = [t.strip(".") for t in first_part.replace(".", " ").split() if t.strip(".")]
                # Match initials / prefixes against firstName tokens
                exact_hits = []
                for m in cands:
                    fn_toks = norm(m["firstName"]).replace(".", " ").split()
                    if not fn_toks:
                        continue
                    if len(fp_toks) == 1:
                        if fn_toks[0].startswith(fp_toks[0]):
                            exact_hits.append(m)
                    else:
                        # e.g., "p h" -> Paul H. (or "p e" -> Patti)
                        if fn_toks[0].startswith(fp_toks[0]) and len(fn_toks) >= 2 and fn_toks[1].startswith(fp_toks[1]):
                            exact_hits.append(m)
                if len(exact_hits) == 1:
                    return exact_hits[0]
                # Fallback: match against full display name initials
                if len(fp_toks) >= 1:
                    hits2 = [m for m in cands if norm(m["firstName"]).startswith(fp_toks[0])]
                    if len(hits2) == 1:
                        return hits2[0]
            return None

        # Surname-only lookup
        cands = by_last.get(n, [])
        if len(cands) == 1:
            return cands[0]
        # Handle "Neu" -> "Neu Brindley", "Vang Her" -> "Her, Kaohly Vang", "Hansen" -> "Hansen, Rick"
        prefix_hits = [m for m in roster if norm(m["lastName"]).startswith(n + " ") or norm(m["lastName"]).endswith(" " + n)]
        if len(prefix_hits) == 1:
            return prefix_hits[0]
        # Check if token is in full displayName
        full_hits = [m for m in roster if n in norm(m["lrlDisplayName"])]
        if len(full_hits) == 1:
            return full_hits[0]
        return None

    return match


def extract_column_lines(pdf_path: Path, col_bounds: list[tuple[float, float]]) -> list[dict[str, Any]]:
    xml_txt = subprocess.check_output(["pdftotext", "-bbox-layout", str(pdf_path), "-"], text=True, stderr=subprocess.DEVNULL)
    root = ET.fromstring(xml_txt)
    out: list[dict[str, Any]] = []
    for p_idx, page in enumerate(root.findall(".//x:page", NS), 1):
        words = [
            (float(w.attrib["xMin"]), float(w.attrib["yMin"]), float(w.attrib["xMax"]), float(w.attrib["yMax"]), w.text or "")
            for w in page.findall(".//x:word", NS)
        ]
        for col_idx, (lo, hi) in enumerate(col_bounds):
            cw = [w for w in words if lo <= w[0] < hi]
            cw.sort(key=lambda w: (w[1], w[0]))
            lines: list[list[tuple[float, float, float, float, str]]] = []
            for w in cw:
                if lines and abs(w[1] - lines[-1][0][1]) <= 3.5:
                    lines[-1].append(w)
                else:
                    lines.append([w])
            for ln in lines:
                ln.sort(key=lambda w: w[0])
                segs = [[ln[0]]]
                for w in ln[1:]:
                    if w[0] - segs[-1][-1][2] > 14.0:
                        segs.append([w])
                    else:
                        segs[-1].append(w)
                seg_strs = [" ".join(x[4] for x in s).strip() for s in segs]
                seg_xs = [s[0][0] for s in segs]
                out.append({
                    "page": p_idx,
                    "col": col_idx,
                    "x": ln[0][0],
                    "y": ln[0][1],
                    "segs": seg_strs,
                    "segXs": seg_xs,
                    "text": " ".join(seg_strs).strip(),
                })
    return out


def parse_party_suffix(tok: str) -> tuple[str, str | None, bool]:
    ex_off = tok.endswith("**")
    t = re.sub(r"\*+$", "", tok.strip()).strip()
    m = re.search(r"\((DFL|GOP|R|I)\)$", t, re.I)
    if m:
        party = "R" if m.group(1).upper() == "GOP" else m.group(1).upper()
        return t[:m.start()].strip(), party, ex_off
    m = re.search(r"-(DFL|R|GOP|I)$", t, re.I)
    if m:
        party = "R" if m.group(1).upper() == "GOP" else m.group(1).upper()
        return t[:m.start()].strip(), party, ex_off
    return t, None, ex_off


def is_banner_or_footer(text: str, page: int, y: float) -> bool:
    if page == 1 and y < 145:
        return True
    if re.search(
        r"MINNESOTA HOUSE OF REPRESENTATIVES|PUBLIC INFORMATION SERVICES|175 STATE OFFICE BUILDING|"
        r"MARTIN LUTHER KING|ST\. PAUL, MINNESOTA|651-296-2146|Updated\s+\d+/\d+/\d+|"
        r"Committee Information|\*Room assignments|\*\s*All hearing rooms|in the State Capitol|"
        r"All area codes are|Non-voting member|subject to change|Committee Rosters|Page \d+|^\d+$|"
        r"Assignments as of|\*Rooms in State|\*Rooms$",
        text,
        re.I,
    ):
        return True
    return False


def split_member_segments(segs: list[str]) -> list[str]:
    out: list[str] = []
    for seg in segs:
        found = re.findall(r"[A-Za-zÁÉÍÓÚÑáéíóúñ’'\-\.,\s]+?-(?:DFL|R|I)\*{0,2}(?=\s|$)", seg)
        if len(found) >= 2 and "".join(f.strip() for f in found).replace(" ", "") == seg.replace(" ", ""):
            out.extend(f.strip() for f in found)
        else:
            out.append(seg)
    return out


def parse_classic_comroster(pdf_path: Path, col_bounds: list[tuple[float, float]]) -> tuple[str | None, list[dict[str, Any]]]:
    full_txt = subprocess.check_output(["pdftotext", "-layout", str(pdf_path), "-"], text=True, stderr=subprocess.DEVNULL)
    upd_m = re.search(r"Updated\s+(\d{1,2}/\d{1,2}/\d{2,4})", full_txt, re.I)
    updated_date = None
    if upd_m:
        m, d, yr = upd_m.group(1).split("/")
        yr_i = int(yr) + (2000 if len(yr) == 2 else 0)
        updated_date = f"{yr_i:04d}-{int(m):02d}-{int(d):02d}"

    lines = extract_column_lines(pdf_path, col_bounds)
    member_anchors = [i for i, ln in enumerate(lines) if re.match(r"^Members:\s*\d+", ln["text"])]
    committees: list[dict[str, Any]] = []

    for idx_pos, anchor_i in enumerate(member_anchors):
        next_anchor = member_anchors[idx_pos + 1] if idx_pos + 1 < len(member_anchors) else len(lines)
        m_cnt = re.match(r"^Members:\s*(\d+)", lines[anchor_i]["text"])
        printed_count = int(m_cnt.group(1)) if m_cnt else 0

        meta_lines: list[str] = []
        j = anchor_i - 1
        while j >= 0:
            t = lines[j]["text"]
            if is_banner_or_footer(t, lines[j]["page"], lines[j]["y"]):
                break
            if re.search(r"\.{4,}\d{3}-\d{4}", t) and not re.search(r"State Office Building|Room|Capitol|Centennial|Basement", t, re.I):
                break
            if t.startswith("Staff") or t.startswith("Committee Administrator") or t.startswith("Committee Legislative") or t.startswith("Co-Committee") or (t.startswith("Division ") and "Administrator" in t):
                break
            if re.match(r"^(?:Chair|Co-Chair|Vice Chair|Co-Vice Chair|Co-Republican Lead|Republican Lead|GOP Lead|DFL Lead|alternate):", t, re.I):
                break
            if any(re.search(r"-(?:DFL|R|I)\*{0,2}$", seg) for seg in lines[j]["segs"]):
                break
            meta_lines.append(t)
            j -= 1
        meta_lines.reverse()

        name_parts: list[str] = []
        meets_parts: list[str] = []
        in_meta = False
        for ml in meta_lines:
            if re.match(r"^\d+\s+State Office Building|^Meets:|^Room\s|^Basement\s|^Capitol\s|^Call of the Chair|^in Room\s|^in Basement\s|^Centennial\s|^p\.m\.$|^a\.m\.$", ml, re.I):
                in_meta = True
                meets_parts.append(ml)
            elif not in_meta:
                if not re.match(r"^Committee$|^202\d(?:-202\d)?$|^Information$", ml):
                    name_parts.append(ml)
            else:
                meets_parts.append(ml)
        committee_name = re.sub(r"\s+", " ", " ".join(name_parts)).strip()
        committee_name = re.sub(r"\s+in\s+\d+\s+State Office Building.*$", "", committee_name, flags=re.I).strip()
        committee_name = re.sub(r"^in\s+", "", committee_name).strip()

        officers: list[dict[str, Any]] = []
        regulars: list[dict[str, Any]] = []
        in_ex_officio = False
        k = anchor_i + 1
        while k < next_anchor:
            ln = lines[k]
            t = ln["text"]
            if is_banner_or_footer(t, ln["page"], ln["y"]):
                k += 1
                continue
            if re.match(r"^Staff\b|^Committee Administrator|^Co-Committee Administrator|^Legislative Assistant|^Division Administrator", t):
                break
            matched_role = None
            for pref, role_code in ROLE_PREFIXES:
                if t.startswith(pref):
                    matched_role = (pref, role_code, t[len(pref):].strip())
                    break
            if matched_role:
                pref, role_code, raw_val = matched_role
                name_clean, party, ex_off = parse_party_suffix(raw_val)
                is_vac = name_clean.lower() == "vacant"
                officers.append({
                    "printedName": name_clean,
                    "party": party,
                    "role": "vacant_seat" if is_vac else role_code,
                    "roleLabel": pref.rstrip(":"),
                    "exOfficio": ex_off,
                    "vacant": is_vac,
                })
                k += 1
                continue
            segs = split_member_segments(ln["segs"])
            if not any(re.search(r"-(?:DFL|R|I)\*{0,2}$", s) or s.lower() in ("ex-officio", "ex officio", "vacant") for s in segs):
                if any(re.match(r"^Meets:|^\d+\s+State Office Building", lines[m]["text"]) for m in range(k, min(k + 5, next_anchor))):
                    break
                k += 1
                continue
            for seg in segs:
                if seg.lower() in ("ex-officio", "ex officio"):
                    in_ex_officio = True
                    continue
                if seg.lower() == "vacant" or re.match(r"^vacant-(?:dfl|r|i)$", seg, re.I):
                    name_clean, party, ex_off = parse_party_suffix(seg)
                    regulars.append({
                        "printedName": "Vacant",
                        "party": party,
                        "role": "vacant_seat",
                        "roleLabel": "Vacant",
                        "exOfficio": False,
                        "vacant": True,
                    })
                    continue
                if re.search(r"-(?:DFL|R|I)\*{0,2}$", seg):
                    name_clean, party, ex_off = parse_party_suffix(seg)
                    regulars.append({
                        "printedName": name_clean,
                        "party": party,
                        "role": "ex_officio" if (ex_off or in_ex_officio) else "member",
                        "roleLabel": "Ex-Officio" if (ex_off or in_ex_officio) else "Member",
                        "exOfficio": ex_off or in_ex_officio,
                    })
                    if ex_off:
                        in_ex_officio = False
            k += 1

        committees.append({
            "committeeName": committee_name,
            "meetingSchedule": " ".join(meets_parts).strip() or None,
            "printedMemberCount": printed_count,
            "members": officers + regulars,
        })

    return updated_date, committees


def parse_compact_2027_comroster(pdf_path: Path, col_bounds: list[tuple[float, float]]) -> tuple[str | None, list[dict[str, Any]]]:
    lines = extract_column_lines(pdf_path, col_bounds)
    chair_anchors = [i for i, ln in enumerate(lines) if ln["text"].startswith("Chair:")]
    committees: list[dict[str, Any]] = []

    for idx_pos, anchor_i in enumerate(chair_anchors):
        next_anchor = chair_anchors[idx_pos + 1] if idx_pos + 1 < len(chair_anchors) else len(lines)
        # Walk backward 1-3 lines for committee title (stop at member `(DFL)`/`(GOP)` or banner)
        name_parts: list[str] = []
        j = anchor_i - 1
        while j >= 0 and len(name_parts) < 4:
            t = lines[j]["text"]
            if lines[j]["page"] == 1 and lines[j]["y"] < 90:
                break
            if re.search(r"\((?:DFL|GOP|R|I)\)$|^Minnesota$|^House of Representatives$|^2027-2028$|^Committee Rosters$", t):
                break
            if any(t.startswith(p) for p, _ in ROLE_PREFIXES):
                break
            name_parts.append(t)
            j -= 1
        name_parts.reverse()
        committee_name = re.sub(r"\s+", " ", " ".join(name_parts)).strip()

        members: list[dict[str, Any]] = []
        k = anchor_i
        while k < next_anchor:
            t = lines[k]["text"]
            matched_role = None
            for pref, role_code in ROLE_PREFIXES:
                if t.startswith(pref):
                    matched_role = (pref, role_code, t[len(pref):].strip())
                    break
            if matched_role:
                pref, role_code, raw_val = matched_role
                name_clean, party, ex_off = parse_party_suffix(raw_val)
                members.append({
                    "printedName": name_clean,
                    "party": party,
                    "role": role_code,
                    "roleLabel": pref.rstrip(":"),
                    "exOfficio": ex_off,
                })
                k += 1
                continue
            if re.search(r"\((?:DFL|GOP|R|I)\)$", t):
                name_clean, party, ex_off = parse_party_suffix(t)
                members.append({
                    "printedName": name_clean,
                    "party": party,
                    "role": "member",
                    "roleLabel": "Member",
                    "exOfficio": ex_off,
                })
                k += 1
                continue
            # Stop if we hit next committee's title right before next_anchor
            if next_anchor - k <= 4:
                break
            k += 1

        committees.append({
            "committeeName": committee_name,
            "meetingSchedule": None,
            "printedMemberCount": None,
            "members": members,
        })

    return None, committees


def parse_leadership_html(raw_html: bytes) -> list[dict[str, Any]]:
    decoded = html.unescape(raw_html.decode("utf-8", "replace"))
    leaders: list[dict[str, Any]] = []
    # Match each leadership card row
    pattern = re.compile(
        r'<div class="col-4 col-md-4[^"]*">\s*<b>([^<]+)</b>\s*<a[^>]*href="/members/profile/(\d+)"[^>]*>([^<]+)</a>\s*</div>\s*'
        r'<div class="col-2 col-md-1[^"]*">([^<]+)</div>\s*'
        r'<div class="col-1[^"]*">([^<]+)</div>',
        re.I | re.S,
    )
    for m in pattern.finditer(decoded):
        role = re.sub(r"\s+", " ", m.group(1)).strip()
        lrl_id = m.group(2).strip()
        name = re.sub(r"\s+", " ", m.group(3)).strip()
        party = re.sub(r"\s+", " ", m.group(4)).strip()
        district = re.sub(r"\s+", " ", m.group(5)).strip()
        leaders.append({
            "role": role,
            "lrlId": lrl_id,
            "fullName": name,
            "party": party,
            "district": district,
        })
    return leaders


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache-dir", default="/tmp/stage1/mn_rosters")
    parser.add_argument("--out-data", default="data/evidence/mn-house-committee-rosters-and-leadership-2021-2028-20261230.json")
    parser.add_argument("--out-manifest", default="data/evidence/mn-house-committee-rosters-and-leadership-manifest-20261230.json")
    args = parser.parse_args()

    cache_dir = Path(args.cache_dir)
    repo_root = Path.cwd()
    fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    session_outputs: list[dict[str, Any]] = []
    unresolved_all: list[tuple[int, str, str]] = []
    count_mismatches: list[tuple[int, str, int, int]] = []
    total_committees = 0
    total_assignments = 0
    total_leaders = 0

    for cfg in SESSIONS:
        leg = cfg["legislature"]
        lrl_raw = fetch_cached(cfg["lrlRosterUrl"], cache_dir / cfg["lrlRosterCache"])
        lrl_sha = hashlib.sha256(lrl_raw).hexdigest()
        lrl_roster = parse_lrl_house_roster(lrl_raw)
        matcher = build_mn_matcher(leg, lrl_roster)
        lrl_by_id = {m["lrlId"]: m for m in lrl_roster}

        pdf_path = cache_dir / cfg["comrosterCache"]
        pdf_raw = fetch_cached(cfg["comrosterUrl"], pdf_path)
        pdf_sha = hashlib.sha256(pdf_raw).hexdigest()

        if cfg["format"] == "classic_members_count":
            updated_on, committees = parse_classic_comroster(pdf_path, cfg["colBounds"])
        else:
            updated_on, committees = parse_compact_2027_comroster(pdf_path, cfg["colBounds"])

        # Resolve every committee member to exact session-scoped LRL ID
        for c in committees:
            resolved_members = []
            for mem in c["members"]:
                if mem.get("vacant"):
                    resolved_members.append({
                        **mem,
                        "lrlId": None,
                        "lrlDisplayName": None,
                    })
                    continue
                m_obj = matcher(mem["printedName"])
                if not m_obj:
                    unresolved_all.append((leg, c["committeeName"], mem["printedName"]))
                resolved_members.append({
                    **mem,
                    "lrlId": m_obj["lrlId"] if m_obj else None,
                    "lrlDisplayName": m_obj["lrlDisplayName"] if m_obj else None,
                })
            c["members"] = resolved_members
            non_ex_count = sum(1 for x in resolved_members if not x["exOfficio"])
            all_count = len(resolved_members)
            if c["printedMemberCount"] is not None:
                c["countMatchesPrinted"] = (all_count == c["printedMemberCount"] or non_ex_count == c["printedMemberCount"])
                if not c["countMatchesPrinted"]:
                    count_mismatches.append((leg, c["committeeName"], c["printedMemberCount"], all_count))
            else:
                c["countMatchesPrinted"] = None
            total_assignments += len(resolved_members)
        total_committees += len(committees)

        # Parse chamber leadership if available for this session
        leadership_records: list[dict[str, Any]] = []
        leadership_source = None
        if cfg["leadershipUrl"] and cfg["leadershipCache"]:
            lead_raw = fetch_cached(cfg["leadershipUrl"], cache_dir / cfg["leadershipCache"])
            lead_sha = hashlib.sha256(lead_raw).hexdigest()
            leadership_records = parse_leadership_html(lead_raw)
            for lr in leadership_records:
                m_obj = lrl_by_id.get(lr["lrlId"])
                lr["verifiedInSessionLrlRoster"] = m_obj is not None
                lr["lrlDisplayName"] = m_obj["lrlDisplayName"] if m_obj else None
            total_leaders += len(leadership_records)
            leadership_source = {
                "url": cfg["leadershipUrl"],
                "canonicalUrl": cfg["leadershipCanonicalUrl"],
                "sha256": lead_sha,
                "bytes": len(lead_raw),
                "fetchedAtUtc": fetched_at,
            }

        session_outputs.append({
            "legislature": leg,
            "sessionSlug": cfg["sessionSlug"],
            "chamber": "house",
            "sources": {
                "comrosterPdf": {
                    "url": cfg["comrosterUrl"],
                    "canonicalUrl": cfg["comrosterCanonicalUrl"],
                    "sha256": pdf_sha,
                    "bytes": len(pdf_raw),
                    "publishedOn": updated_on,
                    "fetchedAtUtc": fetched_at,
                },
                "lrlHouseRoster": {
                    "url": cfg["lrlRosterUrl"],
                    "sha256": lrl_sha,
                    "bytes": len(lrl_raw),
                    "memberCount": len(lrl_roster),
                    "fetchedAtUtc": fetched_at,
                },
                "chamberLeadership": leadership_source,
            },
            "committeeCount": len(committees),
            "assignmentCount": sum(len(c["members"]) for c in committees),
            "chamberLeadershipCount": len(leadership_records),
            "chamberLeadership": leadership_records,
            "committees": committees,
        })

    print(f"Parsed {total_committees} committees, {total_assignments} assignments, {total_leaders} chamber leaders across 4 sessions.")
    print(f"Unresolved member names ({len(unresolved_all)}):", unresolved_all[:25])
    print(f"Count mismatches ({len(count_mismatches)}):", count_mismatches[:25])

    out_data = repo_root / args.out_data
    payload = {
        "schemaVersion": "mn-house-committee-rosters-and-leadership-v1",
        "collectedAtUtc": fetched_at,
        "sessions": session_outputs,
    }
    out_data.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n")

    manifest = {
        "schemaVersion": "mn-house-committee-rosters-and-leadership-manifest-v1",
        "generatedAtUtc": fetched_at,
        "dataFile": args.out_data,
        "dataFileSha256": hashlib.sha256(out_data.read_bytes()).hexdigest(),
        "dataFileBytes": out_data.stat().st_size,
        "summary": {
            "sessionsCovered": [s["sessionSlug"] for s in session_outputs],
            "totalCommittees": total_committees,
            "totalCommitteeAssignments": total_assignments,
            "totalChamberLeadershipRoles": total_leaders,
            "unresolvedMemberNames": len(unresolved_all),
            "committeeCountMismatches": len(count_mismatches),
            "bySession": {
                s["sessionSlug"]: {
                    "legislature": s["legislature"],
                    "committees": s["committeeCount"],
                    "assignments": s["assignmentCount"],
                    "chamberLeaders": s["chamberLeadershipCount"],
                    "publishedOn": s["sources"]["comrosterPdf"]["publishedOn"],
                }
                for s in session_outputs
            },
        },
        "gapClassification": {
            "committeeRosters2021to2026": "collected",
            "committeeRosters2027to2028": "collected",
            "chamberLeadership2021to2026": "collected",
            "chamberLeadership2027to2028": "published_not_yet_collected",
        },
    }
    (repo_root / args.out_manifest).write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    main()
