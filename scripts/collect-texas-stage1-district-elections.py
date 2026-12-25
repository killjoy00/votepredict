#!/usr/bin/env python3
"""
Collect Texas Stage 1 Gap 1: Official Texas Legislative Council (TLC)
District Election Results & Partisanship for all 181 Texas legislative districts
(150 House districts PLANH2316 + 31 Senate districts PLANS2168) across
the 2024, 2022, and 2020 general elections.

Uses /usr/bin/python3 (with python3-xlrd) to parse official BIFF8 .xls files
directly from https://data.capitol.texas.gov/.

Output:
  data/texas/district-elections-partisanship-20261225.json
"""

import datetime
import hashlib
import json
import os
import re
import urllib.request
import xlrd

OUT_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "data",
    "texas",
    "district-elections-partisanship-20261225.json",
)

SOURCES = [
    {
        "chamber": "house",
        "plan": "PLANH2316",
        "year": 2024,
        "election": "2024 General Election",
        "url": "https://data.capitol.texas.gov/dataset/71af633c-21bf-42cf-ad48-4fe95593a897/resource/30c0c5b7-c512-4a94-af01-afdcff39baf5/download/planh2316_r206_election24g.xls",
    },
    {
        "chamber": "house",
        "plan": "PLANH2316",
        "year": 2022,
        "election": "2022 General Election",
        "url": "https://data.capitol.texas.gov/dataset/71af633c-21bf-42cf-ad48-4fe95593a897/resource/2a562276-2ea9-4083-a702-b82105ac6a9d/download/planh2316_r206_election22g.xls",
    },
    {
        "chamber": "house",
        "plan": "PLANH2316",
        "year": 2020,
        "election": "2020 General Election",
        "url": "https://data.capitol.texas.gov/dataset/71af633c-21bf-42cf-ad48-4fe95593a897/resource/ee2b3b92-2c8f-4b55-bcca-136cf4db5ad7/download/planh2316r206_20g.xls",
    },
    {
        "chamber": "senate",
        "plan": "PLANS2168",
        "year": 2024,
        "election": "2024 General Election",
        "url": "https://data.capitol.texas.gov/dataset/70836384-f10c-423d-a36e-748d7e000872/resource/e3eda2c0-627e-4c29-b1bd-35c55f594800/download/plans2168_r206_election24g.xls",
    },
    {
        "chamber": "senate",
        "plan": "PLANS2168",
        "year": 2022,
        "election": "2022 General Election",
        "url": "https://data.capitol.texas.gov/dataset/70836384-f10c-423d-a36e-748d7e000872/resource/f423a696-46b8-457b-a65d-624207fe5246/download/plans2168_r206_election22g.xls",
    },
    {
        "chamber": "senate",
        "plan": "PLANS2168",
        "year": 2020,
        "election": "2020 General Election",
        "url": "https://data.capitol.texas.gov/dataset/70836384-f10c-423d-a36e-748d7e000872/resource/5f554ff3-9ca5-47ea-912f-8e58d74cb94b/download/plans2168r206_20g.xls",
    },
]


def fetch_bytes(url: str) -> bytes:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "VotePredict-Research/1.0 (https://github.com/killjoy00/votepredict)"},
    )
    with urllib.request.urlopen(req, timeout=45) as resp:
        return resp.read()


def clean_str(v) -> str:
    return re.sub(r"\s+", " ", str(v)).strip()


def normalize_race_key(office: str) -> str:
    o = office.upper().strip()
    mapping = {
        "PRESIDENT": "president",
        "U.S. SEN": "us_senate",
        "GOVERNOR": "governor",
        "LT. GOVERNOR": "lt_governor",
        "ATTORNEY GEN": "attorney_general",
        "COMPTROLLER": "comptroller",
        "LAND COMM": "land_commissioner",
        "AG COMM": "ag_commissioner",
        "RR COMM 1": "railroad_commissioner_1",
        "RR COMM 2": "railroad_commissioner_2",
        "RR COMM 3": "railroad_commissioner_3",
    }
    if o in mapping:
        return mapping[o]
    return re.sub(r"[^a-z0-9]+", "_", o.lower()).strip("_")


def parse_district_key(val):
    if isinstance(val, (int, float)):
        return str(int(round(val)))
    s = clean_str(val).upper()
    if s == "STATE":
        return "STATE"
    if re.fullmatch(r"\d+(\.0+)?", s):
        return str(int(float(s)))
    return None


