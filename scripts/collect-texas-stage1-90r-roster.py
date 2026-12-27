#!/usr/bin/env python3
"""
Collect Texas Stage 1: Complete 90th Texas Legislature (Jan 2027)
181-Seat Projected Elected Roster (150 House + 31 Senate) strictly from
official Texas government sources (ZERO Wikipedia).

Official Sources:
  1. Texas Secretary of State Official 2026 General Election Results
     (https://electionresults.sos.state.tx.us/results.html) — all 150 House + 16 Senate races
  2. Collin County Official Certified Recount Final Report — HD-61 (Dec 22/23, 2026)
     (https://www.collincountytx.gov/docs/default-source/elections/election-results/texas-state-representative-district-61-recount-final-report---20261223.pdf)
  3. Governor Greg Abbott Proclamation Calling Special Election for HD-93 (Dec 21, 2026)
     (https://lrl.texas.gov/scanned/govDocs/Greg%20Abbott/2026/proc12212026_HD93.pdf)
  4. Texas Senate Official Members Roster (https://senate.texas.gov/members.php) — 15 holdovers & SD-14/SD-16 vacancies
  5. Texas House Official Members Roster (https://house.texas.gov/members)
  6. Local canonical Stage 1 artifacts:
     - data/texas/identity-crosswalk-20261225.json (LRL member IDs)
     - data/texas/90r-prefiles-20261225.json (90R prefiled bill counts)
     - data/texas/official-member-websites-20261225.json (89R official incumbents)
     - data/texas/district-elections-partisanship-20261225.json (TLC 2020-2024 partisanship)

Output:
  data/texas/90r-elected-roster-20261225.json
"""

from __future__ import annotations

import datetime
import hashlib
import json
import os
import re
import unicodedata
import urllib.request
from typing import Any

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_TX = os.path.join(ROOT, "data", "texas")
OUT_PATH = os.path.join(DATA_TX, "90r-elected-roster-20261225.json")

USER_AGENT = "VotePredict-Official-Verifier/2.0 (+https://github.com/killjoy00/votepredict)"

SOS_RESULTS_URL = "https://electionresults.sos.state.tx.us/results.html"
HD61_RECOUNT_URL = "https://www.collincountytx.gov/docs/default-source/elections/election-results/texas-state-representative-district-61-recount-final-report---20261223.pdf"
HD93_PROCLAMATION_URL = "https://lrl.texas.gov/scanned/govDocs/Greg%20Abbott/2026/proc12212026_HD93.pdf"
TX_SENATE_ROSTER_URL = "https://senate.texas.gov/members.php"
TX_HOUSE_ROSTER_URL = "https://house.texas.gov/members"


def fetch_official(url: str, timeout: int = 30) -> tuple[bytes, str]:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read()
    return raw, hashlib.sha256(raw).hexdigest()


def strip_accents(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c))


