#!/usr/bin/env python3
"""
Collect Texas Stage 1 Gap #1: Official Texas Ethics Commission (TEC)
Campaign Finance Aggregates (2021-2026) from official bulk archive:
  https://prd.tecprd.ethicsefile.com/public/cf/public/TEC_CF_CSV.zip

Parses filers.csv, cover.csv, and contribs_*.csv (2021-01-01 onward) for every
matched Texas legislator across:
  - data/texas/identity-crosswalk-20261225.json (265 unique 87R-89R LRL members)
  - data/texas/90r-elected-roster-20261225.json (179 filled 90R seats, incl. 28 freshmen)

Produces per-legislator:
  - Official TEC filerIdent(s), office codes, district, latest filing date
  - Per-cycle (2021-2022, 2023-2024, 2025-2026) totals: raised, spent, latest cash on hand
    (contribsMaintainedAmount), latest loan balance, deduplicated report count
  - Top 12 itemized donors / PACs (2021-2026)
  - Gambling / casino / sports-betting / tribal gaming / racing / bingo itemized contributions (2021-2026)

Output:
  data/texas/tec-campaign-finance-2021-2026-20261225.json
"""

from __future__ import annotations

import csv
import datetime as dt
import hashlib
import io
import json
import os
import re
import time
import unicodedata
import zipfile
from collections import defaultdict
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_TX = REPO_ROOT / "data" / "texas"
ZIP_PATH = Path(os.environ.get("TEC_ZIP_PATH", "/tmp/TEC_CF_CSV.zip"))
TEC_URL = "https://prd.tecprd.ethicsefile.com/public/cf/public/TEC_CF_CSV.zip"
OUT_PATH = DATA_TX / "tec-campaign-finance-2021-2026-20261225.json"

GAMBLING_DONOR_RE = re.compile(
    r"\b(?:"
    r"las\s+vegas\s+sands|texas\s+sands|sands\s+pac|miriam\s+adelson|adelson|"
    r"draftkings|fanduel|sports\s+betting\s+alliance|betmgm|mgm\s+resorts|"
    r"boyd\s+gaming|penn\s+entertainment|penn\s+national|caesars\s+entertainment|"
    r"wynn\s+resorts|churchill\s+downs|prizepicks|underdog\s+sports|fanatics\s+betting|"
    r"tilman\s+fertitta|fertitta\s+entertainment|golden\s+nugget|"
    r"chickasaw|choctaw|kickapoo|alabama[\s-]+coushatta|ysleta\s+del\s+sur|tigua|"
    r"winstar|choctaw\s+nation|texas\s+horsemen|sam\s+houston\s+race\s+park|"
    r"lone\s+star\s+park|retama\s+park|texas\s+thoroughbred|quarter\s+horse|"
    r"charitable\s+bingo|bingo\s+interest|texas\s+gaming|casino\s+pac|"
    r"texas\s+destination\s+resort|texas\s+sports\s+alliance"
    r")\b",
    re.I,
)


