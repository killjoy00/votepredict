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

import argparse
import html
import subprocess
from pathlib import Path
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


# Reviewed short forms for full SOS ballot names. Never use an existing winner as a fallback.
DISPLAY_ALIASES = {   'AJ LOUDERBACK': 'AJ Louderback',
    'ANA-MARIA RODRIGUEZ RAMOS': 'Ana-Maria Ramos',
    'ARMANDO LUCIO WALLE': 'Armando Walle',
    'ARMANDO MANDO MARTINEZ': 'Armando Martinez',
    'BARBARA GERVIN HAWKINS': 'Barbara Gervin-Hawkins',
    'BORRIS L. MILES': 'Borris Miles',
    'BRENT A. MONEY': 'Brent Money',
    'BRETT W. LIGON': 'Brett Ligon',
    'CODY THANE VASUT': 'Cody Vasut',
    "DENNIS 'GOOSE' GEESAMAN": 'Dennis "Goose" Geesaman',
    'EDDIE MORALES, JR': 'Eddie Morales',
    "ELIZABETH 'LIZ' CAMPOS": 'Elizabeth Campos',
    'ERIN ELIZABETH GAMEZ': 'Erin Gamez',
    'HAROLD V. DUTTON, JR': 'Harold Dutton Jr.',
    'J.M. LOZANO': 'José Manuel Lozano',
    'JAMES B. FRANK': 'James Frank',
    'JANET TYCELIA DUDDING': 'Janet Dudding',
    'JESSICA GONZALEZ': 'Jessica González',
    'JOHN H. BUCY, III': 'John Bucy III',
    'JOSE MENENDEZ': 'José Menéndez',
    'LOIS W. KOLKHORST': 'Lois Kolkhorst',
    'MANO DEAYALA': 'Mano DeAyala',
    "MARIA LUISA 'LULU' FLORES": 'Lulu Flores',
    'MARY E GONZALEZ': 'Mary González',
    'MIHAELA ELIZABETH PLESA': 'Mihaela Plesa',
    'ODUS E. EVBAGHARU': 'Odus Evbagharu',
    "OZIEL 'OZZIE' OCHOA, JR": 'Oziel Ochoa',
    'RAFAEL ANCHIA': 'Rafael Anchía',
    'RAMON ROMERO, JR': 'Ramon Romero Jr.',
    'RHETTA ANDREWS BOWERS': 'Rhetta Bowers',
    'RICHARD PENA RAYMOND': 'Richard Raymond',
    'SAMANTHA LOPEZ-RESENDEZ': 'Samantha Lopez Resendez',
    'SANDY IBANEZ': 'Sandy Ibáñez',
    'SERGIO MUÑOZ, JR': 'Sergio Muñoz',
    'STEPHANIE GUERRERO SAENZ': 'Stephanie Guerrero Sáenz',
    'TERRI LEO WILSON': 'Terri Leo-Wilson',
    'TERRY M. WILSON': 'Terry Wilson',
    "VINCENT 'VINCE' PEREZ": 'Vincent Perez'}


