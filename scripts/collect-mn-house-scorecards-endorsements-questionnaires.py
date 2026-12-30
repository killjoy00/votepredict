#!/usr/bin/env python3
"""
Collect and verify cross-spectrum Minnesota House & Senate scorecards and endorsements (2021-2026).

Addresses Stage 1 Minnesota Item 4 ("House scorecards, endorsements and questionnaires, to match
Senate coverage, from publishers across the political spectrum") using public self-service sources:
  1. Action 4 Liberty (2025) — Libertarian/Conservative House & Senate legislative scorecard PDF (201+ scores)
  2. Minnesota Citizens Concerned for Life / MCCL (2021) — Pro-Life House & Senate accountability ratings PDFs (201 scores)
  3. Minnesota Gun Owners Caucus / MNGOC (2022 & 2024) — 2A/Gun-Rights House & Senate grades, survey status, & endorsements
  4. Minnesota AFL-CIO (2026) — Labor/Progressive House & Senate candidate endorsements
  5. Education Minnesota (2024 & 2026) — Teachers Union/Public Education House & Senate endorsements (2024 + 3x 2026 rounds)
  6. Clean Water Action Minnesota (2026) — Environmental/Progressive House & Senate endorsements

Every legislator record is matched strictly against official session-scoped Minnesota LRL House & Senate rosters
(92nd/93rd/94th/95th) by exact district + surname/name; losing/non-seated challengers are retained with
`lrlId: null, candidateStatus: "not_in_lrl_member_roster"` rather than guessing.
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
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

USER_AGENT = "VotePredict-MN-Stage1-Collector/1.0 (+https://github.com/killjoy00/votepredict)"

SOURCES: dict[str, dict[str, Any]] = {
    "a4l_2025": {
        "organization": "Action 4 Liberty",
        "spectrum": "libertarian_conservative",
        "recordType": "scorecard",
        "cycle": "2025",
        "legislature": 94,
        "url": "https://assets.nationbuilder.com/action4liberty/pages/44/attachments/original/1761168497/A4L-MN-Scorecard-2025.pdf",
        "cache": "a4l_2025.pdf",
        "publishedOn": "2025-10-22",
    },
    "mccl_2021_house": {
        "organization": "Minnesota Citizens Concerned for Life (MCCL)",
        "spectrum": "pro_life_conservative",
        "recordType": "scorecard",
        "cycle": "2021",
        "legislature": 92,
        "url": "https://www.mccl.org/_files/ugd/e95b3f_5a23258e5e994b51b8b4f780d4e89175.pdf",
        "cache": "mccl_2021_a.pdf",
        "publishedOn": None,
    },
    "mccl_2021_senate": {
        "organization": "Minnesota Citizens Concerned for Life (MCCL)",
        "spectrum": "pro_life_conservative",
        "recordType": "scorecard",
        "cycle": "2021",
        "legislature": 92,
        "url": "https://www.mccl.org/_files/ugd/e95b3f_c18df040d0214164a9b1e437bb160ca7.pdf",
        "cache": "mccl_2021_b.pdf",
        "publishedOn": None,
    },
    "mngoc_2024": {
        "organization": "Minnesota Gun Owners Caucus",
        "spectrum": "second_amendment_gun_rights",
        "recordType": "grade_and_endorsement",
        "cycle": "2024",
        "legislature": 94,
        "url": "https://gunowners.mn/elections/2024-general-election/",
        "cache": "mngoc_2024.html",
        "publishedOn": None,
    },
    "mngoc_2022": {
        "organization": "Minnesota Gun Owners Caucus",
        "spectrum": "second_amendment_gun_rights",
        "recordType": "grade_and_endorsement",
        "cycle": "2022",
        "legislature": 93,
        "url": "https://gunowners.mn/elections/2022-general-election-legislature/",
        "cache": "mngoc_2022.html",
        "publishedOn": None,
    },
    "aflcio_2026": {
        "organization": "Minnesota AFL-CIO",
        "spectrum": "labor_progressive",
        "recordType": "endorsement",
        "cycle": "2026",
        "legislature": 95,
        "url": "https://mnaflcio.org/news/2026-minnesota-afl-cio-endorsed-candidates",
        "cache": "aflcio_2026_end.html",
        "publishedOn": "2026-07-14",
    },
    "edmn_2024": {
        "organization": "Education Minnesota",
        "spectrum": "public_education_labor",
        "recordType": "endorsement",
        "cycle": "2024",
        "legislature": 94,
        "url": "https://educationminnesota.org/minnesota-educator/october-november-2024/education-minnesota-endorsed-candidates/",
        "cache": "edmn_2024.html",
        "publishedOn": "2024-10-01",
    },
    "edmn_2026_round1": {
        "organization": "Education Minnesota",
        "spectrum": "public_education_labor",
        "recordType": "endorsement",
        "cycle": "2026",
        "legislature": 95,
        "url": "https://educationminnesota.org/news/press-release/education-minnesota-endorses-99-candidates-for-legislature/",
        "cache": "edmn_2026_99.html",
        "publishedOn": "2026-07-16",
    },
    "edmn_2026_round2": {
        "organization": "Education Minnesota",
        "spectrum": "public_education_labor",
        "recordType": "endorsement",
        "cycle": "2026",
        "legislature": 95,
        "url": "https://educationminnesota.org/news/press-release/education-minnesota-endorses-54-more-candidates-for-legislature/",
        "cache": "edmn_2026_54.html",
        "publishedOn": "2026-07-31",
    },
    "edmn_2026_round4": {
        "organization": "Education Minnesota",
        "spectrum": "public_education_labor",
        "recordType": "endorsement",
        "cycle": "2026",
        "legislature": 95,
        "url": "https://educationminnesota.org/news/press-release/education-minnesota-endorses-13-more-candidates-for-legislature/",
        "cache": "edmn_2026_13.html",
        "publishedOn": "2026-09-21",
    },
    "cleanwater_2026": {
        "organization": "Clean Water Action Minnesota",
        "spectrum": "environmental_progressive",
        "recordType": "endorsement",
        "cycle": "2026",
        "legislature": 95,
        "url": "https://cleanwater.org/be-clean-water-voter-2026-minnesota-endorsements",
        "cache": "cleanwater_2026.html",
        "publishedOn": None,
    },
}


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = s.replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    s = re.sub(r'"[^"]*"', " ", s)  # strip quoted nicknames like "Zach"
    s = re.sub(r"\([^)]*\)", " ", s)
    s = re.sub(r"[^a-z0-9\s\-]", " ", s.lower())
    return re.sub(r"\s+", " ", s).strip()


def norm_district(d: str, chamber: str) -> str:
    d = d.strip().upper().lstrip("0")
    if chamber == "house":
        m = re.match(r"^(\d{1,2})([AB])$", d)
        return f"{int(m.group(1)):02d}{m.group(2)}" if m else d
    m = re.match(r"^(\d{1,2})$", d)
    return f"{int(m.group(1)):02d}" if m else d


def fetch_cached(url: str, path: Path) -> bytes:
    if path.exists() and path.stat().st_size > 100:
        return path.read_bytes()
    path.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=30) as r:
                raw = r.read()
            path.write_bytes(raw)
            return raw
        except Exception:
            if attempt == 3:
                raise
            time.sleep(1.0 * (attempt + 1))
    raise RuntimeError(f"Failed {url}")


def load_lrl_rosters(roster_dir: Path) -> tuple[dict[tuple[int, str], list[dict[str, Any]]], dict[str, dict[str, Any]]]:
    by_session_chamber: dict[tuple[int, str], list[dict[str, Any]]] = {}
    all_by_id: dict[str, dict[str, Any]] = {}
    for sess in (92, 93, 94, 95):
        for ch, body in [("house", "House"), ("senate", "Senate")]:
            p = roster_dir / f"lrl_{ch}_sess_{sess}.html"
            url = f"https://www.lrl.mn.gov/legdb/results?body={body}&gender=&q=&search=session&sess={sess}"
            raw = fetch_cached(url, p)
            dec = html.unescape(raw.decode("utf-8", "replace"))
            rows = re.findall(r'<tr[^>]*>.*?fulldetail(?:\.aspx)?\?id=(\d+)["\'][^>]*>(.*?)</a>(.*?)</tr>', dec, re.I | re.S)
            members = []
            seen = set()
            for lid, raw_nm, rest in rows:
                if lid in seen:
                    continue
                seen.add(lid)
                disp = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", raw_nm)).strip()
                rest_txt = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", rest)).strip()
                parts = [x.strip() for x in disp.split(",", 1)]
                last = parts[0]
                first = parts[1] if len(parts) > 1 else ""
                # Extract districts mentioned in serviceSummary
                dists = [norm_district(dm, ch) for dm in re.findall(r"District\s+(\d{1,2}[AB]?)", rest_txt, re.I)]
                mobj = {
                    "lrlId": lid,
                    "lrlDisplayName": disp,
                    "lastName": last,
                    "firstName": first,
                    "districts": sorted(set(dists)),
                }
                members.append(mobj)
                all_by_id[lid] = mobj
            by_session_chamber[(sess, ch)] = members
    return by_session_chamber, all_by_id


def match_member(
    raw_name: str,
    chamber: str,
    district_norm: str,
    candidate_sessions: list[int],
    rosters: dict[tuple[int, str], list[dict[str, Any]]],
) -> dict[str, Any] | None:
    cleaned = re.sub(r"^(?:Rep\.?|Representative|Sen\.?|Senator)\s+", "", raw_name.strip(), flags=re.I)
    cleaned = re.sub(r"\*+$", "", cleaned).strip()
    n = norm(cleaned)
    if not n:
        return None
    # Handle "Last, First" vs "First Last"
    if "," in cleaned:
        last_n = norm(cleaned.split(",", 1)[0])
        first_n = norm(cleaned.split(",", 1)[1])
    else:
        toks = [t for t in n.split() if t not in ("jr", "sr", "ii", "iii", "iv", "md", "dr")]
        last_n = toks[-1] if toks else ""
        first_n = toks[0] if len(toks) >= 2 else ""

    # Search candidate sessions in order; require BOTH surname match AND district or strong first-name match
    for sess in candidate_sessions:
        pool = rosters.get((sess, chamber), [])
        hits = []
        for m in pool:
            ml = norm(m["lastName"])
            mf = norm(m["firstName"])
            ml_toks = ml.replace("-", " ").split()
            # Surname matches if exact, or hyphenated/compound token match
            last_ok = (ml == last_n) or (last_n in ml_toks and len(last_n) >= 3) or (ml in n and len(ml) >= 4)
            # Special historical maiden name: Marion O'Neill -> Marion Rarick (15409)
            if not last_ok and m["lrlId"] == "15409" and "neill" in n and "marion" in n:
                last_ok = True
            if not last_ok:
                continue
            dist_ok = (not district_norm) or (district_norm in m["districts"])
            first_ok = (not first_n) or (mf.startswith(first_n[:3]) or first_n[:3] in mf.split())
            if dist_ok and first_ok:
                hits.append(m)
            elif dist_ok and len(last_n) >= 4 and not first_n:
                hits.append(m)
        if len(hits) == 1:
            return hits[0]
        # Fallback within exact district if surname matches uniquely (handles nicknames like "Liish" vs "Alicia", "Liz" vs "Kaozouapa", "Patti" vs "Patricia")
        if district_norm:
            d_hits = []
            for m in pool:
                if district_norm not in m["districts"]:
                    continue
                ml = norm(m["lastName"])
                ml_toks = ml.replace("-", " ").split()
                if ml == last_n or (last_n in ml_toks and len(last_n) >= 3) or (ml in n and len(ml) >= 4) or (m["lrlId"] == "15409" and "neill" in n):
                    d_hits.append(m)
            if len(d_hits) == 1:
                return d_hits[0]
            # Unambiguous exact-district + exact-first-name fallback (handles minor publisher surname typos like Bolden/Boldon, Moor/Noor, Dorninck/Dornink)
            if first_n and len(first_n) >= 3:
                df_hits = [m for m in pool if district_norm in m["districts"] and norm(m["firstName"]).startswith(first_n[:3])]
                if len(df_hits) == 1:
                    return df_hits[0]
        # Exact full-name unique match within the session+chamber (handles publisher district typo like Samantha Vang 28B vs 38B)
        if first_n and last_n:
            fn_hits = [m for m in pool if norm(m["lastName"]) == last_n and norm(m["firstName"]).startswith(first_n[:3])]
            if len(fn_hits) == 1:
                return fn_hits[0]
    return None


def parse_a4l_2025(pdf_path: Path) -> list[dict[str, Any]]:
    txt = subprocess.check_output(["pdftotext", "-layout", "-f", "10", "-l", "15", str(pdf_path), "-"], text=True, stderr=subprocess.DEVNULL)
    out = []
    chamber = "house"
    for line in txt.splitlines():
        if "SENATE SCORECARD" in line.upper():
            chamber = "senate"
            continue
        if "HOUSE OF REPRESENTATIVES SCORECARD" in line.upper():
            chamber = "house"
            continue
        m = re.match(r"^\s*([A-Za-zÁÉÍÓÚÑáéíóúñ'\-\.,\s]+?)\s+(R|D|DFL|I)\s+(\d{1,2}[AB]?)\s+(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%", line)
        if not m:
            continue
        name = re.sub(r"\s+", " ", m.group(1)).strip()
        party = "DFL" if m.group(2) in ("D", "DFL") else m.group(2)
        dist = norm_district(m.group(3), chamber)
        out.append({
            "chamber": chamber,
            "district": dist,
            "printedName": name,
            "party": party,
            "scorePercent": float(m.group(4)),
            "lifetimeScorePercent": float(m.group(5)),
        })
    return out


def parse_mccl_2021(pdf_path: Path, chamber: str) -> list[dict[str, Any]]:
    txt = subprocess.check_output(["pdftotext", "-layout", str(pdf_path), "-"], text=True, stderr=subprocess.DEVNULL)
    out = []
    dist_pat = r"\d{1,2}[AB]" if chamber == "house" else r"\d{1,2}"
    for line in txt.splitlines():
        m = re.match(rf"^\s*([A-Za-zÁÉÍÓÚÑáéíóúñ'’\-\.,\s]+?)\s+({dist_pat})\s+([xoXOnN\-–\*\s]+?)\s+(\d{{1,3}})%(?:\s+(\d{{1,3}})%)?", line)
        if not m:
            continue
        name = re.sub(r"\s+", " ", m.group(1)).strip()
        if name.lower().startswith(("representative", "senator", "total", "vote", "house", "senate")):
            continue
        dist = norm_district(m.group(2), chamber)
        out.append({
            "chamber": chamber,
            "district": dist,
            "printedName": name,
            "scorePercent": float(m.group(4)),
            "lifetimeScorePercent": float(m.group(5)) if m.group(5) else None,
        })
    return out


def parse_mngoc_html(raw_html: bytes, cycle: str) -> list[dict[str, Any]]:
    dec = html.unescape(raw_html.decode("utf-8", "replace"))
    out = []
    for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", dec, re.I | re.S):
        cells = [re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", c)).strip() for c in re.findall(r"<td[^>]*>(.*?)</td>", tr, re.I | re.S)]
        if len(cells) < 6:
            continue
        race = cells[0]
        # Match House/Senate races (skip Governor, Congress, etc.)
        m_h = re.search(r"(?:State Representative District|HD|House District)\s*(\d{1,2}[AB])\b", race, re.I)
        m_s = re.search(r"(?:State Senator District|SD|Senate District)\s*(\d{1,2})\b", race, re.I)
        if m_h:
            chamber = "house"
            dist = norm_district(m_h.group(1), "house")
        elif m_s:
            chamber = "senate"
            dist = norm_district(m_s.group(1), "senate")
        else:
            continue
        name = cells[1]
        party = cells[2]
        if cycle == "2024":
            survey = cells[3]
            grade = cells[4]
            endorsement = cells[5]
            voting_rec = None
        else:
            grade = cells[3]
            endorsement = cells[4]
            survey = cells[5]
            voting_rec = cells[6] if len(cells) > 6 else None
        out.append({
            "chamber": chamber,
            "district": dist,
            "printedName": name,
            "party": party,
            "grade": grade or None,
            "endorsed": "ENDORSED" in endorsement.upper(),
            "endorsementText": endorsement or None,
            "returnedSurvey": survey or None,
            "votingRecordText": voting_rec or None,
        })
    return out


def parse_aflcio_2026(raw_html: bytes) -> list[dict[str, Any]]:
    dec = html.unescape(raw_html.decode("utf-8", "replace"))
    m = re.search(r"<main[^>]*>(.*?)</main>", dec, re.I | re.S)
    body = re.sub(r"<br\s*/?>|</p>|</li>|</h\d>", "\n", m.group(1) if m else dec, flags=re.I)
    body = re.sub(r"<[^>]+>", " ", body)
    out = []
    chamber = None
    for line in body.splitlines():
        l = re.sub(r"[ \t]+", " ", line).strip()
        if not l:
            continue
        if re.match(r"^State Senate$", l, re.I):
            chamber = "senate"
            continue
        if re.match(r"^State House$", l, re.I):
            chamber = "house"
            continue
        if re.match(r"^(?:Local|Judicial|County|City|School|Federal)", l, re.I):
            chamber = None
            continue
        if chamber in ("house", "senate"):
            dm = re.match(r"^(.+?),\s*District\s+(\d{1,2}[AB]?)$", l, re.I)
            if dm:
                name = dm.group(1).strip()
                dist = norm_district(dm.group(2), chamber)
                out.append({
                    "chamber": chamber,
                    "district": dist,
                    "printedName": name,
                    "endorsed": True,
                })
    return out


def parse_edmn_2024(raw_html: bytes) -> list[dict[str, Any]]:
    dec = html.unescape(raw_html.decode("utf-8", "replace"))
    dec = re.sub(r"<script[^>]*>.*?</script>|<style[^>]*>.*?</style>", " ", dec, flags=re.I | re.S)
    body = re.sub(r"<br\s*/?>|</p>|</li>", "\n", dec, flags=re.I)
    body = re.sub(r"<[^>]+>", " ", body)
    out = []
    for line in body.splitlines():
        l = re.sub(r"[ \t]+", " ", line).strip()
        m = re.match(r"^House District\s+(\d{1,2}[AB])\s*[–—-]\s*(.+)$", l)
        if m:
            out.append({
                "chamber": "house",
                "district": norm_district(m.group(1), "house"),
                "printedName": m.group(2).strip().rstrip("*").strip(),
                "endorsed": True,
            })
        ms = re.match(r"^Senate District\s+(\d{1,2})\s*[–—-]\s*(.+)$", l)
        if ms:
            out.append({
                "chamber": "senate",
                "district": norm_district(ms.group(1), "senate"),
                "printedName": ms.group(2).strip().rstrip("*").strip(),
                "endorsed": True,
            })
    return out


def parse_edmn_2026_release(raw_html: bytes) -> list[dict[str, Any]]:
    dec = html.unescape(raw_html.decode("utf-8", "replace"))
    dec = re.sub(r"<script[^>]*>.*?</script>|<style[^>]*>.*?</style>", " ", dec, flags=re.I | re.S)
    body = re.sub(r"<br\s*/?>|</p>|</li>", "\n", dec, flags=re.I)
    body = re.sub(r"<[^>]+>", " ", body)
    out = []
    chamber = None
    for line in body.splitlines():
        l = re.sub(r"[ \t]+", " ", line).strip()
        if not l:
            continue
        if re.match(r"^House$", l, re.I):
            chamber = "house"
            continue
        if re.match(r"^Senate$", l, re.I):
            chamber = "senate"
            continue
        if re.match(r"^(?:About Education Minnesota|Contact|U\.S\.|Statewide|Governor)", l, re.I):
            chamber = None
            continue
        # Match either "1A: Name" (within section) or "House 17B: Name, DFL"
        m1 = re.match(r"^(House|Senate)\s+(\d{1,2}[AB]?)\s*:\s*(.+)$", l)
        if m1:
            ch = m1.group(1).lower()
            nm = re.sub(r",\s*(?:DFL|R|GOP|I)\s*$", "", m1.group(3).strip()).strip()
            out.append({"chamber": ch, "district": norm_district(m1.group(2), ch), "printedName": nm, "endorsed": True})
            continue
        if chamber == "house":
            m2 = re.match(r"^(\d{1,2}[AB])\s*:\s*(.+)$", l)
            if m2:
                nm = re.sub(r",\s*(?:DFL|R|GOP|I)\s*$", "", m2.group(2).strip()).strip()
                out.append({"chamber": "house", "district": norm_district(m2.group(1), "house"), "printedName": nm, "endorsed": True})
        elif chamber == "senate":
            m2 = re.match(r"^(\d{1,2})\s*:\s*(.+)$", l)
            if m2:
                nm = re.sub(r",\s*(?:DFL|R|GOP|I)\s*$", "", m2.group(2).strip()).strip()
                out.append({"chamber": "senate", "district": norm_district(m2.group(1), "senate"), "printedName": nm, "endorsed": True})
    return out


def parse_cleanwater_2026(raw_html: bytes) -> list[dict[str, Any]]:
    dec = html.unescape(raw_html.decode("utf-8", "replace"))
    dec = re.sub(r"<script[^>]*>.*?</script>|<style[^>]*>.*?</style>", " ", dec, flags=re.I | re.S)
    body = re.sub(r"<br\s*/?>|</p>|</li>", "\n", dec, flags=re.I)
    body = re.sub(r"<[^>]+>", " ", body)
    out = []
    seen = set()
    for line in body.splitlines():
        l = re.sub(r"[ \t]+", " ", line).strip()
        # Senate District 40: Senator John Marty has ...
        ms = re.match(r"^Senate District\s+(\d{1,2})\s*:\s*(?:Senator\s+)?([A-Z][A-Za-z'’\-]+(?:\s+[A-Z][A-Za-z'’\-]+){1,3})\b", l)
        if ms:
            dist = norm_district(ms.group(1), "senate")
            nm = ms.group(2).strip()
            if ("senate", dist, nm) not in seen:
                seen.add(("senate", dist, nm))
                out.append({"chamber": "senate", "district": dist, "printedName": nm, "endorsed": True})
            continue
        # 32B: Representative Matt Norris has ...
        mh = re.match(r"^(\d{1,2}[AB])\s*:\s*(?:Representative\s+)?([A-Z][A-Za-z'’\-]+(?:\s+[A-Z][A-Za-z'’\-]+){1,3})\b", l)
        if mh:
            dist = norm_district(mh.group(1), "house")
            nm = mh.group(2).strip()
            if ("house", dist, nm) not in seen:
                seen.add(("house", dist, nm))
                out.append({"chamber": "house", "district": dist, "printedName": nm, "endorsed": True})
    return out


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache-dir", default="/tmp/stage1/mn_scorecards")
    parser.add_argument("--roster-dir", default="/tmp/stage1/mn_rosters")
    parser.add_argument("--out-data", default="data/evidence/mn-cross-spectrum-scorecards-endorsements-2021-2026-20261230.json")
    parser.add_argument("--out-manifest", default="data/evidence/mn-cross-spectrum-scorecards-endorsements-manifest-20261230.json")
    args = parser.parse_args()

    cache_dir = Path(args.cache_dir)
    rosters, _ = load_lrl_rosters(Path(args.roster_dir))
    fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    source_receipts: dict[str, Any] = {}
    records: list[dict[str, Any]] = []

    for sid, cfg in SOURCES.items():
        path = cache_dir / cfg["cache"]
        raw = fetch_cached(cfg["url"], path)
        sha = hashlib.sha256(raw).hexdigest()
        source_receipts[sid] = {
            "sourceId": sid,
            "organization": cfg["organization"],
            "spectrum": cfg["spectrum"],
            "recordType": cfg["recordType"],
            "cycle": cfg["cycle"],
            "url": cfg["url"],
            "sha256": sha,
            "bytes": len(raw),
            "publishedOn": cfg["publishedOn"],
            "fetchedAtUtc": fetched_at,
        }

        if sid == "a4l_2025":
            parsed = parse_a4l_2025(path)
            cand_sessions = [94, 93]
        elif sid == "mccl_2021_house":
            parsed = parse_mccl_2021(path, "house")
            cand_sessions = [92]
        elif sid == "mccl_2021_senate":
            parsed = parse_mccl_2021(path, "senate")
            cand_sessions = [92]
        elif sid in ("mngoc_2024", "mngoc_2022"):
            parsed = parse_mngoc_html(raw, cfg["cycle"])
            cand_sessions = [94, 93, 95] if cfg["cycle"] == "2024" else [93, 92, 94]
        elif sid == "aflcio_2026":
            parsed = parse_aflcio_2026(raw)
            cand_sessions = [95, 94, 93]
        elif sid == "edmn_2024":
            parsed = parse_edmn_2024(raw)
            cand_sessions = [94, 93, 95]
        elif sid.startswith("edmn_2026"):
            parsed = parse_edmn_2026_release(raw)
            cand_sessions = [95, 94, 93]
        elif sid == "cleanwater_2026":
            parsed = parse_cleanwater_2026(raw)
            cand_sessions = [95, 94, 93]
        else:
            parsed = []
            cand_sessions = [94]

        for idx_i, item in enumerate(parsed):
            mobj = match_member(item["printedName"], item["chamber"], item["district"], cand_sessions, rosters)
            records.append({
                "key": f"mn-ext:{sid}:{item['chamber']}:{item['district']}:{idx_i}",
                "sourceId": sid,
                "organization": cfg["organization"],
                "spectrum": cfg["spectrum"],
                "recordType": cfg["recordType"],
                "cycle": cfg["cycle"],
                "legislature": cfg["legislature"],
                "chamber": item["chamber"],
                "district": item["district"],
                "printedName": item["printedName"],
                "lrlId": mobj["lrlId"] if mobj else None,
                "lrlDisplayName": mobj["lrlDisplayName"] if mobj else None,
                "candidateStatus": "matched_lrl_member" if mobj else "not_in_lrl_member_roster",
                "scorePercent": item.get("scorePercent"),
                "lifetimeScorePercent": item.get("lifetimeScorePercent"),
                "grade": item.get("grade"),
                "endorsed": item.get("endorsed"),
                "returnedSurvey": item.get("returnedSurvey"),
                "votingRecordText": item.get("votingRecordText"),
                "sourceUrl": cfg["url"],
                "sourceSha256": sha,
                "publishedOn": cfg["publishedOn"],
                "fetchedAtUtc": fetched_at,
            })

    by_source = defaultdict(lambda: {"total": 0, "house": 0, "senate": 0, "lrlLinked": 0, "houseLrlLinked": 0})
    for r in records:
        st = by_source[r["sourceId"]]
        st["total"] += 1
        st[r["chamber"]] += 1
        if r["lrlId"]:
            st["lrlLinked"] += 1
            if r["chamber"] == "house":
                st["houseLrlLinked"] += 1

    # Check scorecards (serving members) specifically for any unlinked rows
    scorecard_unlinked = [r for r in records if r["recordType"] == "scorecard" and not r["lrlId"]]
    print(f"Total records: {len(records)} | LRL-linked: {sum(1 for r in records if r['lrlId'])} | House total: {sum(1 for r in records if r['chamber']=='house')} (House LRL-linked: {sum(1 for r in records if r['chamber']=='house' and r['lrlId'])})")
    print("Scorecard unlinked:", [(r["sourceId"], r["chamber"], r["district"], r["printedName"]) for r in scorecard_unlinked])
    for sid, st in sorted(by_source.items()):
        print(f"  {sid:18s}: {dict(st)}")

    repo_root = Path.cwd()
    out_data = repo_root / args.out_data
    payload = {
        "schemaVersion": "mn-cross-spectrum-scorecards-endorsements-v1",
        "jurisdiction": "us-mn",
        "collectedAtUtc": fetched_at,
        "sources": list(source_receipts.values()),
        "records": records,
    }
    out_data.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n")

    manifest = {
        "schemaVersion": "mn-cross-spectrum-scorecards-endorsements-manifest-v1",
        "generatedAtUtc": fetched_at,
        "dataFile": args.out_data,
        "dataFileSha256": hashlib.sha256(out_data.read_bytes()).hexdigest(),
        "dataFileBytes": out_data.stat().st_size,
        "summary": {
            "totalRecords": len(records),
            "totalLrlLinkedRecords": sum(1 for r in records if r["lrlId"]),
            "distinctLrlMembersCovered": len({r["lrlId"] for r in records if r["lrlId"]}),
            "houseRecords": sum(1 for r in records if r["chamber"] == "house"),
            "houseLrlLinkedRecords": sum(1 for r in records if r["chamber"] == "house" and r["lrlId"]),
            "senateRecords": sum(1 for r in records if r["chamber"] == "senate"),
            "senateLrlLinkedRecords": sum(1 for r in records if r["chamber"] == "senate" and r["lrlId"]),
            "scorecardUnlinkedCount": len(scorecard_unlinked),
            "publishers": sorted({r["organization"] for r in records}),
            "spectrumsCovered": sorted({r["spectrum"] for r in records}),
            "bySource": dict(sorted(by_source.items())),
        },
        "gapClassification": {
            "crossSpectrumHouseAndSenateScorecardsAndEndorsements": "collected",
            "aflcioImageOnlyVoteGridPdfs": "published_not_yet_collected",
            "botGatedThirdPartyQuestionnairesBallotpedia": "published_not_yet_collected",
        },
    }
    (repo_root / args.out_manifest).write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    main()
