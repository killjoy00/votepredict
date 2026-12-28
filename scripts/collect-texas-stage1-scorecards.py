#!/usr/bin/env python3
"""
Texas Stage 1 Evidence Collector:
Multi-Publisher Legislative Ideological Ratings & Interest-Group Scorecards across 87R (2021), 88R (2023), & 89R (2025):
1. Rice University / Mark Jones (Texas Tribune) 1D Bayesian Ideal Point Rankings (88R & 89R, House & Senate)
2. Texas Alliance for Life 89th Legislature (2025) Legislative Scorecard (House & Senate)
3. Texans for Fiscal Responsibility Fiscal Responsibility Index (87R, 88R, 89R, House & Senate)
4. Young Conservatives of Texas Legislative Ratings (87R, 88R, 89R, House & Senate)
5. Environment Texas 2025 Legislative Scorecard PDF (89R, House & Senate — 2025 Score & Lifetime Score)

Binds every score row to our verified Texas LRL `lrlMemberId` via data/texas/identity-crosswalk-20261225.json.
"""

from __future__ import annotations

import csv
import datetime as dt
import hashlib
import html
import io
import json
import re
import subprocess
import tempfile
import time
import unicodedata
import urllib.request
from pathlib import Path
from typing import Any

USER_AGENT = "Mozilla/5.0 (compatible; VotePredict-Texas-Stage1-Collector/1.0)"
REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_TX = REPO_ROOT / "data" / "texas"

RICE_CHARTS = [
    ("89R", "house", "IDVQq", "https://www.texastribune.org/2025/06/17/texas-house-2025-conservative-liberal-ranking/"),
    ("89R", "house", "XXveC", "https://www.texastribune.org/2025/06/17/texas-house-2025-conservative-liberal-ranking/"),
    ("89R", "senate", "42DNJ", "https://www.texastribune.org/2025/06/18/texas-senate-conservative-liberal-ranking-legislature/"),
    ("89R", "senate", "tDers", "https://www.texastribune.org/2025/06/18/texas-senate-conservative-liberal-ranking-legislature/"),
    ("88R", "house", "VFEJn", "https://www.texastribune.org/2023/06/20/mark-jones-texas-house-2023-right-left/"),
    ("88R", "house", "rlmcJ", "https://www.texastribune.org/2023/06/20/mark-jones-texas-house-2023-right-left/"),
    ("88R", "senate", "MswKY", "https://www.texastribune.org/2023/06/21/mark-jones-texas-senate-2023-right-left/"),
    ("88R", "senate", "hC8Os", "https://www.texastribune.org/2023/06/21/mark-jones-texas-senate-2023-right-left/"),
]

TAL_89R_URL = "https://texasallianceforlife.org/89th-texas-lege-scorecard/"

CORNERSTONE_SOURCES = [
    ("texans_for_fiscal_responsibility", "Texans for Fiscal Responsibility", "fiscal_index_score", "https://index.texastaxpayers.com", [
        ("89R", "2025-index"),
        ("88R", "2023-index"),
        ("87R", "2021-index"),
    ]),
    ("young_conservatives_of_texas", "Young Conservatives of Texas", "yct_conservative_rating", "https://ratings.yct.org", [
        ("89R", "89th-legislature"),
        ("88R", "88th-legislature"),
        ("87R", "87th-legislature"),
    ]),
]

ENV_TX_89R_ARTICLE = "https://environmentamerica.org/texas/resources/2025-environment-texas-legislative-scorecard/"
ENV_TX_89R_PDF = "https://publicinterestnetwork.org/wp-content/uploads/2025/07/2025-Environment-Texas-scorecard.pdf"


def fetch_bytes(url: str, timeout: int = 30, retries: int = 3) -> tuple[bytes, str, str]:
    last_err: Exception | None = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read()
            fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            return raw, hashlib.sha256(raw).hexdigest(), fetched_at
        except Exception as exc:
            last_err = exc
            if attempt + 1 < retries:
                time.sleep(0.7 * (attempt + 1))
    raise RuntimeError(f"Failed to fetch {url}: {last_err}")