def parse_sheet1(sh):
    """Parse Sheet1: District, Total VR, SSVR-T, Turnout Total, TO/VR."""
    header_row = None
    for r in range(min(20, sh.nrows)):
        row_vals = [clean_str(sh.cell_value(r, c)).upper() for c in range(sh.ncols)]
        if "DISTRICT" in row_vals:
            header_row = r
            break
    if header_row is None:
        raise RuntimeError("Could not find District header in Sheet1")

    dist_col = next(
        c for c in range(sh.ncols) if clean_str(sh.cell_value(header_row, c)).upper() == "DISTRICT"
    )

    out = {}
    for r in range(header_row + 1, sh.nrows):
        dkey = parse_district_key(sh.cell_value(r, dist_col))
        if not dkey:
            continue
        # Collect numeric cells after dist_col in order: [VR_Total, SSVR_T, Turnout_Total, TO_VR]
        nums = [
            sh.cell_value(r, c)
            for c in range(dist_col + 1, sh.ncols)
            if isinstance(sh.cell_value(r, c), (int, float))
        ]
        if len(nums) >= 4:
            out[dkey] = {
                "voterRegistration": int(round(nums[0])),
                "ssvrShare": round(float(nums[1]), 6),
                "turnoutTotal": int(round(nums[2])),
                "turnoutRate": round(float(nums[3]), 6),
            }
    return out


def parse_sheet2(sh):
    """Parse Sheet2: Statewide race vote counts & shares per district."""
    office_row = None
    cand_row = None
    state_row = None
    dist_col = None

    for r in range(min(20, sh.nrows)):
        for c in range(min(5, sh.ncols)):
            v = clean_str(sh.cell_value(r, c)).upper()
            if v == "DISTRICT":
                office_row = r
                dist_col = c
            elif v == "STATE":
                state_row = r
                if dist_col is None:
                    dist_col = c

    if office_row is None or state_row is None or dist_col is None:
        raise RuntimeError(f"Could not locate headers in Sheet2: office={office_row}, state={state_row}")

    # Find candidate row (row immediately below office_row containing '-D' or '-R')
    for r in range(office_row + 1, state_row):
        row_txt = " ".join(clean_str(sh.cell_value(r, c)) for c in range(sh.ncols))
        if re.search(r"-(D|R)\b", row_txt):
            cand_row = r
            break
    if cand_row is None:
        raise RuntimeError("Could not locate candidate header row in Sheet2")

    # Map every column >= dist_col+1 to its active office header
    col_office = {}
    current_office = None
    for c in range(dist_col + 1, sh.ncols):
        o = clean_str(sh.cell_value(office_row, c))
        if o:
            current_office = o
        col_office[c] = current_office

    # Locate candidate columns: each candidate has a label cell (e.g., 'Harris-D')
    # and in state_row, that column has integer vote count (>10) and the next numeric cell
    # before the next candidate label has share (0..1).
    cand_starts = []
    for c in range(dist_col + 1, sh.ncols):
        label = clean_str(sh.cell_value(cand_row, c))
        if label:
            m = re.match(r"^(.*?)-([A-Z])$", label)
            if m:
                cand_name, party = m.group(1).strip(), m.group(2)
            else:
                cand_name, party = label, "O"
            cand_starts.append((c, col_office.get(c) or "UNKNOWN", cand_name, party))

    # Determine vote_col and share_col for each candidate using state_row
    cand_defs = []
    for idx, (start_c, office, cand_name, party) in enumerate(cand_starts):
        end_c = cand_starts[idx + 1][0] if idx + 1 < len(cand_starts) else sh.ncols
        vote_c = None
        share_c = None
        for c in range(start_c, end_c):
            v = sh.cell_value(state_row, c)
            if isinstance(v, (int, float)):
                if vote_c is None:
                    vote_c = c
                elif share_c is None:
                    share_c = c
        if vote_c is not None:
            cand_defs.append(
                {
                    "officeRaw": office,
                    "raceKey": normalize_race_key(office),
                    "candidate": cand_name,
                    "party": party,
                    "voteCol": vote_c,
                    "shareCol": share_c,
                }
            )

    out = {}
    for r in range(state_row, sh.nrows):
        dkey = parse_district_key(sh.cell_value(r, dist_col))
        if not dkey:
            continue
        races = {}
        for cd in cand_defs:
            rk = cd["raceKey"]
            if rk not in races:
                races[rk] = {
                    "office": cd["officeRaw"],
                    "candidates": [],
                    "demVotes": 0,
                    "repVotes": 0,
                    "otherVotes": 0,
                    "totalVotes": 0,
                }
            votes_val = sh.cell_value(r, cd["voteCol"])
            votes = int(round(votes_val)) if isinstance(votes_val, (int, float)) else 0
            share_val = sh.cell_value(r, cd["shareCol"]) if cd["shareCol"] is not None else None
            share = round(float(share_val), 6) if isinstance(share_val, (int, float)) else None
            races[rk]["candidates"].append(
                {
                    "name": cd["candidate"],
                    "party": cd["party"],
                    "votes": votes,
                    "share": share,
                }
            )
            if cd["party"] == "D":
                races[rk]["demVotes"] += votes
            elif cd["party"] == "R":
                races[rk]["repVotes"] += votes
            else:
                races[rk]["otherVotes"] += votes
            races[rk]["totalVotes"] += votes

        # Compute clean two-party shares & margin
        for rk, rdata in races.items():
            two_party = rdata["demVotes"] + rdata["repVotes"]
            if two_party > 0:
                d2 = rdata["demVotes"] / two_party
                r2 = rdata["repVotes"] / two_party
                rdata["demTwoPartyShare"] = round(d2, 6)
                rdata["repTwoPartyShare"] = round(r2, 6)
                rdata["repMinusDemMarginPct"] = round((r2 - d2) * 100.0, 2)
            else:
                rdata["demTwoPartyShare"] = None
                rdata["repTwoPartyShare"] = None
                rdata["repMinusDemMarginPct"] = None

        out[dkey] = races

    return out