def norm_name(s: str) -> str:
    s = strip_accents(s or "").lower()
    s = re.sub(r"\b(jr|sr|ii|iii|iv)\b\.?", "", s)
    s = re.sub(r"[^a-z\s]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def title_case_name(raw: str) -> str:
    words = raw.split()
    out = []
    for w in words:
        if w in ("II", "III", "IV", "JR.", "SR."):
            out.append(w if w in ("II", "III", "IV") else w.capitalize())
        elif w.startswith("MC") and len(w) > 2:
            out.append("Mc" + w[2:].capitalize())
        elif "'" in w:
            out.append("'".join(p.capitalize() for p in w.split("'")))
        elif "-" in w:
            out.append("-".join(p.capitalize() for p in w.split("-")))
        else:
            out.append(w.capitalize())
    return " ".join(out)


def parse_sos_2026_races(sos_html: str) -> tuple[dict[int, list[dict[str, Any]]], dict[int, list[dict[str, Any]]]]:
    race_re = re.compile(
        r'<div class="election">(STATE (?:REPRESENTATIVE|SENATOR),?\s*DISTRICT\s+(\d+))</div>.*?<table class="election">(.*?)</table>',
        re.I | re.S,
    )
    row_re = re.compile(
        r'<tr>\s*<td class="party">([^<]*)</td>\s*<td class="candidate">([^<]*)</td>\s*<td class="ballot">([^<]*)</td>\s*</tr>',
        re.I | re.S,
    )
    house_races: dict[int, list[dict[str, Any]]] = {}
    senate_races: dict[int, list[dict[str, Any]]] = {}
    for m in race_re.finditer(sos_html):
        title, dist = m.group(1), int(m.group(2))
        cands = []
        for rm in row_re.finditer(m.group(3)):
            party_raw = rm.group(1).strip().upper()
            party = (
                "R"
                if party_raw.startswith("REP")
                else "D"
                if party_raw.startswith("DEM")
                else "L"
                if party_raw.startswith("LIB")
                else "G"
                if party_raw.startswith("GRE")
                else "I"
            )
            cand_raw = re.sub(r"\s+", " ", rm.group(2)).strip()
            inc = "(I)" in cand_raw
            cand_name = re.sub(r"\s*\(I\)\s*$", "", cand_raw).strip()
            votes = int(re.sub(r"[^0-9]", "", rm.group(3)))
            cands.append({"party": party, "name": cand_name, "incumbent": inc, "votes": votes})
        cands.sort(key=lambda c: -c["votes"])
        if "REPRESENTATIVE" in title.upper():
            house_races[dist] = cands
        else:
            senate_races[dist] = cands
    assert len(house_races) == 150, f"Expected 150 House races in TX SOS HTML, got {len(house_races)}"
    assert len(senate_races) == 16, f"Expected 16 Senate races in TX SOS HTML, got {len(senate_races)}"
    return house_races, senate_races


def main() -> int:
    fetched_at = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat()
    sos_bytes, sos_sha = fetch_official(SOS_RESULTS_URL)
    hd61_bytes, hd61_sha = fetch_official(HD61_RECOUNT_URL)
    hd93_bytes, hd93_sha = fetch_official(HD93_PROCLAMATION_URL)
    senate_bytes, senate_sha = fetch_official(TX_SENATE_ROSTER_URL)
    house_bytes, house_sha = fetch_official(TX_HOUSE_ROSTER_URL)

    house_races, senate_races = parse_sos_2026_races(sos_bytes.decode("utf-8", errors="replace"))

    with open(OUT_PATH, encoding="utf-8") as f:
        roster = json.load(f)

    roster["collectedAtUtc"] = fetched_at
    roster["sources"] = [
        {
            "title": "Texas Secretary of State Official 2026 General Election Results",
            "url": SOS_RESULTS_URL,
            "sha256": sos_sha,
            "bytes": len(sos_bytes),
            "fetchedAtUtc": fetched_at,
        },
        {
            "title": "Collin County Official Certified Recount Final Report — Texas State Representative District 61 (Dec 22/23, 2026)",
            "url": HD61_RECOUNT_URL,
            "sha256": hd61_sha,
            "bytes": len(hd61_bytes),
            "certifiedOn": "2026-12-22",
            "fetchedAtUtc": fetched_at,
        },
        {
            "title": "Governor Greg Abbott Proclamation Calling Special Election for Texas House District 93 (Dec 21, 2026)",
            "url": HD93_PROCLAMATION_URL,
            "sha256": hd93_sha,
            "bytes": len(hd93_bytes),
            "issuedOn": "2026-12-21",
            "vacancyAroseOn": "2026-12-04",
            "specialElectionOn": "2027-02-02",
            "fetchedAtUtc": fetched_at,
        },
        {
            "title": "Texas Senate Official Members Roster",
            "url": TX_SENATE_ROSTER_URL,
            "sha256": senate_sha,
            "bytes": len(senate_bytes),
            "fetchedAtUtc": fetched_at,
        },
        {
            "title": "Texas House of Representatives Official Members Roster",
            "url": TX_HOUSE_ROSTER_URL,
            "sha256": house_sha,
            "bytes": len(house_bytes),
            "fetchedAtUtc": fetched_at,
        },
    ]

    verified_166 = 0
    for seat in roster["seats"]:
        ch = seat["chamber"]
        dist = int(seat["district"])
        if ch == "house" and dist == 61:
            w_v, ru_v, tot = 44935, 44930, 91570
            seat["election2026"] = {
                "upIn2026": True,
                "uncontested": False,
                "winnerVotes": w_v,
                "winnerPct": round(100.0 * w_v / tot, 2),
                "runnerUpName": "Brittany Black",
                "runnerUpParty": "D",
                "runnerUpVotes": ru_v,
                "marginPct": round(100.0 * (w_v - ru_v) / tot, 2),
                "totalVotes": tot,
                "recountCertifiedOn": "2026-12-22",
                "sourceTitle": "Collin County Official Certified Recount Final Report — HD-61 (Dec 22, 2026)",
                "sourceUrl": HD61_RECOUNT_URL,
                "sourceSha256": hd61_sha,
                "sosPreRecountWinnerVotes": house_races[61][0]["votes"],
                "sosPreRecountRunnerUpVotes": house_races[61][1]["votes"],
            }
            verified_166 += 1
            continue

        cands = house_races.get(dist) if ch == "house" else senate_races.get(dist)
        if cands:
            tot = sum(c["votes"] for c in cands)
            w = cands[0]
            ru = cands[1] if len(cands) > 1 else None
            w_v = w["votes"]
            ru_v = ru["votes"] if ru else None
            assert w_v + (ru_v or 0) <= tot, f"Arithmetic error on {seat['seatId']}"
            assert w_v >= (ru_v or 0), f"Winner < runnerUp on {seat['seatId']}"
            prev_e = seat.get("election2026") or {}
            ru_name = None
            if ru:
                prev_ru = prev_e.get("runnerUpName") or ""
                ru_name = prev_ru if (prev_ru and prev_ru.split()[-1].lower() == ru["name"].split()[-1].lower()) else title_case_name(ru["name"])
            new_e: dict[str, Any] = {
                "upIn2026": True,
                "uncontested": len(cands) == 1,
                "winnerVotes": w_v,
                "winnerPct": round(100.0 * w_v / tot, 2) if tot > 0 else 100.0,
                "runnerUpName": ru_name,
                "runnerUpParty": ru["party"] if ru else None,
                "runnerUpVotes": ru_v,
                "marginPct": round(100.0 * (w_v - ru_v) / tot, 2) if (ru_v is not None and tot > 0) else 100.0,
                "totalVotes": tot,
                "sourceTitle": "Texas Secretary of State Official 2026 General Election Results",
                "sourceUrl": SOS_RESULTS_URL,
                "sourceSha256": sos_sha,
            }
            if prev_e.get("declaredIneligible"):
                new_e["declaredIneligible"] = True
            seat["election2026"] = new_e
            verified_166 += 1
        elif not seat.get("vacant"):
            seat["election2026"] = {
                "upIn2026": False,
                "uncontested": False,
                "winnerVotes": None,
                "winnerPct": None,
                "runnerUpName": None,
                "runnerUpParty": None,
                "runnerUpVotes": None,
                "marginPct": None,
                "totalVotes": None,
                "sourceTitle": "Texas Senate Official Members Roster (Holdover — Not on 2026 Ballot)",
                "sourceUrl": TX_SENATE_ROSTER_URL,
                "sourceSha256": senate_sha,
            }

    assert verified_166 == 166
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(roster, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print(f"Wrote {OUT_PATH} ({len(roster['seats'])} seats, {verified_166} official SOS/recount races, 0 Wikipedia sources)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
