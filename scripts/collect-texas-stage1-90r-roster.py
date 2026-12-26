#!/usr/bin/env python3
"""
Collect Texas Stage 1 Gap 2: Complete 90th Texas Legislature (Jan 2027)
181-Seat Elected Roster (150 House + 31 Senate).

Sources:
  1. Wikipedia: 2026_Texas_House_of_Representatives_election (all 150 districts)
  2. Wikipedia: 2026_Texas_Senate_election (all 16 districts up in Nov 2026)
  3. Wikipedia: Texas_Senate (current holdovers + Dec 2026 vacancies in SD-14 & SD-16)
  4. Cross-linked against local Stage 1 canonical artifacts:
     - data/texas/identity-crosswalk-20261225.json (LRL member IDs)
     - data/texas/90r-prefiles-20261225.json (90R prefiled bill counts)
     - data/texas/official-member-websites-20261225.json (89R official incumbents)
     - data/texas/district-elections-partisanship-20261225.json (TLC 2020-2024 partisanship)

Output:
  data/texas/90r-elected-roster-20261225.json
"""

import datetime
import hashlib
import json
import os
import re
import unicodedata
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_TX = os.path.join(ROOT, "data", "texas")
OUT_PATH = os.path.join(DATA_TX, "90r-elected-roster-20261225.json")

WIKI_PAGES = [
    "2026_Texas_House_of_Representatives_election",
    "2026_Texas_Senate_election",
    "Texas_Senate",
]


def fetch_wiki(title: str):
    url = f"https://en.wikipedia.org/w/api.php?action=parse&page={title}&prop=wikitext|revid&format=json"
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "VotePredict-Research/1.0 (https://github.com/killjoy00/votepredict)"},
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        raw = resp.read()
    data = json.loads(raw.decode("utf-8"))
    wt = data["parse"]["wikitext"]["*"]
    return {
        "title": title,
        "url": f"https://en.wikipedia.org/wiki/{title}",
        "apiUrl": url,
        "revid": data["parse"].get("revid"),
        "sha256": hashlib.sha256(raw).hexdigest(),
        "bytes": len(raw),
        "wikitext": wt,
    }


def strip_accents(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c))