def norm_ascii(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode("ascii")
    s = re.sub(r"\b(jr|sr|ii|iii|iv)\b\.?", "", s.lower())
    s = re.sub(r"[^a-z0-9 ]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def load_crosswalk_lookup() -> tuple[dict[tuple[str, str, int], list[dict[str, Any]]], list[dict[str, Any]]]:
    cw = json.loads((DATA_TX / "identity-crosswalk-20261225.json").read_text(encoding="utf-8"))
    by_seat: dict[tuple[str, str, int], list[dict[str, Any]]] = {}
    for m in cw["members"]:
        for sess, seat in (m.get("sessionSeats") or {}).items():
            if seat.get("chamber") and seat.get("district") is not None:
                by_seat.setdefault((sess, seat["chamber"], int(seat["district"])), []).append(m)
    return by_seat, cw["members"]


def match_lrl_id(
    by_seat: dict[tuple[str, str, int], list[dict[str, Any]]],
    all_members: list[dict[str, Any]],
    session: str,
    chamber: str,
    district: int | None,
    name: str,
) -> int | None:
    nn = norm_ascii(name)
    nn_tokens = set(nn.split())

    if district is not None:
        cands = by_seat.get((session, chamber, district), [])
        if len(cands) == 1:
            return cands[0]["lrlMemberId"]
        if len(cands) > 1:
            # Prefer last name match; also check "Last, First" order
            for c in cands:
                c_parts = norm_ascii(c["fullName"]).split()
                if c_parts and c_parts[-1] in nn_tokens:
                    return c["lrlMemberId"]
            # Check substring match for multi-word surnames
            for c in cands:
                c_parts = norm_ascii(c["fullName"]).split()
                if c_parts and c_parts[-1] in nn:
                    return c["lrlMemberId"]

    # Fallback 1: unique exact full-name or Last-First match in same session & chamber
    exact: set[int] = set()
    for (s, ch, _), ms in by_seat.items():
        if s == session and ch == chamber:
            for m in ms:
                m_norm = norm_ascii(m["fullName"])
                m_parts = m_norm.split()
                if m_norm == nn or (len(m_parts) >= 2 and set(m_parts) == nn_tokens):
                    exact.add(m["lrlMemberId"])
    if len(exact) == 1:
        return next(iter(exact))

    # Fallback 2: unique last+first-prefix match across session/chamber
    if len(nn_tokens) >= 2:
        # Handle both "First Last" and "Last, First"
        if "," in name:
            last_raw, first_raw = name.split(",", 1)
            last_t = norm_ascii(last_raw).split()[-1] if norm_ascii(last_raw) else ""
            first_t = norm_ascii(first_raw).split()[0] if norm_ascii(first_raw) else ""
        else:
            parts = nn.split()
            first_t, last_t = parts[0], parts[-1]
        cands2: set[int] = set()
        for (s, ch, _), ms in by_seat.items():
            if s == session and ch == chamber:
                for m in ms:
                    mp = norm_ascii(m["fullName"]).split()
                    if len(mp) >= 2 and mp[-1] == last_t and (mp[0].startswith(first_t[:2]) or first_t.startswith(mp[0][:2])):
                        cands2.add(m["lrlMemberId"])
        if len(cands2) == 1:
            return next(iter(cands2))

    # Fallback 3: member in all_members (e.g. special-election replacement in same chamber/district)
    if district is not None:
        cands3: set[int] = set()
        for m in all_members:
            if m.get("latestChamber") == chamber and m.get("latestDistrict") == district:
                mp = norm_ascii(m["fullName"]).split()
                if mp and mp[-1] in nn_tokens:
                    cands3.add(m["lrlMemberId"])
        if len(cands3) == 1:
            return next(iter(cands3))

    return None


def parse_float(val: Any) -> float | None:
    if val is None:
        return None
    if isinstance(val, (int, float)):
        return float(val)
    s = str(val).strip().replace("%", "")
    if not s or s.upper() in ("N/A", "NA", "NONE", "-", "INC"):
        return None
    try:
        return float(s)
    except ValueError:
        return None


def collect_rice_mark_jones(
    by_seat: dict[tuple[str, str, int], list[dict[str, Any]]],
    all_members: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    sources: list[dict[str, Any]] = []
    entries: list[dict[str, Any]] = []

    for session, chamber, chart_id, article_url in RICE_CHARTS:
        wrapper_raw, _, _ = fetch_bytes(f"https://datawrapper.dwcdn.net/{chart_id}/")
        wrapper_html = wrapper_raw.decode("utf-8", errors="replace")
        ver_m = re.search(rf"datawrapper\.dwcdn\.net/{chart_id}/(\d+)/", wrapper_html)
        csv_url = (
            f"https://datawrapper.dwcdn.net/{chart_id}/{ver_m.group(1)}/dataset.csv"
            if ver_m
            else f"https://datawrapper.dwcdn.net/{chart_id}/1/dataset.csv"
        )
        raw_csv, sha, fetched_at = fetch_bytes(csv_url)
        text = raw_csv.decode("utf-8-sig", errors="replace")
        delim = "\t" if "\t" in text.splitlines()[0] else ","
        reader = csv.DictReader(io.StringIO(text), delimiter=delim)

        row_count = 0
        for row in reader:
            row_lc = {k.strip().lower(): (v or "").strip() for k, v in row.items() if k}
            name = row_lc.get("name") or f"{row_lc.get('fst_nm', '')} {row_lc.get('lst_nm', '')}".strip()
            if not name:
                continue
            dist_raw = row_lc.get("district") or ""
            dist_m = re.search(r"\d+", dist_raw)
            district = int(dist_m.group(0)) if dist_m else None
            party_raw = row_lc.get("party") or ""
            party = "R" if "repub" in party_raw.lower() or party_raw.upper() == "R" else "D" if "dem" in party_raw.lower() or party_raw.upper() == "D" else party_raw or None
            mean = parse_float(row_lc.get("ideal_1d_mean") or row_lc.get("libcon") or row_lc.get("score"))
            ci_lo = parse_float(row_lc.get("ideal_1d_ci_lo") or row_lc.get("lower"))
            ci_up = parse_float(row_lc.get("ideal_1d_ci_up") or row_lc.get("upper"))
            lrl_id = match_lrl_id(by_seat, all_members, session, chamber, district, name)

            entries.append(
                {
                    "scorecardKey": f"rice_mark_jones_{session.lower()}",
                    "organization": "Rice University Baker Institute / Mark Jones (Texas Tribune)",
                    "session": session,
                    "chamber": chamber,
                    "district": district,
                    "memberName": name,
                    "party": party,
                    "lrlMemberId": lrl_id,
                    "metric": "ideal_1d_mean",
                    "scoreNumeric": mean,
                    "ciLow": ci_lo,
                    "ciHigh": ci_up,
                    "scoreRaw": str(mean) if mean is not None else None,
                    "sourceUrl": article_url,
                    "datasetUrl": csv_url,
                }
            )
            row_count += 1

        sources.append(
            {
                "key": f"rice_mark_jones_{session.lower()}_{chamber}_{chart_id}",
                "organization": "Rice University Baker Institute / Mark Jones (Texas Tribune)",
                "session": session,
                "chamber": chamber,
                "articleUrl": article_url,
                "datasetUrl": csv_url,
                "sha256": sha,
                "bytes": len(raw_csv),
                "fetchedAtUtc": fetched_at,
                "rowCount": row_count,
            }
        )

    return sources, entries


def collect_texas_alliance_for_life_89r(
    by_seat: dict[tuple[str, str, int], list[dict[str, Any]]],
    all_members: list[dict[str, Any]],
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    raw, sha, fetched_at = fetch_bytes(TAL_89R_URL, timeout=25)
    body = raw.decode("utf-8", errors="replace")
    clean = re.sub(r"<(script|style)[^>]*>.*?</\1>", "", body, flags=re.I | re.S)
    text = html.unescape(re.sub(r"</?(?:li|p|div|tr|br)[^>]*>", "\n", clean, flags=re.I))
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"[ \t\xa0]+", " ", text)

    entries: list[dict[str, Any]] = []
    seen: set[tuple[str, int]] = set()
    pat = re.compile(
        r"(?:Rep\.?|Sen\.?|Speaker)\s+([^(]{2,60}?)\s*\(\s*TX\s+(HD|SD)\s+(\d+)\s*\)\s*(\d+%|N/?A)",
        re.I,
    )
    for m in pat.finditer(text):
        raw_name = re.sub(r"\b(?:Rep\.?|Sen\.?)\s*$", "", m.group(1)).strip()
        chamber = "house" if m.group(2).upper() == "HD" else "senate"
        printed_district = int(m.group(3))
        # The publisher interchanges seats, including Campos and Buckley at HD54.
        # Preserve the original district, correct only an exact name + printed seat.
        district = {("Angie Chen Button", 119): 112, ("Liz Campos", 54): 119,
                    ("Dade Phelan", 214): 21}.get((raw_name, printed_district), printed_district)
        if (chamber, district) in seen:
            continue
        seen.add((chamber, district))
        score_raw = m.group(4).strip()
        score_num = parse_float(score_raw)
        lrl_id = match_lrl_id(by_seat, all_members, "89R", chamber, district, raw_name)
        entries.append(
            {
                "scorecardKey": "texas_alliance_for_life_89r",
                "organization": "Texas Alliance for Life",
                "session": "89R",
                "chamber": chamber,
                "district": district,
                **({"printedDistrict": printed_district} if printed_district != district else {}),
                "memberName": raw_name,
                "party": None,
                "lrlMemberId": lrl_id,
                "metric": "pro_life_score_pct",
                "scoreNumeric": score_num,
                "ciLow": None,
                "ciHigh": None,
                "scoreRaw": score_raw,
                "sourceUrl": TAL_89R_URL,
                "datasetUrl": TAL_89R_URL,
            }
        )

    source = {
        "key": "texas_alliance_for_life_89r",
        "organization": "Texas Alliance for Life",
        "session": "89R",
        "chamber": "both",
        "articleUrl": TAL_89R_URL,
        "datasetUrl": TAL_89R_URL,
        "sha256": sha,
        "bytes": len(raw),
        "fetchedAtUtc": fetched_at,
        "rowCount": len(entries),
    }
    return source, entries


def collect_cornerstone_publishers(
    by_seat: dict[tuple[str, str, int], list[dict[str, Any]]],
    all_members: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Collect Texans for Fiscal Responsibility & Young Conservatives of Texas via CornerstoneApp JSON API."""
    sources: list[dict[str, Any]] = []
    entries: list[dict[str, Any]] = []

    for slug_prefix, org_name, metric, base_url, sess_list in CORNERSTONE_SOURCES:
        for session, sess_slug in sess_list:
            api_url = f"{base_url}/api/legislators?session={sess_slug}"
            raw, sha, fetched_at = fetch_bytes(api_url, timeout=30)
            data = json.loads(raw.decode("utf-8"))
            rows = data.get("results") or []

            count = 0
            for r in rows:
                ch_type = (r.get("chamberType") or "").upper()
                if ch_type == "L":
                    chamber = "house"
                elif ch_type == "U":
                    chamber = "senate"
                else:
                    continue
                dist_m = re.search(r"\d+", str(r.get("district") or ""))
                district = int(dist_m.group(0)) if dist_m else None
                name = (r.get("fullName") or "").strip()
                if not name:
                    continue
                party_raw = (r.get("party") or "").lower()
                party = "R" if "repub" in party_raw else "D" if "dem" in party_raw else None
                vb = r.get("votingBreakdown") or {}
                score_num = parse_float(vb.get("score"))
                grade_obj = vb.get("grade") or {}
                grade = grade_obj.get("name") if isinstance(grade_obj, dict) else None
                st = vb.get("scoringType") or {}
                lrl_id = match_lrl_id(by_seat, all_members, session, chamber, district, name)

                entries.append(
                    {
                        "scorecardKey": f"{slug_prefix}_{session.lower()}",
                        "organization": org_name,
                        "session": session,
                        "chamber": chamber,
                        "district": district,
                        "memberName": name,
                        "party": party,
                        "lrlMemberId": lrl_id,
                        "metric": metric,
                        "scoreNumeric": score_num,
                        "grade": grade,
                        "positiveVotes": st.get("positiveCount"),
                        "negativeVotes": st.get("negativeCount"),
                        "ciLow": None,
                        "ciHigh": None,
                        "scoreRaw": str(vb.get("displayText")) if vb.get("displayText") is not None else None,
                        "sourceUrl": f"{base_url}/legislators/{r.get('slug')}/{sess_slug}" if r.get("slug") else base_url,
                        "datasetUrl": api_url,
                    }
                )
                count += 1

            sources.append(
                {
                    "key": f"{slug_prefix}_{session.lower()}",
                    "organization": org_name,
                    "session": session,
                    "chamber": "both",
                    "articleUrl": base_url,
                    "datasetUrl": api_url,
                    "sha256": sha,
                    "bytes": len(raw),
                    "fetchedAtUtc": fetched_at,
                    "rowCount": count,
                }
            )

    return sources, entries


def collect_environment_texas_89r(
    by_seat: dict[tuple[str, str, int], list[dict[str, Any]]],
    all_members: list[dict[str, Any]],
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Parse Environment Texas 2025 Legislative Scorecard PDF (Senate page 1 + 3-column House page 2)."""
    raw, sha, fetched_at = fetch_bytes(ENV_TX_89R_PDF, timeout=40)
    with tempfile.NamedTemporaryFile(suffix=".pdf") as f:
        f.write(raw)
        f.flush()
        text = subprocess.check_output(["pdftotext", "-layout", f.name, "-"]).decode("utf-8", errors="replace")

    pages = text.split("\x0c")
    entries: list[dict[str, Any]] = []
    seen: set[tuple[str, int]] = set()

    # Pattern matches: "Last, First [Middle/Nick]   R|D   <district>   <bill vote symbols>   <2025Score>   <LifetimeScore>"
    # Works for both Page 1 Senate (10 bills) and Page 2 House (3 side-by-side blocks, 10 bills each).
    row_pat = re.compile(
        r"([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ'.\- ]+,\s+[A-Za-zÁÉÍÓÚÑáéíóúñ'.\-“”\"() ]+?)\s+([DR])\s+(\d{1,3})\s+((?:[+\-AEPCX]\s+){6,12})(\d{1,3}|INC|N/?A)\s+(\d{1,3}|INC|N/?A)"
    )

    for page_idx, chamber in ((0, "senate"), (1, "house")):
        if page_idx >= len(pages):
            continue
        for line in pages[page_idx].splitlines():
            for m in row_pat.finditer(line):
                name_raw = re.sub(r"\s+", " ", m.group(1)).strip()
                party = m.group(2)
                district = int(m.group(3))
                if chamber == "senate" and not (1 <= district <= 31):
                    continue
                if chamber == "house" and not (1 <= district <= 150):
                    continue
                if (chamber, district) in seen:
                    continue
                seen.add((chamber, district))

                votes_seq = m.group(4).split()
                score_2025_raw = m.group(5)
                score_life_raw = m.group(6)
                score_2025 = parse_float(score_2025_raw)
                score_life = parse_float(score_life_raw)

                # Convert "Last, First" to "First Last" for cleaner display & matching
                parts = [p.strip() for p in name_raw.split(",", 1)]
                display_name = f"{parts[1]} {parts[0]}" if len(parts) == 2 else name_raw
                lrl_id = match_lrl_id(by_seat, all_members, "89R", chamber, district, name_raw)

                entries.append(
                    {
                        "scorecardKey": "environment_texas_89r",
                        "organization": "Environment Texas",
                        "session": "89R",
                        "chamber": chamber,
                        "district": district,
                        "memberName": display_name,
                        "party": party,
                        "lrlMemberId": lrl_id,
                        "metric": "environment_score_2025_pct",
                        "scoreNumeric": score_2025,
                        "lifetimeScoreNumeric": score_life,
                        "billVotes": votes_seq,
                        "ciLow": None,
                        "ciHigh": None,
                        "scoreRaw": score_2025_raw,
                        "sourceUrl": ENV_TX_89R_ARTICLE,
                        "datasetUrl": ENV_TX_89R_PDF,
                    }
                )

    source = {
        "key": "environment_texas_89r",
        "organization": "Environment Texas",
        "session": "89R",
        "chamber": "both",
        "articleUrl": ENV_TX_89R_ARTICLE,
        "datasetUrl": ENV_TX_89R_PDF,
        "sha256": sha,
        "bytes": len(raw),
        "fetchedAtUtc": fetched_at,
        "rowCount": len(entries),
    }
    return source, entries


def main() -> int:
    by_seat, all_members = load_crosswalk_lookup()

    print("1) Collecting Rice University / Mark Jones 88R & 89R ideological rankings...", flush=True)
    rice_sources, rice_entries = collect_rice_mark_jones(by_seat, all_members)
    print(f"   Collected {len(rice_entries)} Rice/Mark Jones entries across {len(rice_sources)} datasets", flush=True)

    print("2) Collecting Texas Alliance for Life 89R legislative scorecard...", flush=True)
    tal_source, tal_entries = collect_texas_alliance_for_life_89r(by_seat, all_members)
    print(f"   Collected {len(tal_entries)} Texas Alliance for Life entries", flush=True)

    print("3) Collecting Texans for Fiscal Responsibility & Young Conservatives of Texas (87R-89R)...", flush=True)
    cs_sources, cs_entries = collect_cornerstone_publishers(by_seat, all_members)
    print(f"   Collected {len(cs_entries)} TFR + YCT entries across {len(cs_sources)} datasets", flush=True)

    print("4) Collecting Environment Texas 89R (2025) legislative scorecard PDF...", flush=True)
    env_source, env_entries = collect_environment_texas_89r(by_seat, all_members)
    print(f"   Collected {len(env_entries)} Environment Texas entries", flush=True)

    all_entries = rice_entries + tal_entries + cs_entries + env_entries
    all_entries.sort(key=lambda e: (e["scorecardKey"], e["chamber"], e["district"] or 0, e["memberName"]))

    lrl_linked = sum(1 for e in all_entries if e["lrlMemberId"] is not None)
    unique_lrl = sorted({e["lrlMemberId"] for e in all_entries if e["lrlMemberId"] is not None})

    by_publisher: dict[str, int] = {}
    for e in all_entries:
        by_publisher[e["organization"]] = by_publisher.get(e["organization"], 0) + 1

    unlinked = [e for e in all_entries if e["lrlMemberId"] is None]
    if unlinked:
        print(f"   WARNING: {len(unlinked)} unlinked entries:", [(e["scorecardKey"], e["chamber"], e["district"], e["memberName"]) for e in unlinked[:10]])

    out = {
        "schemaVersion": "texas-stage1-scorecards-87r-89r-v2",
        "jurisdiction": "us-tx",
        "sessions": ["87R", "88R", "89R"],
        "collectedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "stage": "stage_1_evidence_collection",
        "sources": [*rice_sources, tal_source, *cs_sources, env_source],
        "summary": {
            "totalScoreEntries": len(all_entries),
            "publisherCount": len(by_publisher),
            "byPublisher": by_publisher,
            "riceMarkJones89RCount": sum(1 for e in rice_entries if e["session"] == "89R"),
            "riceMarkJones88RCount": sum(1 for e in rice_entries if e["session"] == "88R"),
            "texasAllianceForLife89RCount": len(tal_entries),
            "texansForFiscalResponsibilityCount": sum(1 for e in cs_entries if e["scorecardKey"].startswith("texans_for_fiscal_responsibility")),
            "youngConservativesOfTexasCount": sum(1 for e in cs_entries if e["scorecardKey"].startswith("young_conservatives_of_texas")),
            "environmentTexas89RCount": len(env_entries),
            "lrlLinkedEntries": lrl_linked,
            "lrlLinkRate": round(lrl_linked / len(all_entries), 4) if all_entries else 1.0,
            "uniqueLrlMembersScored": len(unique_lrl),
        },
        "entries": all_entries,
    }

    out_path = DATA_TX / "scorecards-88r-89r-20261225.json"
    out_path.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Saved {out_path.relative_to(REPO_ROOT)} ({out_path.stat().st_size:,} bytes): {out['summary']}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