def recount_candidates(raw: bytes) -> list[dict[str, Any]]:
    if hashlib.sha256(raw).hexdigest() != "b15e60322680960dbd35a66eabc40d1bcc874a61a0f4f833568d16f037400474":
        raise ValueError("Review changed certified HD-61 report before updating the roster")
    text = subprocess.check_output(["pdftotext", "-layout", "-f", "1", "-l", "1", "-", "-"], input=raw).decode()
    rows = re.findall(r"^\s*(REP|DEM|GRN|LIB) +(.+?) +([0-9,]+) +", text, re.M)
    total = re.search(r"Votes Cast +([0-9,]+)", text)
    out = sorted([dict(party=party[0], name=name.strip().upper(), votes=int(votes.replace(",", "")))
                  for party, name, votes in rows], key=lambda x: -x["votes"])
    if len(out) != 3 or not total or sum(c["votes"] for c in out) != int(total[1].replace(",", "")):
        raise ValueError("HD-61 recount totals did not reconcile")
    return out


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path, default=Path(OUT_PATH), help="Seat, service and district metadata")
    parser.add_argument("--output", type=Path, default=Path(OUT_PATH))
    args = parser.parse_args()
    fetched_at = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat()
    sos_bytes, sos_sha = fetch_official(SOS_RESULTS_URL)
    hd61_bytes, hd61_sha = fetch_official(HD61_RECOUNT_URL)
    hd93_bytes, hd93_sha = fetch_official(HD93_PROCLAMATION_URL)
    senate_bytes, senate_sha = fetch_official(TX_SENATE_ROSTER_URL)
    house_bytes, house_sha = fetch_official(TX_HOUSE_ROSTER_URL)

    house_races, senate_races = parse_sos_2026_races(sos_bytes.decode("utf-8", errors="replace"))

    with open(args.input, encoding="utf-8") as f:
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

    if hd93_sha != "4134a30f3eeda380d6b131dfe1e40d8172a8f967321ae3178cc263319fc1d895":
        raise ValueError("Review changed HD-93 vacancy proclamation")
    recount = recount_candidates(hd61_bytes)
    senators = {int(d): html.unescape(name) for d, name in
                re.findall(r'member\.php\?d=(\d+)">([^<]+)</a>', senate_bytes.decode("utf-8"))}
    members = json.loads((Path(DATA_TX) / "identity-crosswalk-20261225.json").read_text())["members"]
    by_id = {m["lrlMemberId"]: m for m in members}
    verified_166 = 0
    seen = set()
    for seat in roster["seats"]:
        ch, dist = seat["chamber"], int(seat["district"])
        sid = seat["seatId"]
        if ch not in ("house", "senate") or sid != (f"TX-H-{dist:03}" if ch == "house" else f"TX-S-{dist:02}") or sid in seen:
            raise ValueError(f"Invalid seat {sid}")
        seen.add(sid)
        vacant = sid in {"TX-H-093", "TX-S-14", "TX-S-16"}
        if vacant != seat["vacant"] or vacant != (seat["status"] == "vacant_pending_special"):
            raise ValueError(f"Review vacancy and service metadata for {sid}")
        cands = house_races.get(dist) if ch == "house" else senate_races.get(dist)
        if sid == "TX-H-061":
            cands = recount
        if vacant:
            seat.update(electedMemberName=None, party=None)
        elif cands:
            name = cands[0]["name"]
            seat.update(electedMemberName=DISPLAY_ALIASES.get(name, title_case_name(name)), party=cands[0]["party"])
        else:
            # Holdovers have no 2026 race. Check the senator against the district and the LRL record.
            member = by_id[seat["lrlMemberId"]]
            name = senators[dist]
            if (ch != "senate" or member["sessionSeats"]["89R"] != {"district": dist, "chamber": "senate"}
                    or norm_name(name) != norm_name(member["fullName"])):
                raise ValueError(f"Unverified Senate holdover {sid}")
            seat.update(electedMemberName=name, party=member["party"])
        if cands:
            tot = sum(c["votes"] for c in cands)
            w = cands[0]
            ru = cands[1] if len(cands) > 1 else None
            w_v = w["votes"]
            ru_v = ru["votes"] if ru else None
            assert w_v + (ru_v or 0) <= tot, f"Arithmetic error on {seat['seatId']}"
            assert w_v >= (ru_v or 0), f"Winner < runnerUp on {seat['seatId']}"
            ru_name = title_case_name(ru["name"]) if ru else None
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
            if sid == "TX-H-093":
                new_e["declaredIneligible"] = True
            if sid == "TX-H-061":
                new_e.update(sourceTitle=roster["sources"][1]["title"], sourceUrl=HD61_RECOUNT_URL,
                             sourceSha256=hd61_sha, recountCertifiedOn="2026-12-22",
                             sosPreRecountWinnerVotes=house_races[61][0]["votes"],
                             sosPreRecountRunnerUpVotes=house_races[61][1]["votes"])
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

    if verified_166 != 166 or len(seen) != 181:
        raise ValueError("Missing official races or districts")
    # Fail closed if a new identity would invalidate the independently reviewed LRL/seat joins.
    bindings = [(x["seatId"], x["electedMemberName"], x["party"], x["status"], x["lrlMemberId"])
                for x in sorted(roster["seats"], key=lambda x: x["seatId"])]
    fingerprint = hashlib.sha256(json.dumps(bindings).encode()).hexdigest()
    if fingerprint != "147bcce1affeb9b56f62a47fe84859a4668b08d945dc1c9e9183396df31191dc":
        raise ValueError(f"Review changed election-to-LRL bindings: {fingerprint}")
    with open(os.path.join(DATA_TX, "bill-role-bindings.json"), encoding="utf-8") as f:
        aliases = json.load(f)["aliases"]
    with open(os.path.join(DATA_TX, "90r-prefiles-20261225.json"), encoding="utf-8") as f:
        bills = json.load(f)["bills"]
    counts = {seat["seatId"]: 0 for seat in roster["seats"]}
    for bill in bills:
        for sid in {aliases[f"90R:{bill['chamber']}:{n}"] for n in bill["authors"] if n != "et al."}:
            counts[sid] += 1
    for seat in roster["seats"]:
        seat["filed90RBillCount"] = counts[seat["seatId"]]
    with open(args.output, "w", encoding="utf-8") as f:
        json.dump(roster, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print(f"Wrote {args.output} ({len(roster['seats'])} seats, {verified_166} official SOS/recount races, 0 Wikipedia sources)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
