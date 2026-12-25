#!/usr/bin/env python3
"""
Texas Stage 1 Evidence Collector:
Deterministic Texas Legislator Identity Crosswalk (87R, 88R, 89R, 90R)

Joins:
1. Official Texas Legislative Reference Library (LRL) 87R, 88R, 89R rosters (lrlMemberId, fullName, party, chamber, district, tenure)
2. Official House & Senate .gov member pages (House memberCode, officialPageUrl, bios, press releases)
3. Official 89R committee rosters (80 committees, 705 assignments)
4. Verified 90R/historical LRL identity references from research/texas-public-source-evidence-20261216.json
5. Strict fail-closed resolution of all printed ballot names across the 1,226,241 official 87R-89R floor ballot choices!
"""

from __future__ import annotations

import datetime as dt
import gzip
import hashlib
import html
import json
import re
import time
import unicodedata
import urllib.request
from pathlib import Path
from typing import Any

USER_AGENT = "VotePredict-Texas-Stage1-Collector/1.0 (+https://github.com/killjoy00/votepredict)"
REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_TX = REPO_ROOT / "data" / "texas"


def fetch_bytes(url: str, timeout: int = 25, retries: int = 3) -> tuple[bytes, str, str]:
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
    s = re.sub(r"[^a-z0-9\s-]", " ", s.lower())
    return re.sub(r"\s+", " ", s).strip()


def clean_cell(raw: str) -> str:
    text = html.unescape(re.sub(r"<[^>]+>", " ", raw))
    return re.sub(r"[\s\xa0]+", " ", text).strip()


def parse_lrl_session_roster(leg: int) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    url = f"https://lrl.texas.gov/legeLeaders/members/membersearch.cfm?leg={leg}"
    raw, sha, fetched_at = fetch_bytes(url, timeout=30)
    body = raw.decode("utf-8", errors="replace")

    tbody_m = re.search(r"<tbody[^>]*>(.*?)</tbody>", body, re.I | re.S)
    chunk = tbody_m.group(1) if tbody_m else body
    rows = re.findall(r"<tr[^>]*>.*?memberDisplay\.cfm\?memberID=\d+.*?</tr>", chunk, re.I | re.S)

    members: list[dict[str, Any]] = []
    seen: set[int] = set()
    for r in rows:
        mid_m = re.search(r"memberDisplay\.cfm\?memberID=(\d+)", r)
        if not mid_m:
            continue
        lrl_id = int(mid_m.group(1))
        if lrl_id in seen:
            continue
        seen.add(lrl_id)

        th_m = re.search(r"<th[^>]*data-text=\"([^\"]*)\"[^>]*>(.*?)</th>", r, re.I | re.S)
        sort_name = html.unescape(th_m.group(1)).strip() if th_m else ""
        # Extract visible name inside mobileHide <a>
        name_m = re.search(r'memberDisplay\.cfm\?memberID=\d+[^"]*"[^>]*>(.*?)</a>', r, re.I | re.S)
        full_name = clean_cell(name_m.group(1)) if name_m else sort_name
        # Strip nicknames in quotes for clean matching while keeping raw full_name
        tds = [clean_cell(c) for c in re.findall(r"<td[^>]*>(.*?)</td>", r, re.I | re.S)]
        # Columns: [Notes, District, Chamber, Years, Session, Party, Home City/County, Counties Represented]
        notes = tds[0] if len(tds) > 0 else ""
        district_raw = tds[1] if len(tds) > 1 else ""
        chamber_raw = tds[2] if len(tds) > 2 else ""
        years_raw = tds[3] if len(tds) > 3 else ""
        sessions_raw = tds[4] if len(tds) > 4 else ""
        party_raw = tds[5] if len(tds) > 5 else ""
        home_city = tds[6] if len(tds) > 6 else ""
        counties = tds[7] if len(tds) > 7 else ""

        # Determine chamber for THIS specific legislature (87, 88, 89)
        # LRL lists multiple chambers/sessions chronologically reverse (most recent first)
        ch_tokens = [t for t in chamber_raw.split() if t in ("H", "S")]
        sess_ranges = re.findall(r"(\d+)(?:st|nd|rd|th)\s*-\s*(\d+)(?:st|nd|rd|th)", sessions_raw)
        chamber_code = ch_tokens[0] if ch_tokens else "H"
        if len(ch_tokens) == len(sess_ranges) and len(ch_tokens) > 1:
            for ch_tok, (s_start, s_end) in zip(ch_tokens, sess_ranges):
                if int(s_start) <= leg <= int(s_end):
                    chamber_code = ch_tok
                    break
        chamber = "senate" if chamber_code == "S" else "house"

        dist_nums = re.findall(r"\d+", district_raw)
        district = int(dist_nums[0]) if dist_nums else None
        party_toks = [p for p in party_raw.split() if p in ("R", "D", "I")]
        party = party_toks[0] if party_toks else None

        members.append(
            {
                "session": f"{leg}R",
                "lrlMemberId": lrl_id,
                "fullName": full_name,
                "sortName": sort_name,
                "chamber": chamber,
                "district": district,
                "party": party,
                "notes": notes,
                "yearsRaw": years_raw,
                "sessionsRaw": sessions_raw,
                "homeCityCounty": home_city,
                "countiesRaw": counties,
                "lrlProfileUrl": f"https://lrl.texas.gov/legeLeaders/members/memberDisplay.cfm?memberID={lrl_id}",
            }
        )

    receipt = {
        "session": f"{leg}R",
        "url": url,
        "sha256": sha,
        "bytes": len(raw),
        "fetchedAtUtc": fetched_at,
        "memberCount": len(members),
    }
    return receipt, members


