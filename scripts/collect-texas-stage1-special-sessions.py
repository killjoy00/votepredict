#!/usr/bin/env python3
"""
Collect Texas Stage 1 Gap #2: Official Special Sessions (87(1)-(3), 88(1)-(4), 89(1)-(2))
Floor Roll-Call Votes & Committee Roll-Call Votes from official TLO Salsa Journal API
and TLO official committee minutes HTMLs.

Reuses the exact zero-fabrication parsers from collect-texas-stage1-votes.py and
collect-texas-stage1-committee-votes.py, plus explicitly tags Senate shorthand
dissent-only rolls (`dissentOnlyPrinted: true`) without fabricating unprinted Yeas.

Outputs:
  - data/texas/special-sessions-votes-87-89-20261225.json.gz
  - data/texas/special-sessions-manifest-87-89-20261225.json
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import gzip
import hashlib
import importlib.util
import json
import re
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_TX = REPO_ROOT / "data" / "texas"
USER_AGENT = "VotePredict-Texas-Stage1-Collector/1.0 (+https://github.com/killjoy00/votepredict)"

SPECIAL_SESSIONS = [
    (87, "1", "871"),
    (87, "2", "872"),
    (87, "3", "873"),
    (88, "1", "881"),
    (88, "2", "882"),
    (88, "3", "883"),
    (88, "4", "884"),
    (89, "1", "891"),
    (89, "2", "892"),
]


def load_module(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, str(path))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def fetch_json(url: str) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=25) as resp:
        return json.loads(resp.read().decode("utf-8"))


def list_special_journals(votes_mod):
    """Enumerate all official House & Senate special-session daily journal HTML URLs via Salsa API."""
    jobs = []
    for leg in (87, 88, 89):
        for ch_code, chamber, base_url in (("H", "house", "https://journals.house.texas.gov"), ("S", "senate", "https://journals.senate.texas.gov")):
            api_url = f"https://salsajournalwebservices.legis.texas.gov/api/v1/JournalWebSite/journals-for-legislature/{leg}/{ch_code}"
            sessions = fetch_json(api_url)
            for s_obj in sessions:
                scode = str(s_obj.get("sessionCode") or "").strip()
                if scode == "R" or not scode.isdigit():
                    continue
                sess_label = f"{leg}{scode}"
                for j in s_obj.get("journals") or []:
                    rel = j.get("htmlUrl") or j.get("journalHtmlUrl") or j.get("url")
                    if not rel:
                        # Construct from fileName if provided
                        fn = j.get("htmlFileName") or j.get("fileName")
                        if fn:
                            prefix = "hjrnl" if ch_code == "H" else "sjrnl"
                            rel = f"/{prefix}/{sess_label}/html/{fn}"
                    if not rel:
                        continue
                    full_url = rel if rel.startswith("http") else f"{base_url}{rel if rel.startswith('/') else '/' + rel}"
                    day_num = j.get("dayNumber") or j.get("day")
                    jdate = (j.get("journalDate") or j.get("date") or "")[:10]
                    jobs.append((sess_label, chamber, day_num, jdate, full_url))
    return jobs


def fetch_and_parse_journal(job, votes_mod):
    sess_label, chamber, day_num, jdate, url = job
    try:
        raw, sha, fetched_at = votes_mod.fetch_bytes(url, timeout=30, retries=3)
    except Exception as exc:
        return {"error": str(exc), "url": url, "session": sess_label, "chamber": chamber}

    text_html = raw.decode("cp1252", errors="replace") if b"charset=utf-8" not in raw[:1024].lower() else raw.decode("utf-8", errors="replace")
    lines = votes_mod.html_to_lines(text_html)
    if chamber == "house":
        votes = votes_mod.parse_house_journal(lines, sess_label, jdate, url, sha)
    else:
        votes = votes_mod.parse_senate_journal(lines, sess_label, jdate, url, sha)
        # Explicitly flag Texas Senate shorthand dissent-only rolls (zero fabrication!)
        for v in votes:
            py = v.get("printedYeas") or 0
            pn = v.get("printedNays") or 0
            pp = v.get("printedPresentNotVoting") or 0
            yeas_l = len(v.get("yeas") or [])
            nays_l = len(v.get("nays") or [])
            pnv_l = len(v.get("presentNotVoting") or [])
            if v.get("namedVotesPrinted") and not v.get("tallyVerified"):
                if yeas_l == 0 and py > 0 and nays_l == pn and pnv_l == pp:
                    v["dissentOnlyPrinted"] = True
                else:
                    v["dissentOnlyPrinted"] = False
            else:
                v["dissentOnlyPrinted"] = False

    return {
        "journal": {
            "session": sess_label,
            "chamber": chamber,
            "dayNumber": day_num,
            "date": jdate,
            "url": url,
            "sha256": sha,
            "bytes": len(raw),
            "voteCount": len(votes),
        },
        "votes": votes,
    }


def main() -> int:
    t0 = time.time()
    fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    votes_mod = load_module("tx_votes", REPO_ROOT / "scripts" / "collect-texas-stage1-votes.py")
    cmte_mod = load_module("tx_cmte", REPO_ROOT / "scripts" / "collect-texas-stage1-committee-votes.py")

    # 1. Special-session floor journals via Salsa API
    print("1) Enumerating 87(1)-(3), 88(1)-(4), 89(1)-(2) special-session floor journals via Salsa API...", flush=True)
    jobs = []
    for leg in (87, 88, 89):
        for ch_code, chamber, base_url in (("H", "house", "https://journals.house.texas.gov"), ("S", "senate", "https://journals.senate.texas.gov")):
            sessions = fetch_json(f"https://salsajournalwebservices.legis.texas.gov/api/v1/JournalWebSite/journals-for-legislature/{leg}/{ch_code}")
            for s_obj in sessions:
                scode = str(s_obj.get("session") or "").strip()
                if scode == "R" or not scode.isdigit():
                    continue
                sess_label = f"{leg}{scode}"
                for d_obj in s_obj.get("legislativeDates") or []:
                    jdate = str(d_obj.get("legislativeDate") or "")[:10]
                    for day in d_obj.get("legislativeDays") or []:
                        rel = day.get("htmlPath") or ""
                        if not rel:
                            continue
                        full_url = rel if rel.startswith("http") else f"{base_url}{rel if rel.startswith('/') else '/' + rel}"
                        jobs.append((sess_label, chamber, day.get("legislativeDay"), jdate, full_url))

    print(f"   Discovered {len(jobs)} official special-session journal files across 9 special sessions", flush=True)

    journals_meta = []
    floor_votes = []
    floor_errors = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as ex:
        futs = [ex.submit(fetch_and_parse_journal, j, votes_mod) for j in jobs]
        for fut in concurrent.futures.as_completed(futs):
            res = fut.result()
            if "error" in res:
                floor_errors.append(res)
            else:
                journals_meta.append(res["journal"])
                floor_votes.extend(res["votes"])
    print(f"   Floor journals done ({time.time()-t0:.1f}s): {len(journals_meta)} fetched, {len(floor_votes)} floor roll calls, {len(floor_errors)} errors", flush=True)

    # 2. Special-session committee minutes HTMLs via TLO ByCommittee + MeetingsByCmte
    # Note: TLO stores biennium committee minutes (including special-session & interim hearings) under tlodocs/{87R,88R,89R}/minutes/html/.
    # We scan special-session committee rosters (e.g. select committees created only for called sessions) and collect any minutes not already in committee-votes-87r-89r-20261225.json.gz.
    print("2) Scanning special-session committee rosters (871-892) for any minutes beyond regular biennium set...", flush=True)
    idx, idx_any, cmte89_members = cmte_mod.load_crosswalk()
    existing_cmte_urls: set[str] = set()
    existing_cmte_path = DATA_TX / "committee-votes-87r-89r-20261225.json.gz"
    if existing_cmte_path.exists():
        with gzip.open(existing_cmte_path, "rt", encoding="utf-8") as ef:
            existing_cmte_urls = {f["url"].lower() for f in json.load(ef).get("files", [])}

    cmte_jobs = []
    seen_cmte_key = set()
    for leg_num, scode, sess_label in SPECIAL_SESSIONS:
        for ch in ("H", "S"):
            try:
                cmtes = cmte_mod.get_committees(sess_label, ch)
            except Exception:
                cmtes = []
            for code, name in cmtes:
                ck = (leg_num, ch, code)
                if ck not in seen_cmte_key:
                    seen_cmte_key.add(ck)
                    cmte_jobs.append((leg_num, sess_label, ch, code, name))

    min_map: dict[str, tuple[str, str, str, str, str]] = {}
    def list_sp_mins(j):
        leg_num, sess_label, ch, code, name = j
        u = f"https://capitol.texas.gov/Committees/MeetingsByCmte.aspx?Leg={leg_num}&Chamber={ch}&CmteCode={code}"
        h = cmte_mod.fetch_bytes(u).decode("utf-8", errors="replace")
        paths = sorted(set(re.findall(rf"tlodocs/{leg_num}[R1-9]/minutes/html/[^\"'<>\s]+", h, re.I)))
        return (sess_label, "house" if ch == "H" else "senate", code, name, paths)

    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as ex:
        for sess_label, chamber, code, name, paths in ex.map(list_sp_mins, cmte_jobs):
            for p in paths:
                full_u = f"https://capitol.texas.gov/{p.lstrip('/')}".lower()
                if full_u not in existing_cmte_urls:
                    min_map.setdefault(p.lower(), (sess_label, chamber, code, name, p))

    min_jobs = sorted(min_map.values(), key=lambda x: (x[0], x[1], x[4]))
    print(f"   Found {len(min_jobs)} additional special-session committee minutes HTML files not yet in 87R-89R shard", flush=True)

    cmte_files = []
    cmte_votes = []
    cmte_errors = []
    # Map special session label to parent regular session for crosswalk lookup (891->89R, 884->88R, 873->87R)
    def run_cmte_file(job):
        sess_label, chamber, code, name, rel_path = job
        parent_sess = f"{sess_label[:2]}R"
        res = cmte_mod.process_minutes_file((parent_sess, chamber, code, name, rel_path), idx, idx_any, cmte89_members)
        if "error" not in res:
            res["file"]["session"] = sess_label
            for v in res["votes"]:
                v["session"] = sess_label
        return res

    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as ex:
        futs = [ex.submit(run_cmte_file, j) for j in min_jobs]
        for fut in concurrent.futures.as_completed(futs):
            res = fut.result()
            if "error" in res:
                cmte_errors.append(res)
            else:
                cmte_files.append(res["file"])
                cmte_votes.extend(res["votes"])
    print(f"   Special committee minutes done ({time.time()-t0:.1f}s): {len(cmte_files)} files, {len(cmte_votes)} committee votes, {len(cmte_errors)} errors", flush=True)

    # Sort & save compact gzipped shard + manifest
    journals_meta.sort(key=lambda x: (x["session"], x["chamber"], x["url"]))
    floor_votes.sort(key=lambda x: (x.get("session", ""), x.get("chamber", ""), x.get("date", ""), x.get("recordNumber") or 0))
    cmte_files.sort(key=lambda x: (x["session"], x["chamber"], x["url"]))
    cmte_votes.sort(key=lambda x: (x["session"], x["chamber"], x["committeeCode"], x["date"] or "", x["seq"]))

    shard_path = DATA_TX / "special-sessions-votes-87-89-20261225.json.gz"
    shard_payload = {
        "schemaVersion": "texas-stage1-special-sessions-87-89-v1",
        "collectedAtUtc": fetched_at,
        "sessions": [s[2] for s in SPECIAL_SESSIONS],
        "floorJournals": journals_meta,
        "floorVotes": floor_votes,
        "committeeMinutesFiles": cmte_files,
        "committeeVotes": cmte_votes,
    }
    raw_json = (json.dumps(shard_payload, separators=(",", ":"), ensure_ascii=False) + "\n").encode("utf-8")
    with gzip.open(shard_path, "wb", compresslevel=9) as gz:
        gz.write(raw_json)
    shard_sha = hashlib.sha256(shard_path.read_bytes()).hexdigest()

    house_floor = [v for v in floor_votes if v.get("chamber") == "house"]
    senate_floor = [v for v in floor_votes if v.get("chamber") == "senate"]
    floor_choices = sum(
        len(v.get("yeas") or []) + len(v.get("nays") or []) + len(v.get("presentNotVoting") or [])
        for v in floor_votes
    )
    cmte_ballots = sum(len(v.get("ballots") or []) for v in cmte_votes)
    cmte_linked = sum(1 for v in cmte_votes for b in (v.get("ballots") or []) if b.get("id") is not None)

    by_session: dict[str, dict[str, int]] = {}
    for _, _, sl in SPECIAL_SESSIONS:
        by_session[sl] = {
            "floorJournals": sum(1 for j in journals_meta if j["session"] == sl),
            "floorRollCalls": sum(1 for v in floor_votes if v.get("session") == sl),
            "committeeMinutesFiles": sum(1 for c in cmte_files if c["session"] == sl),
            "committeeRollCalls": sum(1 for v in cmte_votes if v.get("session") == sl),
        }

    manifest = {
        "schemaVersion": "texas-stage1-special-sessions-manifest-v1",
        "jurisdiction": "us-tx",
        "sessions": [s[2] for s in SPECIAL_SESSIONS],
        "collectedAtUtc": fetched_at,
        "stage": "stage_1_evidence_collection",
        "shard": {
            "path": "data/texas/special-sessions-votes-87-89-20261225.json.gz",
            "sha256": shard_sha,
            "compressedBytes": shard_path.stat().st_size,
            "uncompressedBytes": len(raw_json),
        },
        "summary": {
            "floorJournalsFetched": len(journals_meta),
            "floorFetchErrors": len(floor_errors),
            "totalFloorRollCalls": len(floor_votes),
            "houseFloorRollCalls": len(house_floor),
            "senateFloorRollCalls": len(senate_floor),
            "houseFloorTallyVerificationRate": round(
                sum(1 for v in house_floor if v.get("tallyVerified")) / len(house_floor), 6
            ) if house_floor else 1.0,
            "senateDissentOnlyShorthandRolls": sum(1 for v in senate_floor if v.get("dissentOnlyPrinted")),
            "totalFloorBallotChoices": floor_choices,
            "committeeMinutesFetched": len(cmte_files),
            "committeeFetchErrors": len(cmte_errors),
            "totalCommitteeRollCalls": len(cmte_votes),
            "totalCommitteeNamedBallots": cmte_ballots,
            "committeeBallotLrlLinkRate": round(cmte_linked / cmte_ballots, 6) if cmte_ballots else 1.0,
            "bySession": by_session,
        },
    }

    mpath = DATA_TX / "special-sessions-manifest-87-89-20261225.json"
    mpath.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"\nDONE in {time.time()-t0:.1f}s! Shard={shard_path.stat().st_size:,} B")
    print("Summary:", json.dumps(manifest["summary"], indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