def strip_accents(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", s or "") if not unicodedata.combining(c))


def norm_tokens(s: str) -> list[str]:
    s = strip_accents(s).lower()
    s = re.sub(r"\([^)]*\)", " ", s)  # remove (Mr.), (The Honorable), etc.
    s = re.sub(r"\b(jr|sr|ii|iii|iv|mr|mrs|ms|dr|hon|the|honorable|rep|sen)\b\.?", " ", s)
    s = re.sub(r"[^a-z\s]", " ", s)
    return [t for t in s.split() if t]


def parse_dist(raw: str | None) -> int | None:
    if not raw:
        return None
    m = re.search(r"\d+", str(raw))
    return int(m.group(0)) if m else None


def parse_money(raw: str | None) -> float:
    if not raw:
        return 0.0
    try:
        return float(str(raw).replace(",", "").strip())
    except ValueError:
        return 0.0


def cycle_for_date(yyyymmdd: str) -> str | None:
    if len(yyyymmdd) < 4 or not yyyymmdd[:4].isdigit():
        return None
    yr = int(yyyymmdd[:4])
    if yr in (2021, 2022):
        return "2021-2022"
    if yr in (2023, 2024):
        return "2023-2024"
    if yr in (2025, 2026):
        return "2025-2026"
    return None


def build_target_roster():
    """Combine all 265 87R-89R crosswalk members + all 179 filled 90R seats into canonical targets."""
    cw = json.loads((DATA_TX / "identity-crosswalk-20261225.json").read_text(encoding="utf-8"))
    r90 = json.loads((DATA_TX / "90r-elected-roster-20261225.json").read_text(encoding="utf-8"))

    targets: dict[str, dict[str, Any]] = {}
    lrl_to_tkey: dict[int, str] = {}

    for m in cw["members"]:
        lid = int(m["lrlMemberId"])
        tkey = f"lrl:{lid}"
        lrl_to_tkey[lid] = tkey
        chambers_dists = set()
        for sess, seat in (m.get("sessionSeats") or {}).items():
            if seat.get("chamber") and seat.get("district") is not None:
                chambers_dists.add((seat["chamber"], int(seat["district"])))
        if m.get("latestChamber") and m.get("latestDistrict") is not None:
            chambers_dists.add((m["latestChamber"], int(m["latestDistrict"])))
        targets[tkey] = {
            "targetKey": tkey,
            "lrlMemberId": lid,
            "seatId90R": None,
            "fullName": m["fullName"],
            "party": m.get("party"),
            "is90RMember": False,
            "status90R": None,
            "chambersDists": chambers_dists,
            "nameVariants": {m["fullName"]},
        }

    for s in r90["seats"]:
        if s.get("vacant") or not s.get("electedMemberName"):
            continue
        lid = s.get("lrlMemberId")
        if lid is not None and int(lid) in lrl_to_tkey:
            rec = targets[lrl_to_tkey[int(lid)]]
            rec["seatId90R"] = s["seatId"]
            rec["is90RMember"] = True
            rec["status90R"] = s["status"]
            rec["party"] = s.get("party") or rec["party"]
            rec["chambersDists"].add((s["chamber"], int(s["district"])))
            rec["nameVariants"].add(s["electedMemberName"])
        else:
            tkey = f"seat90r:{s['seatId']}"
            targets[tkey] = {
                "targetKey": tkey,
                "lrlMemberId": None,
                "seatId90R": s["seatId"],
                "fullName": s["electedMemberName"],
                "party": s.get("party"),
                "is90RMember": True,
                "status90R": s["status"],
                "chambersDists": {(s["chamber"], int(s["district"]))},
                "nameVariants": {s["electedMemberName"]},
            }

    return targets


def match_filers_to_targets(zf: zipfile.ZipFile, targets: dict[str, dict[str, Any]]):
    """Deterministically bind official TEC COH filers to targets using office/district + name."""
    # Pre-index targets by (chamber, district) and by last name
    by_seat: dict[tuple[str, int], list[str]] = defaultdict(list)
    by_last: dict[str, list[str]] = defaultdict(list)
    target_names: dict[str, list[tuple[str, str, set[str]]]] = {}

    for tkey, t in targets.items():
        for ch, d in t["chambersDists"]:
            by_seat[(ch, d)].append(tkey)
        parsed_variants = []
        for nv in t["nameVariants"]:
            toks = norm_tokens(nv)
            if len(toks) >= 2:
                first, last = toks[0], toks[-1]
                parsed_variants.append((first, last, set(toks)))
                by_last[last].append(tkey)
                if len(toks) >= 3:
                    by_last[toks[-2]].append(tkey)
        target_names[tkey] = parsed_variants

    # Deduplicate index lists
    for k in list(by_last.keys()):
        by_last[k] = list(dict.fromkeys(by_last[k]))

    filer_to_target: dict[str, str] = {}
    target_to_filers: dict[str, list[dict[str, Any]]] = defaultdict(list)

    # Pre-load candidate COH legislative rows from filers.csv so we can do clean 2-pass matching:
    #   Pass 1: strict (seat + last + first/prefix/initial) — prevents opponent/relative collisions
    #   Pass 2: legal-name / nickname fallback ONLY for targets still unmatched after Pass 1
    #   Pass 3: statewide officeholder fallback for former legislators who moved to statewide office (e.g. Comptroller, Land Commissioner)
    #   Pass 4: official spacs.csv join (SUPPORT/ASSIST SPACs linked directly by candidateFilerIdent)
    STATEWIDE_OFFICES = {"GOVERNOR", "LTGOV", "ATTYGEN", "COMPTROLLER", "LANDCOMM", "AGCOMM", "RAILROAD", "STATEWIDE"}
    leg_rows: list[dict[str, Any]] = []
    statewide_rows: list[dict[str, Any]] = []
    filers_by_id: dict[str, dict[str, str]] = {}
    with zf.open("filers.csv") as f:
        reader = csv.DictReader(io.TextIOWrapper(f, encoding="utf-8", errors="replace"))
        for row in reader:
            fid = (row.get("filerIdent") or "").strip()
            if fid:
                filers_by_id[fid] = row
            if (row.get("filerTypeCd") or "").strip() != "COH":
                continue
            if not fid:
                continue

            filer_seats = set()
            is_statewide = False
            for oc_col, od_col in (
                ("filerHoldOfficeCd", "filerHoldOfficeDistrict"),
                ("ctaSeekOfficeCd", "ctaSeekOfficeDistrict"),
                ("contestSeekOfficeCd", "contestSeekOfficeDistrict"),
            ):
                oc = (row.get(oc_col) or "").strip().upper()
                od = parse_dist(row.get(od_col))
                if oc == "STATEREP" and od:
                    filer_seats.add(("house", od))
                elif oc == "STATESEN" and od:
                    filer_seats.add(("senate", od))
                elif oc in STATEWIDE_OFFICES:
                    is_statewide = True

            flast_toks = norm_tokens(row.get("filerNameLast") or "")
            ffirst_toks = norm_tokens(row.get("filerNameFirst") or "")
            if not flast_toks:
                continue

            entry = {
                "fid": fid,
                "row": row,
                "filer_seats": filer_seats,
                "flast_toks": flast_toks,
                "ffirst_toks": ffirst_toks,
                "flast": flast_toks[-1],
                "ffirst": ffirst_toks[0] if ffirst_toks else "",
                "fall": set(flast_toks + ffirst_toks),
                "is_current_oh": (row.get("filerFilerpersStatusCd") or "").strip().upper() == "CURRENT_OFFICEHOLDER",
                "has_hold": bool((row.get("filerHoldOfficeCd") or "").strip()),
                "is_deceased": "DECEASED" in (row.get("filerName") or "").upper(),
                "eff_dt": (row.get("filerEffStartDt") or "").strip(),
            }
            if filer_seats:
                leg_rows.append(entry)
            elif is_statewide:
                statewide_rows.append(entry)

    def make_filer_meta(item: dict[str, Any], filer_type: str = "COH") -> dict[str, Any]:
        row = item["row"]
        return {
            "filerIdent": item["fid"],
            "filerTypeCd": filer_type,
            "filerName": (row.get("filerName") or "").strip(),
            "holdOffice": (row.get("filerHoldOfficeCd") or "").strip() or None,
            "holdDistrict": parse_dist(row.get("filerHoldOfficeDistrict")),
            "seekOffice": (row.get("ctaSeekOfficeCd") or row.get("contestSeekOfficeCd") or "").strip() or None,
            "seekDistrict": parse_dist(row.get("ctaSeekOfficeDistrict") or row.get("contestSeekOfficeDistrict")),
            "status": (row.get("filerFilerpersStatusCd") or row.get("committeeStatusCd") or "").strip() or None,
        }

    # Pass 1: strict seat + last + first/prefix/initial (skipping clearly deceased prior officeholders)
    pass1_cands: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for item in leg_rows:
        if item["is_deceased"]:
            continue
        seat_cands = set()
        for st in item["filer_seats"]:
            seat_cands.update(by_seat.get(st, []))
        flast, flast_toks, ffirst, fall = item["flast"], item["flast_toks"], item["ffirst"], item["fall"]

        matches = set()
        for tkey in seat_cands:
            for tfirst, tlast, tall in target_names[tkey]:
                last_match = (tlast == flast) or (tlast in flast_toks) or (flast in tall)
                if not last_match:
                    continue
                if not ffirst or tfirst == ffirst or tfirst[:3] == ffirst[:3] or (len(ffirst) == 1 and tfirst.startswith(ffirst)) or (tfirst in fall):
                    matches.add(tkey)
                    break

        if not matches and ffirst:
            cands2 = set()
            for tkey in by_last.get(flast, []):
                for tfirst, tlast, tall in target_names[tkey]:
                    if tlast == flast and tfirst == ffirst:
                        cands2.add(tkey)
            if len(cands2) == 1:
                matches = cands2

        if len(matches) == 1:
            tkey = next(iter(matches))
            pass1_cands[tkey].append(item)

    # Deduplicate Pass 1 candidates per target
    for tkey, items in pass1_cands.items():
        if len(items) == 1:
            chosen = items
        else:
            oh_items = [it for it in items if it["is_current_oh"]]
            if oh_items:
                chosen = oh_items
            else:
                hold_items = [it for it in items if it["has_hold"]]
                if len(hold_items) == 1:
                    chosen = hold_items
                elif len(hold_items) > 1:
                    chosen = [max(hold_items, key=lambda it: int(it["fid"]) if it["fid"].isdigit() else 0)]
                else:
                    chosen = [max(items, key=lambda it: int(it["fid"]) if it["fid"].isdigit() else 0)]
        for it in chosen:
            filer_to_target[it["fid"]] = tkey
            target_to_filers[tkey].append(make_filer_meta(it, "COH"))

    # Pass 2: ONLY for targets STILL UNMATCHED after Pass 1 (legal-name vs nickname)
    unmatched_targets = {tkey for tkey in targets if tkey not in target_to_filers}
    pass2_cands: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for item in leg_rows:
        if item["fid"] in filer_to_target or item["is_deceased"]:
            continue
        seat_cands = {tkey for st in item["filer_seats"] for tkey in by_seat.get(st, []) if tkey in unmatched_targets}
        if not seat_cands:
            continue
        fid = item["fid"]
        is_current_or_recent = (
            item["is_current_oh"]
            or item["has_hold"]
            or item["eff_dt"] >= "20180101"
            or (fid.isdigit() and int(fid) >= 82000)
        )
        if not is_current_or_recent:
            continue

        flast, flast_toks, ffirst = item["flast"], item["flast_toks"], item["ffirst"]
        seat_last_cands = set()
        for tkey in seat_cands:
            for tfirst, tlast, tall in target_names[tkey]:
                if (tlast == flast) or (tlast in flast_toks) or (flast in tall):
                    seat_last_cands.add(tkey)
                    break
        if len(seat_last_cands) == 1:
            pass2_cands[next(iter(seat_last_cands))].append(item)
            continue

        if item["is_current_oh"] and ffirst:
            seat_first_cands = set()
            for tkey in seat_cands:
                for tfirst, tlast, tall in target_names[tkey]:
                    if tfirst == ffirst:
                        seat_first_cands.add(tkey)
                        break
            if len(seat_first_cands) == 1:
                pass2_cands[next(iter(seat_first_cands))].append(item)

    for tkey, items in pass2_cands.items():
        oh_items = [it for it in items if it["is_current_oh"]]
        if oh_items:
            chosen = [max(oh_items, key=lambda it: int(it["fid"]) if it["fid"].isdigit() else 0)]
        else:
            chosen = [max(items, key=lambda it: int(it["fid"]) if it["fid"].isdigit() else 0)]
        for it in chosen:
            filer_to_target[it["fid"]] = tkey
            target_to_filers[tkey].append(make_filer_meta(it, "COH"))

    # Pass 3: Former legislators who moved to statewide office (e.g. Kelly Hancock -> COMPTROLLER, Dawn Buckingham -> LANDCOMM)
    unmatched_targets = {tkey for tkey in targets if tkey not in target_to_filers}
    for item in statewide_rows:
        if item["fid"] in filer_to_target or item["is_deceased"] or not item["ffirst"]:
            continue
        matches = set()
        for tkey in by_last.get(item["flast"], []):
            if tkey not in unmatched_targets:
                continue
            for tfirst, tlast, tall in target_names[tkey]:
                if tlast == item["flast"] and tfirst == item["ffirst"]:
                    matches.add(tkey)
                    break
        if len(matches) == 1:
            tkey = next(iter(matches))
            filer_to_target[item["fid"]] = tkey
            target_to_filers[tkey].append(make_filer_meta(item, "COH"))

    # Pass 4: Official TEC spacs.csv SUPPORT/ASSIST join by exact candidateFilerIdent!
    # Several Texas legislators (e.g. Joan Huffman, Paul Bettencourt, Donna Campbell, Greg Bonnen, Tom Oliverson,
    # Brandon Creighton, Larry Taylor, Jim Murphy, Dan Huberty, Ed Thompson) fundraise via a designated SPAC
    # and file $0 personal COH reports. Linking their official supporting SPAC captures their true 2021-2026 totals.
    coh_to_target = dict(filer_to_target)
    spac_linked_count = 0
    with zf.open("spacs.csv") as f:
        reader = csv.DictReader(io.TextIOWrapper(f, encoding="utf-8", errors="replace"))
        for row in reader:
            pos = (row.get("spacPositionCd") or "").strip().upper()
            if pos not in ("SUPPORT", "ASSIST"):
                continue
            cand_fid = (row.get("candidateFilerIdent") or "").strip()
            spac_fid = (row.get("spacFilerIdent") or "").strip()
            if not cand_fid or not spac_fid or cand_fid not in coh_to_target:
                continue
            if spac_fid in filer_to_target:
                continue
            tkey = coh_to_target[cand_fid]
            frow = filers_by_id.get(spac_fid) or {}
            filer_to_target[spac_fid] = tkey
            target_to_filers[tkey].append(
                {
                    "filerIdent": spac_fid,
                    "filerTypeCd": "SPAC",
                    "spacPositionCd": pos,
                    "linkedCandidateFilerIdent": cand_fid,
                    "filerName": (row.get("spacFilerName") or frow.get("filerName") or "").strip(),
                    "holdOffice": None,
                    "holdDistrict": None,
                    "seekOffice": None,
                    "seekDistrict": None,
                    "status": (row.get("spacCommitteeStatusCd") or frow.get("committeeStatusCd") or "").strip() or None,
                }
            )
            spac_linked_count += 1

    print(f"   Pass 4 linked {spac_linked_count} official supporting/assisting TEC SPAC committees via spacs.csv", flush=True)
    return filer_to_target, target_to_filers


def _process_contrib_shard_chunk(
    zip_path_str: str,
    shard_names: list[str],
    matched_filers: set[str],
    superseded_report_ids: set[str],
) -> tuple[list[tuple[str, str, float, str, str]], int]:
    rows_out: list[tuple[str, str, float, str, str]] = []
    skipped = 0
    local_seen: set[tuple[str, str]] = set()
    with zipfile.ZipFile(zip_path_str) as zf:
        for cfile in shard_names:
            with zf.open(cfile) as f:
                reader = csv.reader(io.TextIOWrapper(f, encoding="utf-8", errors="replace"))
                header = next(reader, None)
                if not header:
                    continue
                col = {name: i for i, name in enumerate(header)}
                i_fid = col["filerIdent"]
                i_info = col.get("infoOnlyFlag", -1)
                i_rid = col.get("reportInfoIdent", -1)
                i_cdt = col.get("contributionDt", -1)
                i_cid = col.get("contributionInfoId", -1)
                i_amt = col.get("contributionAmount", -1)
                i_org = col.get("contributorNameOrganization", -1)
                i_emp = col.get("contributorEmployer", -1)
                i_fn = col.get("contributorNameFirst", -1)
                i_ln = col.get("contributorNameLast", -1)
                for row in reader:
                    if len(row) <= i_fid:
                        continue
                    fid = row[i_fid].strip()
                    if fid not in matched_filers:
                        continue
                    if i_info >= 0 and len(row) > i_info and row[i_info].strip().upper() == "Y":
                        skipped += 1
                        continue
                    rid_str = row[i_rid].strip() if (i_rid >= 0 and len(row) > i_rid) else ""
                    if rid_str and rid_str in superseded_report_ids:
                        skipped += 1
                        continue
                    cdt = row[i_cdt].strip() if (i_cdt >= 0 and len(row) > i_cdt) else ""
                    if len(cdt) < 4 or cdt < "20210101":
                        continue
                    cid = row[i_cid].strip() if (i_cid >= 0 and len(row) > i_cid) else ""
                    if cid:
                        dk = (fid, cid)
                        if dk in local_seen:
                            continue
                        local_seen.add(dk)
                    amt = parse_money(row[i_amt] if (i_amt >= 0 and len(row) > i_amt) else None)
                    if amt <= 0:
                        continue
                    org = row[i_org].strip() if (i_org >= 0 and len(row) > i_org) else ""
                    emp = row[i_emp].strip() if (i_emp >= 0 and len(row) > i_emp) else ""
                    if org:
                        donor_label = re.sub(r"\s+", " ", org).upper()
                    else:
                        fn = row[i_fn].strip() if (i_fn >= 0 and len(row) > i_fn) else ""
                        ln = row[i_ln].strip() if (i_ln >= 0 and len(row) > i_ln) else ""
                        donor_label = re.sub(r"\s+", " ", f"{fn} {ln}").strip().upper() or "UNITEMIZED / UNKNOWN"
                    rows_out.append((fid, cid, amt, donor_label, emp))
    return rows_out, skipped


def main() -> int:
    t0 = time.time()
    fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    assert ZIP_PATH.exists(), f"Missing {ZIP_PATH}"

    # Compute archive SHA-256
    h = hashlib.sha256()
    with open(ZIP_PATH, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    zip_sha = h.hexdigest()
    zip_bytes = ZIP_PATH.stat().st_size
    print(f"1) Archive {ZIP_PATH} ({zip_bytes:,} B, sha256={zip_sha[:16]}...)", flush=True)

    targets = build_target_roster()
    print(f"   Loaded {len(targets)} canonical targets (87R-89R LRL members + 90R incoming freshmen)", flush=True)

    with zipfile.ZipFile(ZIP_PATH) as zf:
        filer_to_target, target_to_filers = match_filers_to_targets(zf, targets)
        matched_filers = set(filer_to_target.keys())
        print(
            f"2) Matched {len(matched_filers)} official TEC COH filers -> "
            f"{len(target_to_filers)}/{len(targets)} targets "
            f"(90R seats matched: {sum(1 for k, t in targets.items() if t['is90RMember'] and k in target_to_filers)}/179, "
            f"freshmen matched: {sum(1 for k, t in targets.items() if t['status90R']=='incoming_freshman' and k in target_to_filers)}/28)",
            flush=True,
        )

        # 3) Parse cover.csv for 2021-2026 official filing totals AND preserve full amendment history
        # Per TEC data dictionary, infoOnlyFlag=='Y' marks officially superseded/informational reports
        # that MUST be excluded from active current totals, while being preserved in `reportHistory`
        # with `supersededOnReceivedDt` so historical `asOf` cutoffs see the exact filing active on that date.
        print("3) Parsing cover.csv (active totals + point-in-time amendment history)...", flush=True)
        dedup_reports: dict[tuple[str, str, str, str], dict[str, Any]] = {}
        superseded_report_ids: set[str] = set()
        superseded_cover_rows: list[dict[str, Any]] = []
        raw_cover_rows = 0
        info_only_cover_skipped = 0
        with zf.open("cover.csv") as f:
            reader = csv.DictReader(io.TextIOWrapper(f, encoding="utf-8", errors="replace"))
            for row in reader:
                fid = (row.get("filerIdent") or "").strip()
                if fid not in matched_filers:
                    continue
                rid_str = (row.get("reportInfoIdent") or "").strip()
                rid = int(rid_str) if rid_str.isdigit() else 0
                info_only = (row.get("infoOnlyFlag") or "").strip().upper() == "Y"
                p_end = (row.get("periodEndDt") or row.get("filedDt") or row.get("receivedDt") or "").strip()
                cyc = cycle_for_date(p_end)
                p_start = (row.get("periodStartDt") or "").strip()
                rtype = (row.get("reportTypeCd1") or "").strip()
                due_dt = (row.get("dueDt") or "").strip()
                rcv = (row.get("receivedDt") or row.get("filedDt") or "").strip()
                rep_obj = {
                    "filerIdent": fid,
                    "cycle": cyc,
                    "reportInfoIdent": rid,
                    "periodStartDt": p_start,
                    "periodEndDt": p_end,
                    "reportType": rtype,
                    "dueDt": due_dt,
                    "receivedDt": rcv,
                    "totalContrib": parse_money(row.get("totalContribAmount")),
                    "totalExpend": parse_money(row.get("totalExpendAmount")),
                    "cashOnHand": parse_money(row.get("contribsMaintainedAmount")),
                    "hasCashOnHand": bool((row.get("contribsMaintainedAmount") or "").strip()),
                    "loanBalance": parse_money(row.get("loanBalanceAmount")),
                    "hasLoanBalance": bool((row.get("loanBalanceAmount") or "").strip()),
                }
                if info_only:
                    if rid_str:
                        superseded_report_ids.add(rid_str)
                    info_only_cover_skipped += 1
                    if cyc:
                        superseded_cover_rows.append(rep_obj)
                    continue
                if not cyc:
                    continue
                raw_cover_rows += 1
                rkey = (fid, p_start, p_end, rtype)
                prev = dedup_reports.get(rkey)
                if prev is None or (rcv, rid) >= (prev["receivedDt"], prev["reportInfoIdent"]):
                    if prev is not None and prev["reportInfoIdent"]:
                        superseded_report_ids.add(str(prev["reportInfoIdent"]))
                        superseded_cover_rows.append(prev)
                    dedup_reports[rkey] = rep_obj
                elif rid_str:
                    superseded_report_ids.add(rid_str)
                    superseded_cover_rows.append(rep_obj)

        # Build half-open [receivedDt, supersededOnReceivedDt) amendment history
        all_versions_by_filer: dict[str, list[dict[str, Any]]] = defaultdict(list)
        active_by_rkey = dedup_reports
        for rep in dedup_reports.values():
            all_versions_by_filer[rep["filerIdent"]].append({**rep, "_active": True})
        for rep in superseded_cover_rows:
            all_versions_by_filer[rep["filerIdent"]].append({**rep, "_active": False})

        member_report_history: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for fid, vers in all_versions_by_filer.items():
            tkey = filer_to_target[fid]
            actives = [v for v in vers if v["_active"]]
            by_rkey: dict[tuple[str, str, str, str], list[dict[str, Any]]] = defaultdict(list)
            for v in vers:
                by_rkey[(v["filerIdent"], v["periodStartDt"], v["periodEndDt"], v["reportType"])].append(v)
            for v in vers:
                sup_on: str | None = None
                if not v["_active"]:
                    rkey = (v["filerIdent"], v["periodStartDt"], v["periodEndDt"], v["reportType"])
                    later_same = sorted(
                        (x for x in by_rkey[rkey] if (x["receivedDt"], x["reportInfoIdent"]) > (v["receivedDt"], v["reportInfoIdent"])),
                        key=lambda x: (x["receivedDt"], x["reportInfoIdent"]),
                    )
                    if later_same:
                        sup_on = later_same[0]["receivedDt"] or None
                    else:
                        # Handle amendments that changed period bounds or reportTypeCd1 (match dueDt / period overlap)
                        later_act = sorted(
                            (
                                a
                                for a in actives
                                if (a["receivedDt"], a["reportInfoIdent"]) > (v["receivedDt"], v["reportInfoIdent"])
                                and (
                                    (v["dueDt"] and a["dueDt"] == v["dueDt"])
                                    or (v["periodEndDt"] and a["periodEndDt"] == v["periodEndDt"])
                                    or (
                                        v["periodStartDt"]
                                        and a["periodStartDt"]
                                        and v["periodEndDt"]
                                        and a["periodEndDt"]
                                        and not (a["periodEndDt"] < v["periodStartDt"] or a["periodStartDt"] > v["periodEndDt"])
                                    )
                                )
                            ),
                            key=lambda a: (
                                0 if (v["dueDt"] and a["dueDt"] == v["dueDt"]) else 1,
                                a["receivedDt"],
                                a["reportInfoIdent"],
                            ),
                        )
                        if later_act:
                            sup_on = later_act[0]["receivedDt"] or None
                        else:
                            # Fallback: any later active report by same filer, else receivedDt itself
                            any_later = sorted(
                                (a for a in actives if (a["receivedDt"], a["reportInfoIdent"]) > (v["receivedDt"], v["reportInfoIdent"])),
                                key=lambda a: (a["receivedDt"], a["reportInfoIdent"]),
                            )
                            sup_on = (any_later[0]["receivedDt"] if any_later else v["receivedDt"]) or None
                member_report_history[tkey].append(
                    {
                        "filerIdent": fid,
                        "cycle": v["cycle"],
                        "periodStartDt": v["periodStartDt"] or None,
                        "periodEndDt": v["periodEndDt"] or None,
                        "reportType": v["reportType"] or None,
                        "reportInfoIdent": v["reportInfoIdent"],
                        "receivedDt": v["receivedDt"] or None,
                        "supersededOnReceivedDt": sup_on,
                        "raised": round(v["totalContrib"], 2),
                        "spent": round(v["totalExpend"], 2),
                        "cashOnHand": round(v["cashOnHand"], 2) if v["hasCashOnHand"] else None,
                        "loanBalance": round(v["loanBalance"], 2) if v["hasLoanBalance"] else None,
                    }
                )
        for tkey in member_report_history:
            member_report_history[tkey].sort(
                key=lambda x: (x["periodEndDt"] or "", x["receivedDt"] or "", x["reportInfoIdent"])
            )
        print(
            f"   Parsed {raw_cover_rows:,} active cover rows (skipped {info_only_cover_skipped:,} infoOnlyFlag=Y rows) "
            f"-> {len(dedup_reports):,} admitted 2021-2026 filings ({len(superseded_report_ids):,} superseded report IDs excluded; "
            f"{sum(len(v) for v in member_report_history.values()):,} history versions preserved)",
            flush=True,
        )

        # Aggregate cover totals per target AND per individual filerIdent (prevents C3 multi-filer duplication)
        cycle_totals: dict[str, dict[str, dict[str, Any]]] = defaultdict(
            lambda: {
                "2021-2022": {"raised": 0.0, "spent": 0.0, "reports": 0, "latestCashOnHand": None, "latestLoanBalance": None, "latestPeriodEnd": None, "latestReceivedDt": None},
                "2023-2024": {"raised": 0.0, "spent": 0.0, "reports": 0, "latestCashOnHand": None, "latestLoanBalance": None, "latestPeriodEnd": None, "latestReceivedDt": None},
                "2025-2026": {"raised": 0.0, "spent": 0.0, "reports": 0, "latestCashOnHand": None, "latestLoanBalance": None, "latestPeriodEnd": None, "latestReceivedDt": None},
            }
        )
        filer_totals: dict[str, dict[str, Any]] = defaultdict(
            lambda: {
                "raised": 0.0,
                "spent": 0.0,
                "reports": 0,
                "itemizedContribCount": 0,
                "itemizedContribAmount": 0.0,
                "latestPeriodEnd": None,
                "latestReceivedDt": None,
                "latestCashOnHand": None,
                "latestLoanBalance": None,
            }
        )
        latest_overall: dict[str, tuple[str, float | None, float | None, str | None]] = {}
        member_reports: dict[str, list[dict[str, Any]]] = defaultdict(list)

        for rep in sorted(dedup_reports.values(), key=lambda x: (x["periodEndDt"], x["receivedDt"], x["reportInfoIdent"])):
            fid = rep["filerIdent"]
            tkey = filer_to_target[fid]
            member_reports[tkey].append(
                {
                    "filerIdent": fid,
                    "reportInfoIdent": rep["reportInfoIdent"],
                    "cycle": rep["cycle"],
                    "receivedDt": rep["receivedDt"] or None,
                    "periodEndDt": rep["periodEndDt"] or None,
                    "raised": round(rep["totalContrib"], 2),
                    "spent": round(rep["totalExpend"], 2),
                    "cashOnHand": round(rep["cashOnHand"], 2) if rep["hasCashOnHand"] else None,
                    "loanBalance": round(rep["loanBalance"], 2) if rep["hasLoanBalance"] else None,
                }
            )
            cb = cycle_totals[tkey][rep["cycle"]]
            cb["raised"] += rep["totalContrib"]
            cb["spent"] += rep["totalExpend"]
            cb["reports"] += 1
            if cb["latestPeriodEnd"] is None or rep["periodEndDt"] >= cb["latestPeriodEnd"]:
                cb["latestPeriodEnd"] = rep["periodEndDt"]
                if rep["hasCashOnHand"]:
                    cb["latestCashOnHand"] = round(rep["cashOnHand"], 2)
                if rep["hasLoanBalance"]:
                    cb["latestLoanBalance"] = round(rep["loanBalance"], 2)
            if rep["receivedDt"] and (cb["latestReceivedDt"] is None or rep["receivedDt"] > cb["latestReceivedDt"]):
                cb["latestReceivedDt"] = rep["receivedDt"]

            fb = filer_totals[fid]
            fb["raised"] += rep["totalContrib"]
            fb["spent"] += rep["totalExpend"]
            fb["reports"] += 1
            if fb["latestPeriodEnd"] is None or rep["periodEndDt"] >= fb["latestPeriodEnd"]:
                fb["latestPeriodEnd"] = rep["periodEndDt"]
                if rep["hasCashOnHand"]:
                    fb["latestCashOnHand"] = round(rep["cashOnHand"], 2)
                if rep["hasLoanBalance"]:
                    fb["latestLoanBalance"] = round(rep["loanBalance"], 2)
            if rep["receivedDt"] and (fb["latestReceivedDt"] is None or rep["receivedDt"] > fb["latestReceivedDt"]):
                fb["latestReceivedDt"] = rep["receivedDt"]

            prev_ov = latest_overall.get(tkey)
            max_rcv = prev_ov[3] if prev_ov else None
            if rep["receivedDt"] and (max_rcv is None or rep["receivedDt"] > max_rcv):
                max_rcv = rep["receivedDt"]
            if prev_ov is None or rep["periodEndDt"] >= prev_ov[0]:
                latest_overall[tkey] = (
                    rep["periodEndDt"],
                    round(rep["cashOnHand"], 2) if rep["hasCashOnHand"] else (prev_ov[1] if prev_ov else None),
                    round(rep["loanBalance"], 2) if rep["hasLoanBalance"] else (prev_ov[2] if prev_ov else None),
                    max_rcv,
                )
            elif prev_ov[3] != max_rcv:
                latest_overall[tkey] = (prev_ov[0], prev_ov[1], prev_ov[2], max_rcv)

    # 4) Stream all contribs_*.csv in parallel across workers (excluding infoOnlyFlag=Y & superseded reports!)
    with zipfile.ZipFile(ZIP_PATH) as zf:
        contrib_files = sorted(n for n in zf.namelist() if n.startswith("contribs_") and n.endswith(".csv"))

    import concurrent.futures
    import os as _os

    workers = min(8, max(1, (_os.cpu_count() or 4)))
    print(f"4) Streaming {len(contrib_files)} contribs_*.csv shards across {workers} workers (excluding superseded/infoOnlyFlag=Y rows)...", flush=True)

    chunks = [contrib_files[i::workers] for i in range(workers) if contrib_files[i::workers]]

    seen_contrib_ids: set[tuple[str, str]] = set()
    donor_agg: dict[str, dict[str, list[float]]] = defaultdict(lambda: defaultdict(lambda: [0.0, 0]))
    gambling_agg: dict[str, dict[str, list[float]]] = defaultdict(lambda: defaultdict(lambda: [0.0, 0]))
    itemized_counts: dict[str, int] = defaultdict(int)
    itemized_sum: dict[str, float] = defaultdict(float)
    total_itemized_kept = 0
    superseded_contribs_skipped = 0

    with concurrent.futures.ProcessPoolExecutor(max_workers=len(chunks)) as ex:
        futs = [
            ex.submit(_process_contrib_shard_chunk, str(ZIP_PATH), chunk, matched_filers, superseded_report_ids)
            for chunk in chunks
        ]
        for wi, fut in enumerate(concurrent.futures.as_completed(futs), 1):
            w_rows, w_skipped = fut.result()
            superseded_contribs_skipped += w_skipped
            for fid, cid, amt, donor_label, emp in w_rows:
                if cid:
                    dk = (fid, cid)
                    if dk in seen_contrib_ids:
                        continue
                    seen_contrib_ids.add(dk)
                tkey = filer_to_target[fid]
                d_rec = donor_agg[tkey][donor_label]
                d_rec[0] += amt
                d_rec[1] += 1
                itemized_counts[tkey] += 1
                itemized_sum[tkey] += amt
                filer_totals[fid]["itemizedContribCount"] += 1
                filer_totals[fid]["itemizedContribAmount"] += amt
                total_itemized_kept += 1
                haystack = f"{donor_label} {emp}"
                if GAMBLING_DONOR_RE.search(haystack):
                    g_label = donor_label if GAMBLING_DONOR_RE.search(donor_label) else f"{donor_label} ({emp.upper()})"
                    g_rec = gambling_agg[tkey][g_label]
                    g_rec[0] += amt
                    g_rec[1] += 1
            print(
                f"   Merged worker {wi}/{len(chunks)} | {total_itemized_kept:,} active rows "
                f"(skipped {superseded_contribs_skipped:,} superseded) ({time.time()-t0:.1f}s)",
                flush=True,
            )

    # Assemble final sorted records
    members_out = []
    for tkey in sorted(targets.keys()):
        t = targets[tkey]
        raw_filers = target_to_filers.get(tkey) or []
        filers = []
        for fobj in raw_filers:
            fid = fobj["filerIdent"]
            fb = filer_totals.get(fid)
            filers.append(
                {
                    **fobj,
                    "raised": round(fb["raised"], 2) if fb else 0.0,
                    "spent": round(fb["spent"], 2) if fb else 0.0,
                    "reports": fb["reports"] if fb else 0,
                    "itemizedContribCount": fb["itemizedContribCount"] if fb else 0,
                    "itemizedContribAmount": round(fb["itemizedContribAmount"], 2) if fb else 0.0,
                    "latestPeriodEnd": fb["latestPeriodEnd"] if fb else None,
                    "latestReceivedDt": fb["latestReceivedDt"] if fb else None,
                    "latestCashOnHand": fb["latestCashOnHand"] if fb else None,
                    "latestLoanBalance": fb["latestLoanBalance"] if fb else None,
                }
            )
        cycs = cycle_totals.get(tkey)
        cycles_clean = {}
        total_raised = 0.0
        total_spent = 0.0
        total_reports = 0
        if cycs:
            for cname in ("2021-2022", "2023-2024", "2025-2026"):
                c = cycs[cname]
                r_val = round(c["raised"], 2)
                s_val = round(c["spent"], 2)
                total_raised += r_val
                total_spent += s_val
                total_reports += c["reports"]
                cycles_clean[cname] = {
                    "raised": r_val,
                    "spent": s_val,
                    "reports": c["reports"],
                    "latestCashOnHand": c["latestCashOnHand"],
                    "latestLoanBalance": c["latestLoanBalance"],
                    "latestPeriodEnd": c["latestPeriodEnd"],
                    "latestReceivedDt": c["latestReceivedDt"],
                }

        top_donors = [
            {"donor": dn, "amount": round(vals[0], 2), "count": int(vals[1])}
            for dn, vals in sorted(donor_agg.get(tkey, {}).items(), key=lambda x: (-x[1][0], x[0]))[:12]
        ]
        gambling_donors = [
            {"donor": dn, "amount": round(vals[0], 2), "count": int(vals[1])}
            for dn, vals in sorted(gambling_agg.get(tkey, {}).items(), key=lambda x: (-x[1][0], x[0]))[:15]
        ]
        gambling_total = round(sum(x["amount"] for x in gambling_donors), 2)
        ov = latest_overall.get(tkey)

        members_out.append(
            {
                "targetKey": tkey,
                "lrlMemberId": t["lrlMemberId"],
                "seatId90R": t["seatId90R"],
                "fullName": t["fullName"],
                "party": t["party"],
                "is90RMember": t["is90RMember"],
                "status90R": t["status90R"],
                "tecFilers": filers,
                "totals2021To2026": {
                    "raised": round(total_raised, 2),
                    "spent": round(total_spent, 2),
                    "reports": total_reports,
                    "itemizedContribCount": itemized_counts.get(tkey, 0),
                    "itemizedContribAmount": round(itemized_sum.get(tkey, 0.0), 2),
                    "latestPeriodEnd": ov[0] if ov else None,
                    "latestReceivedDt": ov[3] if ov else None,
                    "latestCashOnHand": ov[1] if ov else None,
                    "latestLoanBalance": ov[2] if ov else None,
                    "gamblingIndustryContribAmount": gambling_total,
                    "gamblingIndustryContribCount": sum(x["count"] for x in gambling_donors),
                },
                "byCycle": cycles_clean,
                "reports": member_reports.get(tkey, []),
                "reportHistory": member_report_history.get(tkey, []),
                "topDonors": top_donors,
                "gamblingIndustryDonors": gambling_donors,
            }
        )

    members_with_filers = sum(1 for m in members_out if m["tecFilers"])
    members_with_2021_26_activity = sum(1 for m in members_out if m["totals2021To2026"]["reports"] > 0)
    members_with_gambling_donors = sum(1 for m in members_out if m["totals2021To2026"]["gamblingIndustryContribAmount"] > 0)
    seats90_matched = sum(1 for m in members_out if m["is90RMember"] and m["tecFilers"])
    freshmen_matched = sum(1 for m in members_out if m["status90R"] == "incoming_freshman" and m["tecFilers"])

    payload = {
        "schemaVersion": "texas-stage1-tec-campaign-finance-v1",
        "jurisdiction": "us-tx",
        "cycles": ["2021-2022", "2023-2024", "2025-2026"],
        "collectedAtUtc": fetched_at,
        "stage": "stage_1_evidence_collection",
        "source": {
            "publisher": "Texas Ethics Commission (Official Public Campaign Finance Bulk CSV Archive)",
            "url": TEC_URL,
            "archiveSha256": zip_sha,
            "archiveBytes": zip_bytes,
            "contribShardsProcessed": len(contrib_files),
        },
        "summary": {
            "totalTargetMembers": len(members_out),
            "membersMatchedToTecFiler": members_with_filers,
            "membersWith2021To2026Filings": members_with_2021_26_activity,
            "seats90RMatchedToTecFiler": seats90_matched,
            "incomingFreshmenMatchedToTecFiler": freshmen_matched,
            "uniqueTecFilersLinked": len(matched_filers),
            "deduplicated2021To2026Reports": len(dedup_reports),
            "supersededInfoOnlyCoverRowsExcluded": info_only_cover_skipped,
            "supersededReportIdsExcluded": len(superseded_report_ids),
            "supersededItemizedContribsExcluded": superseded_contribs_skipped,
            "itemized2021To2026ContributionsProcessed": total_itemized_kept,
            "totalRaised2021To2026": round(sum(m["totals2021To2026"]["raised"] for m in members_out), 2),
            "totalSpent2021To2026": round(sum(m["totals2021To2026"]["spent"] for m in members_out), 2),
            "membersWithGamblingIndustryDonors": members_with_gambling_donors,
            "totalGamblingIndustryContribs2021To2026": round(
                sum(m["totals2021To2026"]["gamblingIndustryContribAmount"] for m in members_out), 2
            ),
        },
        "members": members_out,
    }

    OUT_PATH.write_text(json.dumps(payload, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"\nDONE in {time.time()-t0:.1f}s! Wrote {OUT_PATH.relative_to(REPO_ROOT)} ({OUT_PATH.stat().st_size:,} B)")
    print("Summary:", json.dumps(payload["summary"], indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