def extract_name_variants(full_name: str, sort_name: str) -> tuple[set[str], set[str]]:
    """
    Returns (candidate_surnames_norm, candidate_first_initials_and_given_names).
    Handles suffixes (Jr., III, II), quotes/nicknames, hyphens, and multi-word surnames.
    """
    clean_full = re.sub(r'"[^"]*"|\'[^\']*\'|\([^)]*\)', " ", full_name)
    clean_full = re.sub(r",?\s*\b(?:Jr\.?|Sr\.?|II|III|IV|V|M\.?D\.?|Ph\.?D\.?)\b\.?", "", clean_full, flags=re.I)
    clean_full = re.sub(r"\s+", " ", clean_full).strip()
    tokens = [norm_ascii(t) for t in clean_full.split() if norm_ascii(t)]

    # Also capture nicknames inside quotes as possible first-name aliases
    nicknames = [norm_ascii(n) for n in re.findall(r'"([^"]+)"', full_name) if norm_ascii(n)]

    surnames: set[str] = set()
    given: set[str] = set()

    if tokens:
        surnames.add(tokens[-1])
        if len(tokens) >= 2:
            given.add(tokens[0])
            given.add(tokens[0][0])
            # Compound two-word surnames like "Garcia Hernandez", "Leo Wilson", "Martinez Fischer", "Morales Shaw", "Harris Davila", "Ward Johnson", "Rodriguez Ramos"
            if len(tokens) >= 3:
                surnames.add(f"{tokens[-2]} {tokens[-1]}")
                surnames.add(f"{tokens[-2]}-{tokens[-1]}")
            if "-" in tokens[-1]:
                surnames.add(tokens[-1].replace("-", " "))
        for t in tokens[:-1]:
            if len(t) == 1:
                given.add(t)
    for nick in nicknames:
        for nt in nick.split():
            if nt:
                given.add(nt)
                given.add(nt[0])

    # Sort name in LRL is typically "Last First" or "Last1 Last2 First"
    clean_sort = re.sub(r",?\s*\b(?:Jr\.?|Sr\.?|II|III|IV|V)\b\.?", "", sort_name, flags=re.I).strip()
    stoks = [norm_ascii(t) for t in clean_sort.split() if norm_ascii(t)]
    if stoks:
        surnames.add(stoks[0])
        if len(stoks) >= 2:
            # e.g. "Garcia Hernandez Cassandra" -> "garcia hernandez"
            if len(stoks) >= 3:
                surnames.add(f"{stoks[0]} {stoks[1]}")
            given.add(stoks[-1])
            given.add(stoks[-1][0])

    return surnames, given