def compute_summary_metrics(elections_by_year):
    """Compute concise partisan index across 2020, 2022, 2024 top-of-ticket races."""
    summary = {}

    def get_race(yr, rk):
        return elections_by_year.get(str(yr), {}).get("races", {}).get(rk)

    top_races = [
        ("2024", "president", "pres2024RepMinusDemPct"),
        ("2024", "us_senate", "sen2024RepMinusDemPct"),
        ("2022", "governor", "gov2022RepMinusDemPct"),
        ("2022", "lt_governor", "ltGov2022RepMinusDemPct"),
        ("2020", "president", "pres2020RepMinusDemPct"),
        ("2020", "us_senate", "sen2020RepMinusDemPct"),
    ]
    margins = []
    for yr, rk, field in top_races:
        r = get_race(yr, rk)
        val = r.get("repMinusDemMarginPct") if r else None
        summary[field] = val
        if val is not None:
            margins.append(val)

    # Statewide average two-party margin across all races in 2024 and across 2020-2024 top-of-ticket
    r24 = elections_by_year.get("2024", {}).get("races", {})
    r24_margins = [v["repMinusDemMarginPct"] for v in r24.values() if v.get("repMinusDemMarginPct") is not None]
    summary["avg2024AllStatewideRepMinusDemPct"] = (
        round(sum(r24_margins) / len(r24_margins), 2) if r24_margins else None
    )
    summary["composite2020To2024TopTicketRepMinusDemPct"] = (
        round(sum(margins) / len(margins), 2) if margins else None
    )
    if summary["pres2024RepMinusDemPct"] is not None and summary["pres2020RepMinusDemPct"] is not None:
        summary["presShift2020To2024RepPct"] = round(
            summary["pres2024RepMinusDemPct"] - summary["pres2020RepMinusDemPct"], 2
        )
    else:
        summary["presShift2020To2024RepPct"] = None

    if summary["composite2020To2024TopTicketRepMinusDemPct"] is not None:
        m = summary["composite2020To2024TopTicketRepMinusDemPct"]
        if m >= 10.0:
            lean = "safe_r"
        elif m >= 5.0:
            lean = "likely_r"
        elif m > 0.0:
            lean = "lean_r"
        elif m > -5.0:
            lean = "lean_d"
        elif m > -10.0:
            lean = "likely_d"
        else:
            lean = "safe_d"
        summary["partisanBand"] = lean
    else:
        summary["partisanBand"] = None

    return summary