def norm_name(s: str) -> str:
    s = strip_accents(s or "").lower()
    s = re.sub(r"\b(jr|sr|ii|iii|iv)\b\.?", "", s)
    s = re.sub(r"[^a-z\s]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def clean_wikilink(val: str):
    """Return (display_name, wiki_page_title_or_None, is_incumbent)."""
    raw = re.sub(r"<ref[^>]*>.*?</ref>", "", val, flags=re.S)
    raw = re.sub(r"<ref[^/]*/>", "", raw)
    raw = re.sub(r"<!--.*?-->", "", raw, flags=re.S)
    raw = raw.replace("'''", "").replace("''", "").strip()
    is_incumbent = bool(re.search(r"\(incumbent\)", raw, re.I))
    raw_no_inc = re.sub(r"\s*\(incumbent\)\s*", " ", raw, flags=re.I).strip()

    wiki_slug = None
    m = re.search(r"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]", raw_no_inc)
    if m:
        wiki_slug = m.group(1).strip().replace(" ", "_")
        display = (m.group(2) or m.group(1)).strip()
        # Preserve anything outside the wikilink if needed, or just use clean display
        display = re.sub(r"\[\[([^\]|]+)\|([^\]]+)\]\]", r"\2", raw_no_inc)
        display = re.sub(r"\[\[([^\]]+)\]\]", r"\1", display)
    else:
        display = raw_no_inc

    display = re.sub(r"\{\{[^}]+\}\}", "", display)
    withdrawn = bool(re.search(r"\(withdrawn\)", display, re.I))
    display = re.sub(r"\s*\(withdrawn\)\s*", " ", display, flags=re.I)
    display = re.sub(r"\s*\([^)]*politician\)\s*", " ", display, flags=re.I)
    display = re.sub(r"\s+", " ", display).strip(" *†‡")
    return display, wiki_slug, is_incumbent, withdrawn


def party_code(party_str: str) -> str:
    p = (party_str or "").lower()
    if "democrat" in p or p.strip() in ("d", "dem"):
        return "D"
    if "republican" in p or p.strip() in ("r", "rep"):
        return "R"
    if "libertarian" in p:
        return "L"
    if "green" in p:
        return "G"
    if "independent" in p:
        return "I"
    return "O"


def parse_int(s: str):
    s = re.sub(r"<ref[^>]*>.*?</ref>", "", s or "", flags=re.S)
    s = re.sub(r"[^0-9]", "", s)
    return int(s) if s else None


def parse_float(s: str):
    s = re.sub(r"<ref[^>]*>.*?</ref>", "", s or "", flags=re.S)
    m = re.search(r"(\d+(?:\.\d+)?)", s)
    return float(m.group(1)) if m else None


def parse_election_box(box_text: str):
    """Parse a Wikipedia {{Election box ...}} template block into structured candidates & outcome."""
    templates = re.findall(r"\{\{Election box[\s\S]*?\}\}", box_text)
    candidates = []
    outcome = None
    total_votes = None

    for tmpl in templates:
        lines = tmpl.splitlines()
        header = lines[0].lower()
        body = tmpl[:-2] if tmpl.endswith("}}") else tmpl
        params = {}
        # Parse line-by-line parameters so piped [[Page|Label]] wikilinks stay intact
        for m in re.finditer(r"(?:^|\n)\s*\|\s*([a-zA-Z0-9_ ]+?)\s*=\s*([^\n]*)", body):
            params[m.group(1).strip().lower()] = m.group(2).strip()
        # Fallback for single-line inline parameters like {{Election box ... | key=val | key2=val2}}
        if not params and "|" in body:
            for part in body.split("|")[1:]:
                if "=" in part:
                    k, v = part.split("=", 1)
                    params[k.strip().lower()] = v.strip()

        if "candidate" in header:
            is_winner = "winning" in header
            cand_raw = params.get("candidate", "")
            name, wiki_slug, is_inc, withdrawn = clean_wikilink(cand_raw)
            if not name:
                continue
            pcode = party_code(params.get("party", ""))
            votes = parse_int(params.get("votes", ""))
            pct = parse_float(params.get("percentage", ""))
            candidates.append(
                {
                    "name": name,
                    "wikiSlug": wiki_slug,
                    "party": pcode,
                    "incumbent": is_inc,
                    "withdrawn": withdrawn,
                    "winner": is_winner,
                    "votes": votes,
                    "percentage": pct,
                }
            )
        elif "total" in header:
            total_votes = parse_int(params.get("votes", ""))
        elif "gain" in header:
            outcome = {
                "type": "gain",
                "winnerParty": party_code(params.get("winner", "")),
                "loserParty": party_code(params.get("loser", "")),
            }
        elif "hold" in header:
            outcome = {
                "type": "hold",
                "winnerParty": party_code(params.get("winner", "")),
                "loserParty": None,
            }

    # If no explicit winning template flag, highest votes/percentage wins
    if candidates and not any(c["winner"] for c in candidates):
        candidates.sort(key=lambda c: (c["votes"] or -1, c["percentage"] or -1.0), reverse=True)
        candidates[0]["winner"] = True

    return {
        "candidates": candidates,
        "totalVotes": total_votes,
        "outcome": outcome,
    }


def extract_general_election_boxes(wikitext: str):
    """Extract the general election box for each === District N === section."""
    results = {}
    pattern = re.compile(r"^===\s*District\s+(\d+)\s*===$", re.M)
    matches = list(pattern.finditer(wikitext))
    for i, m in enumerate(matches):
        dist = int(m.group(1))
        start = m.end()
        end = matches[i + 1].start() if i + 1 < len(matches) else len(wikitext)
        next_h2 = re.search(r"^==[^=]", wikitext[start:end], re.M)
        if next_h2:
            end = start + next_h2.start()
        blk = wikitext[start:end]

        boxes = re.findall(r"\{\{Election box begin[\s\S]*?\{\{Election box end\}\}", blk)
        gen_box = None
        for b in boxes:
            if re.search(r"general\s+election", b[:260], re.I):
                gen_box = b
        if gen_box is None and boxes:
            gen_box = boxes[-1]

        parsed = parse_election_box(gen_box) if gen_box else {"candidates": [], "totalVotes": None, "outcome": None}
        results[dist] = parsed
    return results


def parse_texas_senate_current(wikitext: str):
    """Parse current Texas Senate table from [[Texas Senate]] to capture holdovers + Dec 2026 vacancies."""
    m = re.search(r"\{\|\s*class=\"wikitable sortable\"[\s\S]*?(?=\n\|\})", wikitext)
    if not m:
        raise RuntimeError("Could not find Texas Senate roster table")
    tbl = m.group(0)
    rows = re.split(r"\n\|-", tbl)
    out = {}
    for row in rows:
        cells = [c.strip() for c in re.split(r"\n\|(?!\})", row) if c.strip()]
        if not cells:
            continue
        d_m = re.search(r"(?:District\s+|^\s*|\|)(\d{1,2})\b", cells[0])
        if not d_m:
            continue
        dnum = int(d_m.group(1))
        if not (1 <= dnum <= 31):
            continue
        row_txt = " ".join(cells)
        if re.search(r"''Vacant''|\bVacant\b", row_txt, re.I):
            out[dnum] = {"vacant": True, "name": None, "party": None, "wikiSlug": None}
            continue
        s_m = re.search(r"\{\{#invoke:sort\|name\|([^}|]+)\|([^}|]+)", row_txt)
        if s_m:
            name = f"{s_m.group(1).strip()} {s_m.group(2).strip()}"
            slug = None
            for wl in re.finditer(r"\[\[([^\]|]+)(?:\|[^\]]+)?\]\]", row_txt):
                target = wl.group(1).strip()
                if target.startswith(("File:", "Texas Senate", "Texas's", "Republican", "Democratic")):
                    continue
                slug = target.replace(" ", "_")
                break
        else:
            slug = None
            name = None
            for wl in re.finditer(r"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]", row_txt):
                target = wl.group(1).strip()
                if target.startswith(("File:", "Texas Senate", "Texas's", "Republican", "Democratic")):
                    continue
                slug = target.replace(" ", "_")
                name = (wl.group(2) or target).strip()
                break
        pcode = "R" if re.search(r"Republican", row_txt, re.I) else ("D" if re.search(r"Democratic", row_txt, re.I) else None)
        out[dnum] = {"vacant": False, "name": name, "party": pcode, "wikiSlug": slug}
    return out


def build_crosswalk_index():
    with open(os.path.join(DATA_TX, "identity-crosswalk-20261225.json"), encoding="utf-8") as f:
        cw = json.load(f)
    by_full = {}
    by_last_chamber = {}
    by_89r_seat = {}
    for m in cw["members"]:
        nm = norm_name(m["fullName"])
        by_full[nm] = m
        parts = nm.split()
        if len(parts) >= 2:
            by_full.setdefault(f"{parts[0]} {parts[-1]}", m)
            by_last_chamber.setdefault((parts[-1], m.get("latestChamber")), []).append(m)
        s89 = (m.get("sessionSeats") or {}).get("89R")
        if s89 and s89.get("district") is not None:
            by_89r_seat[(s89["chamber"], int(s89["district"]))] = m
    return by_full, by_last_chamber, by_89r_seat


def build_prefile_index():
    with open(os.path.join(DATA_TX, "90r-prefiles-20261225.json"), encoding="utf-8") as f:
        pf = json.load(f)
    counts = {}  # (chamber, norm_last_or_label) -> count
    for b in pf.get("bills", []):
        ch = b.get("chamber")
        for a in (b.get("authors") or []):
            key = (ch, norm_name(a))
            counts[key] = counts.get(key, 0) + 1
    return counts


def build_partisanship_index():
    with open(os.path.join(DATA_TX, "district-elections-partisanship-20261225.json"), encoding="utf-8") as f:
        de = json.load(f)
    return {(d["chamber"], int(d["district"])): d["partisanship"] for d in de["districts"]}


def match_lrl(name: str, chamber: str, district: int, is_incumbent: bool, by_full, by_last_chamber, by_89r_seat):
    if not name:
        return None
    nm = norm_name(name)
    if nm in by_full:
        return by_full[nm]
    parts = nm.split()
    if len(parts) >= 2:
        fl = f"{parts[0]} {parts[-1]}"
        if fl in by_full:
            return by_full[fl]
    # Check 89R seat match if incumbent or same last name
    prior = by_89r_seat.get((chamber, district))
    if prior and parts:
        p_parts = norm_name(prior["fullName"]).split()
        if p_parts and p_parts[-1] == parts[-1] and (is_incumbent or p_parts[0][:2] == parts[0][:2]):
            return prior
    # Check across BOTH chambers (e.g. House member Trent Ashby / Dennis Paul / David Spiller moving to Senate!)
    if len(parts) >= 2:
        for ch_try in (chamber, "house" if chamber == "senate" else "senate"):
            cands = by_last_chamber.get((parts[-1], ch_try), [])
            for c in cands:
                cp = norm_name(c["fullName"]).split()
                if cp and cp[0][:3] == parts[0][:3]:
                    return c
    return None


def main():
    fetched_at = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat()
    wiki_data = {p: fetch_wiki(p) for p in WIKI_PAGES}

    house_boxes = extract_general_election_boxes(wiki_data["2026_Texas_House_of_Representatives_election"]["wikitext"])
    senate_boxes = extract_general_election_boxes(wiki_data["2026_Texas_Senate_election"]["wikitext"])
    senate_current = parse_texas_senate_current(wiki_data["Texas_Senate"]["wikitext"])

    assert len(house_boxes) == 150, f"Expected 150 House districts, got {len(house_boxes)}"
    assert len(senate_boxes) == 16, f"Expected 16 elected Senate districts, got {len(senate_boxes)}"

    by_full, by_last_chamber, by_89r_seat = build_crosswalk_index()
    prefile_counts = build_prefile_index()
    partisanship_idx = build_partisanship_index()

    with open(os.path.join(DATA_TX, "official-member-websites-20261225.json"), encoding="utf-8") as f:
        official_web = json.load(f)
    web_by_seat = {(m["chamber"], int(m["district"])): m for m in official_web["members"]}

    def lookup_prefile_count(chamber, full_name, lrl_rec):
        if not full_name:
            return 0
        # 90R prefiles use LastName or "Last, First"
        parts = norm_name(full_name).split()
        if not parts:
            return 0
        last = parts[-1]
        # Try exact match on normalized author string
        total = 0
        for (ch, auth_norm), cnt in prefile_counts.items():
            if ch != chamber:
                continue
            ap = auth_norm.split()
            if not ap:
                continue
            if ap[0] == last and (len(ap) == 1 or (len(parts) >= 2 and ap[1].startswith(parts[0][:2]))):
                total += cnt
        return total

    # Official Texas Governor's Proclamation for HD-93 vacancy (Dec 21, 2026)
    HD93_PROCLAMATION_URL = "https://lrl.texas.gov/scanned/govDocs/Greg%20Abbott/2026/proc12212026_HD93.pdf"
    hd93_proc_req = urllib.request.Request(HD93_PROCLAMATION_URL, headers={"User-Agent": "VotePredict-Research/1.0"})
    with urllib.request.urlopen(hd93_proc_req, timeout=20) as resp:
        hd93_proc_bytes = resp.read()
    hd93_proc_sha = hashlib.sha256(hd93_proc_bytes).hexdigest()
    hd93_proclamation_source = {
        "title": "Governor Greg Abbott Proclamation Calling Special Election for Texas House District 93 (Dec 21, 2026)",
        "url": HD93_PROCLAMATION_URL,
        "sha256": hd93_proc_sha,
        "bytes": len(hd93_proc_bytes),
        "issuedOn": "2026-12-21",
        "vacancyAroseOn": "2026-12-04",
        "specialElectionOn": "2027-02-02",
        "fetchedAtUtc": fetched_at,
    }

    HISTORICAL_SESSIONS = {"86R", "87R", "88R", "89R"}

    def has_verified_prior_service(lrl_rec):
        if not lrl_rec:
            return False
        return any(s in HISTORICAL_SESSIONS for s in (lrl_rec.get("sessionsServed") or []))

    seats = []

    # 1. All 150 House seats (all up in Nov 2026; HD-93 declared vacant Dec 4 / proclamation Dec 21, 2026)
    for d in range(1, 151):
        box = house_boxes[d]
        cands = box["candidates"]
        assert cands, f"House D{d} has no parsed candidates!"
        winner = next((c for c in cands if c["winner"]), cands[0])
        runner_up = next((c for c in cands if c is not winner), None)
        uncontested = len(cands) == 1
        win_pct = winner["percentage"]
        ru_pct = runner_up["percentage"] if runner_up else 0.0
        margin_pct = round(win_pct - ru_pct, 2) if (win_pct is not None and ru_pct is not None) else None

        prior89 = by_89r_seat.get(("house", d))

        if d == 93:
            # Governor Abbott's Dec 21, 2026 proclamation states Ericka Lomick was declared ineligible,
            # a vacancy arose Dec 4, 2026, and the special election is scheduled for Feb 2, 2027.
            seats.append(
                {
                    "seatId": "TX-H-093",
                    "chamber": "house",
                    "district": 93,
                    "electedMemberName": None,
                    "party": None,
                    "status": "vacant_pending_special",
                    "vacant": True,
                    "vacancyNote": (
                        "Ericka Lomick was declared ineligible; vacancy arose December 4, 2026; "
                        "special election called for February 2, 2027 per Governor Abbott's December 21, 2026 proclamation."
                    ),
                    "vacancyProclamation": {
                        "url": HD93_PROCLAMATION_URL,
                        "sha256": hd93_proc_sha,
                        "issuedOn": "2026-12-21",
                        "vacancyAroseOn": "2026-12-04",
                        "specialElectionOn": "2027-02-02",
                        "ineligibleGeneralCandidate": winner["name"],
                        "ineligibleGeneralCandidateParty": winner["party"],
                    },
                    "lrlMemberId": None,
                    "wikiSlug": None,
                    "prior89RMember": {
                        "name": prior89["fullName"],
                        "party": prior89.get("party"),
                        "lrlMemberId": prior89["lrlMemberId"],
                    } if prior89 else None,
                    "flippedParty": False,
                    "election2026": {
                        "upIn2026": True,
                        "uncontested": uncontested,
                        "winnerVotes": winner["votes"],
                        "winnerPct": win_pct,
                        "runnerUpName": runner_up["name"] if runner_up else None,
                        "runnerUpParty": runner_up["party"] if runner_up else None,
                        "runnerUpVotes": runner_up["votes"] if runner_up else None,
                        "runnerUpPct": runner_up["percentage"] if runner_up else None,
                        "marginPct": margin_pct,
                        "totalVotes": box["totalVotes"],
                        "candidateCount": len(cands),
                        "declaredIneligible": True,
                    },
                    "filed90RBillCount": 0,
                    "districtPartisanship": partisanship_idx.get(("house", d)),
                }
            )
            continue

        lrl = match_lrl(winner["name"], "house", d, winner["incumbent"], by_full, by_last_chamber, by_89r_seat)

        prior_party = prior89.get("party") if prior89 else None
        flipped = bool(box["outcome"] and box["outcome"]["type"] == "gain") or (
            prior_party is not None and prior_party != winner["party"]
        )
        prior_service = has_verified_prior_service(lrl)
        inc_status = "returning_incumbent" if (winner["incumbent"] or (prior89 and lrl and prior89["lrlMemberId"] == lrl["lrlMemberId"])) else (
            "returning_prior_legislator" if prior_service else "incoming_freshman"
        )

        seats.append(
            {
                "seatId": f"TX-H-{d:03d}",
                "chamber": "house",
                "district": d,
                "electedMemberName": winner["name"],
                "party": winner["party"],
                "status": inc_status,
                "vacant": False,
                "lrlMemberId": lrl["lrlMemberId"] if lrl else None,
                "wikiSlug": winner["wikiSlug"],
                "prior89RMember": {
                    "name": prior89["fullName"],
                    "party": prior89.get("party"),
                    "lrlMemberId": prior89["lrlMemberId"],
                } if prior89 else None,
                "flippedParty": flipped,
                "election2026": {
                    "upIn2026": True,
                    "uncontested": uncontested,
                    "winnerVotes": winner["votes"],
                    "winnerPct": win_pct,
                    "runnerUpName": runner_up["name"] if runner_up else None,
                    "runnerUpParty": runner_up["party"] if runner_up else None,
                    "runnerUpVotes": runner_up["votes"] if runner_up else None,
                    "runnerUpPct": runner_up["percentage"] if runner_up else None,
                    "marginPct": margin_pct,
                    "totalVotes": box["totalVotes"],
                    "candidateCount": len(cands),
                },
                "filed90RBillCount": lookup_prefile_count("house", winner["name"], lrl),
                "districtPartisanship": partisanship_idx.get(("house", d)),
            }
        )

    # 2. All 31 Senate seats (16 up in Nov 2026 + 15 holdovers, with live Dec 2026 vacancy status)
    for d in range(1, 32):
        prior89 = by_89r_seat.get(("senate", d))
        cur_sen = senate_current.get(d, {})
        web_sen = web_by_seat.get(("senate", d))

        if d in senate_boxes:
            box = senate_boxes[d]
            cands = box["candidates"]
            assert cands, f"Senate D{d} has no parsed candidates!"
            winner = next((c for c in cands if c["winner"]), cands[0])
            runner_up = next((c for c in cands if c is not winner), None)
            uncontested = len(cands) == 1
            win_pct = winner["percentage"]
            ru_pct = runner_up["percentage"] if runner_up else 0.0
            margin_pct = round(win_pct - ru_pct, 2) if (win_pct is not None and ru_pct is not None) else None

            lrl = match_lrl(winner["name"], "senate", d, winner["incumbent"], by_full, by_last_chamber, by_89r_seat)
            prior_party = prior89.get("party") if prior89 else None
            # Note SD-9 flipped from R (Hancock) to D (Rehmet) in Jan 2026 special election, then D hold in Nov 2026
            flipped_vs_89r = bool(prior_party is not None and prior_party != winner["party"])
            if winner["incumbent"] or (prior89 and lrl and prior89["lrlMemberId"] == lrl["lrlMemberId"]):
                inc_status = "returning_incumbent"
            elif has_verified_prior_service(lrl):
                inc_status = "former_house_or_prior_legislator"
            else:
                inc_status = "incoming_freshman"

            seats.append(
                {
                    "seatId": f"TX-S-{d:02d}",
                    "chamber": "senate",
                    "district": d,
                    "electedMemberName": winner["name"],
                    "party": winner["party"],
                    "status": inc_status,
                    "vacant": False,
                    "lrlMemberId": lrl["lrlMemberId"] if lrl else None,
                    "wikiSlug": winner["wikiSlug"],
                    "prior89RMember": {
                        "name": prior89["fullName"],
                        "party": prior89.get("party"),
                        "lrlMemberId": prior89["lrlMemberId"],
                    } if prior89 else None,
                    "flippedParty": flipped_vs_89r,
                    "election2026": {
                        "upIn2026": True,
                        "uncontested": uncontested,
                        "winnerVotes": winner["votes"],
                        "winnerPct": win_pct,
                        "runnerUpName": runner_up["name"] if runner_up else None,
                        "runnerUpParty": runner_up["party"] if runner_up else None,
                        "runnerUpVotes": runner_up["votes"] if runner_up else None,
                        "runnerUpPct": runner_up["percentage"] if runner_up else None,
                        "marginPct": margin_pct,
                        "totalVotes": box["totalVotes"],
                        "candidateCount": len(cands),
                    },
                    "filed90RBillCount": lookup_prefile_count("senate", winner["name"], lrl),
                    "districtPartisanship": partisanship_idx.get(("senate", d)),
                }
            )
        else:
            # Holdover Senate seat (not up in Nov 2026; check Dec 2026 vacancy status!)
            is_vacant = bool(cur_sen.get("vacant"))
            if is_vacant:
                seats.append(
                    {
                        "seatId": f"TX-S-{d:02d}",
                        "chamber": "senate",
                        "district": d,
                        "electedMemberName": None,
                        "party": None,
                        "status": "vacant_pending_special",
                        "vacant": True,
                        "vacancyNote": "Prior holdover senator resigned Dec 7, 2026 after winning statewide office; special election pending.",
                        "lrlMemberId": None,
                        "wikiSlug": None,
                        "prior89RMember": {
                            "name": prior89["fullName"],
                            "party": prior89.get("party"),
                            "lrlMemberId": prior89["lrlMemberId"],
                        } if prior89 else None,
                        "flippedParty": False,
                        "election2026": {"upIn2026": False},
                        "filed90RBillCount": 0,
                        "districtPartisanship": partisanship_idx.get(("senate", d)),
                    }
                )
            else:
                name = cur_sen.get("name") or (prior89["fullName"] if prior89 else (web_sen["name"] if web_sen else None))
                party = cur_sen.get("party") or (prior89.get("party") if prior89 else None)
                lrl = match_lrl(name, "senate", d, True, by_full, by_last_chamber, by_89r_seat) or prior89
                seats.append(
                    {
                        "seatId": f"TX-S-{d:02d}",
                        "chamber": "senate",
                        "district": d,
                        "electedMemberName": name,
                        "party": party,
                        "status": "holdover_senator",
                        "vacant": False,
                        "lrlMemberId": lrl["lrlMemberId"] if lrl else None,
                        "wikiSlug": cur_sen.get("wikiSlug"),
                        "prior89RMember": {
                            "name": prior89["fullName"],
                            "party": prior89.get("party"),
                            "lrlMemberId": prior89["lrlMemberId"],
                        } if prior89 else None,
                        "flippedParty": False,
                        "election2026": {"upIn2026": False},
                        "filed90RBillCount": lookup_prefile_count("senate", name, lrl),
                        "districtPartisanship": partisanship_idx.get(("senate", d)),
                    }
                )

    house_seats = [s for s in seats if s["chamber"] == "house"]
    senate_seats = [s for s in seats if s["chamber"] == "senate"]

    summary = {
        "totalSeats": len(seats),
        "house": {
            "total": len(house_seats),
            "democratic": sum(1 for s in house_seats if s["party"] == "D"),
            "republican": sum(1 for s in house_seats if s["party"] == "R"),
            "vacant": sum(1 for s in house_seats if s["vacant"]),
            "returningIncumbents": sum(1 for s in house_seats if s["status"] == "returning_incumbent"),
            "incomingFreshmen": sum(1 for s in house_seats if s["status"] == "incoming_freshman"),
            "returningPriorLegislators": sum(1 for s in house_seats if s["status"] == "returning_prior_legislator"),
            "flippedSeatsVs89R": sum(1 for s in house_seats if s["flippedParty"]),
            "lrlLinked": sum(1 for s in house_seats if s["lrlMemberId"] is not None),
        },
        "senate": {
            "total": len(senate_seats),
            "democratic": sum(1 for s in senate_seats if s["party"] == "D"),
            "republican": sum(1 for s in senate_seats if s["party"] == "R"),
            "vacant": sum(1 for s in senate_seats if s["vacant"]),
            "upIn2026": sum(1 for s in senate_seats if s["election2026"].get("upIn2026")),
            "holdoversActive": sum(1 for s in senate_seats if s["status"] == "holdover_senator"),
            "incomingOrFormerHouse": sum(1 for s in senate_seats if s["status"] in ("incoming_freshman", "former_house_or_prior_legislator")),
            "flippedSeatsVs89R": sum(1 for s in senate_seats if s["flippedParty"]),
            "lrlLinked": sum(1 for s in senate_seats if s["lrlMemberId"] is not None),
        },
    }

    payload = {
        "schemaVersion": "tx-stage1-90r-elected-roster-v1",
        "generatedAt": fetched_at,
        "session": "90R",
        "convenesDate": "2027-01-12",
        "sources": [
            *[{k: v for k, v in wiki_data[p].items() if k != "wikitext"} for p in WIKI_PAGES],
            hd93_proclamation_source,
        ],
        "summary": summary,
        "seats": seats,
    }

    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2, ensure_ascii=False)
        f.write("\n")

    print(f"Wrote {OUT_PATH}: size={os.path.getsize(OUT_PATH):,} bytes")
    print("Summary:", json.dumps(summary, indent=2))
    # Print any flipped House seats & vacant Senate seats for audit
    flips = [s for s in house_seats if s["flippedParty"]]
    print(f"House flipped seats ({len(flips)}):", [(s["seatId"], s["electedMemberName"], s["party"], s["election2026"]["marginPct"]) for s in flips[:10]])
    vacs = [s for s in senate_seats if s["vacant"]]
    print("Senate vacant seats:", [(s["seatId"], s["prior89RMember"]["name"] if s["prior89RMember"] else None) for s in vacs])


if __name__ == "__main__":
    main()