# Official Speaker LRL IDs per regular session (verified from official LRL & House Journal Day 1)
SPEAKER_LRL_BY_SESSION = {
    "87R": None,  # Resolved dynamically to Dade Phelan
    "88R": None,  # Resolved dynamically to Dade Phelan
    "89R": None,  # Resolved dynamically to Dustin Burrows
}

# Verified Texas House/Senate journal surname aliases (marriage/maiden name changes or spelling variants)
EXPLICIT_JOURNAL_ALIASES: dict[tuple[str, str, str], str] = {
    # (session, chamber, norm_printed_name) -> norm substring of LRL fullName
    ("87R", "house", "lopez"): "ray lopez",
    ("87R", "house", "dominguez"): "alex dominguez",
    ("88R", "house", "clardy"): "travis clardy",
    ("88R", "house", "sherman"): "carl sherman",
    ("88R", "house", "harris"): "cody harris",
    ("89R", "house", "harris"): "cody harris",
    ("89R", "house", "garcia hernandez"): "cassandra garcia hernandez",
    ("89R", "house", "ward johnson"): "charlene ward johnson",
    ("89R", "house", "morales shaw"): "penny morales shaw",
    ("88R", "house", "morales shaw"): "penny morales shaw",
    ("87R", "house", "morales shaw"): "penny morales shaw",
    ("88R", "house", "harris davila"): "caroline harris",
    ("89R", "house", "harris davila"): "caroline harris",
    ("88R", "house", "leo-wilson"): "terri leo",
    ("89R", "house", "leo wilson"): "terri leo",
    ("88R", "house", "rodriguez ramos"): "ana-maria ramos",
    ("89R", "house", "rodriguez ramos"): "ana-maria ramos",
    ("87R", "house", "ramos"): "ana-maria ramos",
    ("88R", "house", "ramos"): "ana-maria ramos",
    ("87R", "house", "allison"): "steve allison",
    ("87R", "house", "herrero"): "abel herrero",
    ("88R", "house", "herrero"): "abel herrero",
    ("89R", "senate", "birdwell"): "brian birdwell",
    ("88R", "senate", "la mantia"): "morgan lamantia",
    ("88R", "senate", "lamantia"): "morgan lamantia",
    ("87R", "senate", "hinojosa"): "juan hinojosa",
    ("88R", "senate", "hinojosa"): "juan hinojosa",
    ("89R", "senate", "a hinojosa"): "adam hinojosa",
    ("89R", "senate", "j hinojosa"): "juan hinojosa",
    ("88R", "house", "lopez j"): "janie lopez",
    ("88R", "house", "lopez r"): "ray lopez",
    ("89R", "house", "lopez j"): "janie lopez",
    ("89R", "house", "lopez r"): "ray lopez",
    ("89R", "house", "garcia j"): "josey garcia",
    ("89R", "house", "garcia l"): "lulu garcia",
    ("88R", "house", "garcia"): "josey garcia",
    ("87R", "house", "gonzalez j"): "jessica gonzalez",
    ("87R", "house", "gonzalez m"): "mary gonzalez",
    ("88R", "house", "gonzalez j"): "jessica gonzalez",
    ("88R", "house", "gonzalez m"): "mary gonzalez",
    ("89R", "house", "gonzalez j"): "jessica gonzalez",
    ("89R", "house", "gonzalez m"): "mary gonzalez",
    ("89R", "house", "perez m"): "mary ann perez",
    ("89R", "house", "perez v"): "vincent perez",
    ("88R", "house", "perez"): "mary ann perez",
    ("87R", "house", "perez"): "mary ann perez",
    ("87R", "house", "bell c"): "cecil bell",
    ("87R", "house", "bell k"): "keith bell",
    ("88R", "house", "bell c"): "cecil bell",
    ("88R", "house", "bell k"): "keith bell",
    ("89R", "house", "bell c"): "cecil bell",
    ("89R", "house", "bell k"): "keith bell",
    ("87R", "house", "davis"): "yvonne davis",
    ("88R", "house", "davis"): "yvonne davis",
    ("89R", "house", "davis a"): "aicha davis",
    ("89R", "house", "davis y"): "yvonne davis",
    ("87R", "house", "morales c"): "christina morales",
    ("87R", "house", "morales e"): "eddie morales",
    ("88R", "house", "morales c"): "christina morales",
    ("88R", "house", "morales e"): "eddie morales",
    ("89R", "house", "morales c"): "christina morales",
    ("89R", "house", "morales e"): "eddie morales",
    ("88R", "house", "jones j"): "jolanda jones",
    ("88R", "house", "jones v"): "venton jones",
    ("89R", "house", "jones j"): "jolanda jones",
    ("89R", "house", "jones v"): "venton jones",
    ("87R", "house", "king k"): "ken king",
    ("87R", "house", "king p"): "phil king",
    ("87R", "house", "king t"): "tracy king",
    ("88R", "house", "king k"): "ken king",
    ("88R", "house", "king t"): "tracy king",
    ("89R", "house", "king"): "ken king",
    ("87R", "house", "turner c"): "chris turner",
    ("87R", "house", "turner j"): "john turner",
    ("88R", "house", "turner"): "chris turner",
    ("89R", "house", "turner"): "chris turner",
    ("87R", "house", "hernandez"): "ana hernandez",
    ("88R", "house", "hernandez"): "ana hernandez",
    ("89R", "house", "hernandez"): "ana hernandez",
    ("87R", "house", "johnson a"): "ann johnson",
    ("87R", "house", "johnson j d"): "jarvis johnson",
    ("87R", "house", "johnson j e"): "julie johnson",
    ("88R", "house", "johnson a"): "ann johnson",
    ("88R", "house", "johnson j d"): "jarvis johnson",
    ("88R", "house", "johnson j e"): "julie johnson",
    ("89R", "house", "johnson"): "ann johnson",
    ("87R", "house", "smith"): "reggie smith",
    ("88R", "house", "smith"): "reggie smith",
    ("87R", "house", "wilson"): "terry m wilson",
    ("88R", "house", "wilson"): "terry m wilson",
    ("89R", "house", "wilson"): "terry m wilson",
    ("87R", "house", "martinez"): "armando martinez",
    ("88R", "house", "martinez"): "armando martinez",
    ("89R", "house", "martinez"): "armando martinez",
    ("87R", "house", "ordaz perez"): "claudia ordaz",
    ("87R", "house", "rodriguez"): "eddie rodriguez",
    ("88R", "house", "dutton"): "harold v dutton",
    ("88R", "house", "jetton"): "jacey jetton",
    ("88R", "house", "harris c j"): "cody harris",
    ("88R", "house", "harris c e"): "caroline harris",
}