def main():
    fetched_at = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat()
    source_records = []
    districts = {}  # key: f"{chamber}:{district_num}" -> record
    statewide_baseline = {"house_plan_state": {}, "senate_plan_state": {}}

    for src in SOURCES:
        raw = fetch_bytes(src["url"])
        sha = hashlib.sha256(raw).hexdigest()
        wb = xlrd.open_workbook(file_contents=raw)
        s1 = parse_sheet1(wb.sheet_by_index(0))
        s2 = parse_sheet2(wb.sheet_by_index(1))

        expected = 150 if src["chamber"] == "house" else 31
        numeric_keys = sorted(
            [int(k) for k in s2.keys() if k.isdigit()]
        )
        assert len(numeric_keys) == expected, (
            f"{src['plan']} {src['year']}: expected {expected} districts, got {len(numeric_keys)}"
        )

        race_names = sorted(s2["STATE"].keys())
        source_records.append(
            {
                "chamber": src["chamber"],
                "plan": src["plan"],
                "year": src["year"],
                "election": src["election"],
                "url": src["url"],
                "sha256": sha,
                "bytes": len(raw),
                "districtCount": len(numeric_keys),
                "raceCount": len(race_names),
                "races": race_names,
                "fetchedAt": fetched_at,
            }
        )

        # Save STATE baseline
        state_bucket = "house_plan_state" if src["chamber"] == "house" else "senate_plan_state"
        statewide_baseline[state_bucket][str(src["year"])] = {
            "turnout": s1.get("STATE"),
            "races": s2.get("STATE"),
        }

        for dnum in numeric_keys:
            dstr = str(dnum)
            key = f"{src['chamber']}:{dnum}"
            if key not in districts:
                districts[key] = {
                    "chamber": src["chamber"],
                    "district": dnum,
                    "plan": src["plan"],
                    "elections": {},
                }
            districts[key]["elections"][str(src["year"])] = {
                "turnout": s1.get(dstr),
                "races": s2.get(dstr),
            }

    # Finalize sorted district list + partisan summaries
    district_list = []
    for chamber in ("house", "senate"):
        max_d = 150 if chamber == "house" else 31
        for dnum in range(1, max_d + 1):
            rec = districts[f"{chamber}:{dnum}"]
            rec["partisanship"] = compute_summary_metrics(rec["elections"])
            district_list.append(rec)

    payload = {
        "schemaVersion": "tx-stage1-district-elections-v1",
        "generatedAt": fetched_at,
        "publisher": "Texas Legislative Council (data.capitol.texas.gov, Red-206 Election Analysis)",
        "plans": {"house": "PLANH2316", "senate": "PLANS2168"},
        "coverage": {
            "totalDistricts": len(district_list),
            "houseDistricts": sum(1 for d in district_list if d["chamber"] == "house"),
            "senateDistricts": sum(1 for d in district_list if d["chamber"] == "senate"),
            "electionYears": [2020, 2022, 2024],
            "sourceFiles": len(source_records),
        },
        "sources": source_records,
        "statewideBaseline": {
            "housePlan2024President": statewide_baseline["house_plan_state"]["2024"]["races"].get("president"),
            "housePlan2024UsSenate": statewide_baseline["house_plan_state"]["2024"]["races"].get("us_senate"),
            "housePlan2022Governor": statewide_baseline["house_plan_state"]["2022"]["races"].get("governor"),
            "housePlan2020President": statewide_baseline["house_plan_state"]["2020"]["races"].get("president"),
        },
        "districts": district_list,
    }

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, separators=(",", ":"), ensure_ascii=False)
        f.write("\n")

    print(
        f"Wrote {OUT_PATH}: {payload['coverage']['totalDistricts']} districts "
        f"({payload['coverage']['houseDistricts']} House, {payload['coverage']['senateDistricts']} Senate), "
        f"size={os.path.getsize(OUT_PATH):,} bytes"
    )
    # Spot check
    for d in [district_list[0], district_list[111], district_list[150]]:
        print(
            f"  Sample {d['chamber'].upper()} {d['district']}: "
            f"Pres24={d['partisanship']['pres2024RepMinusDemPct']}%, "
            f"Gov22={d['partisanship']['gov2022RepMinusDemPct']}%, "
            f"Pres20={d['partisanship']['pres2020RepMinusDemPct']}%, "
            f"band={d['partisanship']['partisanBand']}"
        )


if __name__ == "__main__":
    main()