def resolve_printed_name(
    printed_name: str,
    session: str,
    chamber: str,
    roster: list[dict[str, Any]],
) -> tuple[int | None, str]:
    """
    Fail-closed resolver: returns (lrlMemberId, reason) where reason is
    'exact_surname', 'surname_initial', 'speaker_title', 'explicit_alias',
    'unmatched', or 'ambiguous'.
    """
    raw = printed_name.strip()
    norm = norm_ascii(raw)

    # 1. Speaker title in House journals
    if chamber == "house" and norm in ("mr speaker", "speaker", "the speaker"):
        target_speaker = "dustin burrows" if session == "89R" else "dade phelan"
        for m in roster:
            if target_speaker in norm_ascii(m["fullName"]):
                return m["lrlMemberId"], "speaker_title"

    # 2. Explicit verified alias table (compound/marriage/disambiguated names)
    alias_key = (session, chamber, norm)
    if alias_key in EXPLICIT_JOURNAL_ALIASES:
        want = EXPLICIT_JOURNAL_ALIASES[alias_key]
        matches = [m for m in roster if want in norm_ascii(m["fullName"])]
        if len(matches) == 1:
            return matches[0]["lrlMemberId"], "explicit_alias"

    # 3. Parse "Surname, Initial(s)" (House) or "Initial. Surname" (Senate)
    surname_q = norm
    initial_q: str | None = None
    if "," in raw:
        parts = [p.strip() for p in raw.split(",", 1)]
        surname_q = norm_ascii(parts[0])
        initial_q = norm_ascii(parts[1])
    elif re.match(r"^[A-Z]\.\s+", raw):
        parts = raw.split(".", 1)
        initial_q = norm_ascii(parts[0])
        surname_q = norm_ascii(parts[1])

    candidates: list[dict[str, Any]] = []
    for m in roster:
        surnames, given = extract_name_variants(m["fullName"], m["sortName"])
        if surname_q in surnames or surname_q.replace("-", " ") in surnames:
            candidates.append(m)

    if len(candidates) == 1:
        return candidates[0]["lrlMemberId"], "exact_surname"

    if len(candidates) > 1 and initial_q:
        init_toks = initial_q.split()
        narrowed: list[dict[str, Any]] = []
        for m in candidates:
            _, given = extract_name_variants(m["fullName"], m["sortName"])
            full_norm = norm_ascii(m["fullName"])
            if init_toks[0] in given or any(t.startswith(init_toks[0]) for t in full_norm.split()[:-1]):
                narrowed.append(m)
        if len(narrowed) == 1:
            return narrowed[0]["lrlMemberId"], "surname_initial"
        # Try matching two initials like "J.D." vs "J.E."
        if len(init_toks) >= 2 and len(narrowed) > 1:
            narrowed2 = []
            for m in narrowed:
                toks = [t for t in norm_ascii(m["fullName"]).split()[:-1] if t]
                if len(toks) >= 2 and toks[0].startswith(init_toks[0]) and toks[1].startswith(init_toks[1]):
                    narrowed2.append(m)
            if len(narrowed2) == 1:
                return narrowed2[0]["lrlMemberId"], "surname_initial"

    # 4. Fallback: full substring match for compound names like "Garcia Hernandez"
    if not candidates:
        sub_matches = [m for m in roster if surname_q and surname_q in norm_ascii(m["fullName"])]
        if len(sub_matches) == 1:
            return sub_matches[0]["lrlMemberId"], "exact_surname"

    return None, "ambiguous" if len(candidates) > 1 else "unmatched"


def main() -> int:
    print("1) Fetching official Texas LRL rosters for 87R, 88R, 89R...", flush=True)
    lrl_receipts: list[dict[str, Any]] = []
    by_session_chamber: dict[tuple[str, str], list[dict[str, Any]]] = {}
    members_by_lrl: dict[int, dict[str, Any]] = {}

    for leg in [87, 88, 89]:
        receipt, rows = parse_lrl_session_roster(leg)
        lrl_receipts.append(receipt)
        sess = f"{leg}R"
        for row in rows:
            by_session_chamber.setdefault((sess, row["chamber"]), []).append(row)
            lid = row["lrlMemberId"]
            if lid not in members_by_lrl:
                members_by_lrl[lid] = {
                    "lrlMemberId": lid,
                    "fullName": row["fullName"],
                    "sortName": row["sortName"],
                    "party": row["party"],
                    "latestChamber": row["chamber"],
                    "latestDistrict": row["district"],
                    "sessionsServed": [sess],
                    "sessionSeats": {sess: {"chamber": row["chamber"], "district": row["district"]}},
                    "yearsRaw": row["yearsRaw"],
                    "homeCityCounty": row["homeCityCounty"],
                    "lrlProfileUrl": row["lrlProfileUrl"],
                    "houseMemberCode": None,
                    "officialPageUrl": None,
                    "committees89R": [],
                    "journalPrintedNames": {},
                    "is90RVerifiedReference": False,
                }
            else:
                entry = members_by_lrl[lid]
                if sess not in entry["sessionsServed"]:
                    entry["sessionsServed"].append(sess)
                entry["sessionSeats"][sess] = {"chamber": row["chamber"], "district": row["district"]}
                entry["latestChamber"] = row["chamber"]
                entry["latestDistrict"] = row["district"]
                if row["party"]:
                    entry["party"] = row["party"]

    print(f"   LRL unique members across 87R-89R: {len(members_by_lrl)}", flush=True)

    # 2. Merge official 181 member websites (gives House memberCode & officialPageUrl)
    websites_data = json.loads((DATA_TX / "official-member-websites-20261225.json").read_text(encoding="utf-8"))
    roster_89_by_seat: dict[tuple[str, int], list[dict[str, Any]]] = {}
    for ch in ("house", "senate"):
        for r in by_session_chamber.get(("89R", ch), []):
            if r["district"] is not None:
                roster_89_by_seat.setdefault((ch, r["district"]), []).append(r)

    websites_matched = 0
    for w in websites_data["members"]:
        seat = (w["chamber"], w["district"])
        cands = roster_89_by_seat.get(seat, [])
        chosen: dict[str, Any] | None = None
        if len(cands) == 1:
            chosen = cands[0]
        elif len(cands) > 1:
            wn = norm_ascii(w["name"])
            for c in cands:
                # Match by surname overlap
                last = norm_ascii(c["fullName"]).split()[-1]
                if last in wn:
                    chosen = c
                    break
            if chosen is None:
                chosen = cands[-1]
        if chosen:
            entry = members_by_lrl[chosen["lrlMemberId"]]
            entry["officialPageUrl"] = w["officialPageUrl"]
            if w["chamber"] == "house":
                entry["houseMemberCode"] = w["memberCode"]
            websites_matched += 1

    # 3. Merge 89R committee rosters (80 committees)
    committees_data = json.loads((DATA_TX / "89r-committee-rosters-20261225.json").read_text(encoding="utf-8"))
    cmte_assignments_matched = 0
    for c in committees_data["committees"]:
        ch = c["chamber"]
        roster89 = by_session_chamber.get(("89R", ch), [])
        for cm in c["members"]:
            # Name looks like "Rep. Ryan Guillen" or "Sen. Bryan Hughes"
            stripped = re.sub(r"^(?:Rep|Sen)\.\s*", "", cm["name"]).strip()
            norm_s = norm_ascii(stripped)
            # Match against 89R roster by full name or surname+first
            hit = None
            for r in roster89:
                if norm_ascii(r["fullName"]) == norm_s:
                    hit = r
                    break
            if hit is None:
                toks = [t for t in norm_s.split() if t not in ("jr", "sr", "ii", "iii")]
                if len(toks) >= 2:
                    matches = [
                        r for r in roster89
                        if toks[-1] in norm_ascii(r["fullName"]).split()
                        and toks[0][:3] in norm_ascii(r["fullName"])
                    ]
                    if len(matches) == 1:
                        hit = matches[0]
            if hit:
                members_by_lrl[hit["lrlMemberId"]]["committees89R"].append(
                    {"code": c["committeeCode"], "name": c["committeeName"], "role": cm["role"]}
                )
                cmte_assignments_matched += 1

    # 4. Merge verified 90R & historical LRL references from research/texas-public-source-evidence-20261216.json
    pub_ev = json.loads((REPO_ROOT / "research" / "texas-public-source-evidence-20261216.json").read_text(encoding="utf-8"))
    added_from_90r = 0
    for ref in pub_ev.get("identityReferences", []):
        lid = int(ref["lrlId"])
        if lid in members_by_lrl:
            members_by_lrl[lid]["is90RVerifiedReference"] = True
            if ref.get("seatReference90R"):
                members_by_lrl[lid]["seatReference90R"] = ref["seatReference90R"]
        else:
            seat_ref = ref.get("seatReference90R") or {}
            members_by_lrl[lid] = {
                "lrlMemberId": lid,
                "fullName": ref.get("publicName", ""),
                "sortName": "",
                "party": None,
                "latestChamber": seat_ref.get("chamber"),
                "latestDistrict": seat_ref.get("district"),
                "sessionsServed": ["90R-projected"] if seat_ref else [],
                "sessionSeats": {},
                "yearsRaw": "",
                "homeCityCounty": "",
                "lrlProfileUrl": f"https://lrl.texas.gov/legeLeaders/members/memberDisplay.cfm?memberID={lid}",
                "houseMemberCode": None,
                "officialPageUrl": None,
                "committees89R": [],
                "journalPrintedNames": {},
                "is90RVerifiedReference": True,
                "seatReference90R": seat_ref or None,
            }
            added_from_90r += 1

    # 5. Resolve ALL printed ballot names across all 6 87R-89R official floor-vote shards!
    print("2) Resolving all 1,226,241 printed ballot choices across 87R-89R shards...", flush=True)
    ballot_stats_by_shard: list[dict[str, Any]] = []
    total_choices = 0
    total_resolved = 0
    unresolved_examples: list[dict[str, Any]] = []

    for sess in ["87R", "88R", "89R"]:
        for ch in ["house", "senate"]:
            shard_path = DATA_TX / "votes" / f"{sess.lower()}-{ch}-votes.json.gz"
            shard = json.loads(gzip.open(shard_path, "rt", encoding="utf-8").read())
            roster = by_session_chamber.get((sess, ch), [])

            name_counts: dict[str, int] = {}
            for v in shard["votes"]:
                for nm in v["yeas"] + v["nays"] + v["presentNotVoting"]:
                    name_counts[nm] = name_counts.get(nm, 0) + 1

            shard_total = sum(name_counts.values())
            shard_resolved = 0
            shard_unresolved: list[dict[str, Any]] = []
            resolved_names_map: dict[str, int] = {}

            for nm, cnt in sorted(name_counts.items()):
                lid, reason = resolve_printed_name(nm, sess, ch, roster)
                if lid is not None:
                    shard_resolved += cnt
                    resolved_names_map[nm] = lid
                    members_by_lrl[lid]["journalPrintedNames"].setdefault(f"{sess}:{ch}", [])
                    if nm not in members_by_lrl[lid]["journalPrintedNames"][f"{sess}:{ch}"]:
                        members_by_lrl[lid]["journalPrintedNames"][f"{sess}:{ch}"].append(nm)
                else:
                    shard_unresolved.append({"printedName": nm, "ballotCount": cnt, "reason": reason})

            total_choices += shard_total
            total_resolved += shard_resolved
            rate = round(shard_resolved / shard_total, 5) if shard_total else 1.0
            ballot_stats_by_shard.append(
                {
                    "session": sess,
                    "chamber": ch,
                    "uniquePrintedNames": len(name_counts),
                    "resolvedPrintedNames": len(resolved_names_map),
                    "unresolvedPrintedNamesCount": len(shard_unresolved),
                    "totalChoices": shard_total,
                    "resolvedChoices": shard_resolved,
                    "resolutionRate": rate,
                    "unresolvedDetails": shard_unresolved,
                }
            )
            for u in shard_unresolved:
                unresolved_examples.append({"session": sess, "chamber": ch, **u})
            print(
                f"   [{sess} {ch}] names={len(resolved_names_map)}/{len(name_counts)} "
                f"choices={shard_resolved:,}/{shard_total:,} ({rate*100:.2f}%) "
                f"unresolved={len(shard_unresolved)}",
                flush=True,
            )

    overall_rate = round(total_resolved / total_choices, 5) if total_choices else 1.0
    sorted_members = sorted(members_by_lrl.values(), key=lambda x: x["lrlMemberId"])

    out = {
        "schemaVersion": "texas-stage1-identity-crosswalk-v1",
        "jurisdiction": "us-tx",
        "collectedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "stage": "stage_1_evidence_collection",
        "lrlRosterSources": lrl_receipts,
        "summary": {
            "totalUniqueMembers": len(sorted_members),
            "membersFrom87Rto89RLrl": len(sorted_members) - added_from_90r,
            "additional90RProjectedMembers": added_from_90r,
            "officialWebsitesMatched": websites_matched,
            "committee89RAssignmentsMatched": cmte_assignments_matched,
            "totalFloorBallotChoicesChecked": total_choices,
            "resolvedFloorBallotChoices": total_resolved,
            "overallBallotResolutionRate": overall_rate,
            "unresolvedPrintedNameCount": len(unresolved_examples),
        },
        "ballotResolutionByShard": ballot_stats_by_shard,
        "members": sorted_members,
    }

    date_tag = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d")
    out_path = DATA_TX / f"identity-crosswalk-{date_tag}.json"
    out_path.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    print(f"\nSaved {out_path.relative_to(REPO_ROOT)}: overall resolution = {overall_rate*100:.3f}% ({total_resolved:,}/{total_choices:,})", flush=True)
    if unresolved_examples:
        print("Unresolved names sample:", unresolved_examples[:15], flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
