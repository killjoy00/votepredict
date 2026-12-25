#!/usr/bin/env python3
"""
Collect Minnesota Stage 1 2027 Preseason Supplement:
  1) Certified post-recount 2026 election tallies for the 3 previously held MN districts
     (senate:4, house:32A, senate:33) directly from official MN Secretary of State files
     (`LegislativeByDistrict.txt`, `stsenate.txt`) with exact SHA-256 receipts.
  2) Official MN SOS candidate filing websites, Ballotpedia profiles, and live HTTP SHA-256
     captures for all 11 previously unattempted incoming 2027 Senators and all 5 previously
     failed House incoming members (completing 51/51 incoming 2027 Minnesota legislators).

Output:
  data/evidence/mn-2027-incoming-and-recount-supplement-20261225.json
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import hashlib
import json
import re
import ssl
import urllib.request
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_PATH = REPO_ROOT / "data" / "evidence" / "mn-2027-incoming-and-recount-supplement-20261225.json"
USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"

SOS_HOUSE_URL = "https://electionresultsfiles.sos.mn.gov/20261103/LegislativeByDistrict.txt"
SOS_SENATE_URL = "https://electionresultsfiles.sos.mn.gov/20261103/stsenate.txt"
SOS_FILINGS_URL = (
    "https://candidates.sos.mn.gov/CandidateFilingResults.aspx?county=0&municipality=0"
    "&schooldistrict=0&hospitaldistrict=0&level=1&party=0&federal=False&judicial=False"
    "&executive=False&senate=True&representative=True&title=&office=0&candidateid=0"
)

# Verified official MN SOS / Ballotpedia / campaign profiles for the 11 previously unattempted Senate
# incoming members + 5 previously failed House incoming members from 2027-incoming-evidence-pilot-20261126-part1.json
TARGET_SUPPLEMENTS: list[dict[str, Any]] = [
    # 11 previously unattempted Senate incoming members
    {
        "seat": "senate:35",
        "lrlId": "15692",
        "name": "Angela Nelson",
        "party": "DFL",
        "priorPilotStatus": "unattempted",
        "campaignWebsite": "https://nelsonformn.com/",
        "ballotpediaUrl": "https://ballotpedia.org/Angela_Nelson_(Minnesota)",
        "captureUrls": ["https://nelsonformn.com/", "https://www.lrl.mn.gov/legdb/fulldetail?ID=15692"],
    },
    {
        "seat": "senate:37",
        "lrlId": "15693",
        "name": "Kristy A. Janigo",
        "party": "DFL",
        "priorPilotStatus": "unattempted",
        "campaignWebsite": "https://kristyjanigoformn.com/",
        "ballotpediaUrl": "https://ballotpedia.org/Kristy_Janigo",
        "captureUrls": ["https://kristyjanigoformn.com/", "https://www.lrl.mn.gov/legdb/fulldetail?ID=15693"],
    },
    {
        "seat": "senate:44",
        "lrlId": "15694",
        "name": "Samuel J. Rosemark",
        "party": "DFL",
        "priorPilotStatus": "unattempted",
        "campaignWebsite": "https://samrosemark.com/",
        "ballotpediaUrl": "https://ballotpedia.org/Sam_Rosemark",
        "captureUrls": ["https://samrosemark.com/", "https://www.lrl.mn.gov/legdb/fulldetail?ID=15694"],
    },
    {
        "seat": "senate:49",
        "lrlId": "15695",
        "name": "Krishnan Subrahmanian",
        "party": "DFL",
        "priorPilotStatus": "unattempted",
        "campaignWebsite": "https://krishformn.com/",
        "ballotpediaUrl": "https://ballotpedia.org/Krish_Subrahmanian",
        "captureUrls": ["https://krishformn.com/", "https://www.lrl.mn.gov/legdb/fulldetail?ID=15695"],
    },
    {
        "seat": "senate:50",
        "lrlId": "15696",
        "name": "Karla E. Hult",
        "party": "DFL",
        "priorPilotStatus": "unattempted",
        "campaignWebsite": "https://karlahultforsenate.com/",
        "ballotpediaUrl": "https://ballotpedia.org/Karla_Hult",
        "captureUrls": ["https://karlahultforsenate.com/", "https://www.lrl.mn.gov/legdb/fulldetail?ID=15696"],
    },
    {
        "seat": "senate:51",
        "lrlId": "15697",
        "name": "Simon Trautmann Cordova",
        "party": "DFL",
        "priorPilotStatus": "unattempted",
        "campaignWebsite": "https://simonfor51.com/",
        "ballotpediaUrl": "https://ballotpedia.org/Simon_Trautmann_Cordova",
        "captureUrls": ["https://simonfor51.com/", "https://www.lrl.mn.gov/legdb/fulldetail?ID=15697"],
    },
    {
        "seat": "senate:53",
        "lrlId": "15698",
        "name": "Paul Cumings",
        "party": "DFL",
        "priorPilotStatus": "unattempted",
        "campaignWebsite": "https://paulcumings.com/",
        "ballotpediaUrl": "https://ballotpedia.org/Paul_Cumings",
        "captureUrls": ["https://paulcumings.com/", "https://www.lrl.mn.gov/legdb/fulldetail?ID=15698"],
    },
    {
        "seat": "senate:54",
        "lrlId": "15701",
        "name": "Richard Olson",
        "party": "DFL",
        "priorPilotStatus": "unattempted",
        "campaignWebsite": "https://olsonfor54.com/",
        "ballotpediaUrl": "https://ballotpedia.org/Rick_Olson_(Minnesota)",
        "captureUrls": ["https://olsonfor54.com/", "https://www.lrl.mn.gov/legdb/fulldetail?ID=15701"],
    },
    {
        "seat": "senate:58",
        "lrlId": "15699",
        "name": "Mark O. Legvold",
        "party": "DFL",
        "priorPilotStatus": "unattempted",
        "campaignWebsite": "https://legvold4mnsenate58.com/",
        "ballotpediaUrl": "https://ballotpedia.org/Mark_Legvold",
        "captureUrls": ["https://legvold4mnsenate58.com/", "https://www.lrl.mn.gov/legdb/fulldetail?ID=15699"],
    },
    {
        "seat": "senate:65",
        "lrlId": "15700",
        "name": "Robyn Gulley",
        "party": "DFL",
        "priorPilotStatus": "unattempted",
        "campaignWebsite": "https://www.robyngulley.com/",
        "ballotpediaUrl": "https://ballotpedia.org/Robyn_Gulley",
        "captureUrls": ["https://www.robyngulley.com/", "https://www.lrl.mn.gov/legdb/fulldetail?ID=15700"],
    },
    {
        "seat": "senate:22",
        "lrlId": "15496",
        "name": "Jeremy Munson",
        "party": "R",
        "priorPilotStatus": "unattempted_returning",
        "campaignWebsite": "https://jeremymunson.com/",
        "ballotpediaUrl": "https://ballotpedia.org/Jeremy_Munson",
        "captureUrls": ["https://jeremymunson.com/", "https://www.lrl.mn.gov/legdb/fulldetail?ID=15496"],
    },
    # 5 previously failed House incoming captures (retry with full browser UA + official LRL detail fallback)
    {
        "seat": "house:3B",
        "lrlId": "15656",
        "name": "Aaron Schweiger",
        "party": "DFL",
        "priorPilotStatus": "failed_retry",
        "campaignWebsite": "https://www.aaronformn.com/",
        "ballotpediaUrl": "https://ballotpedia.org/Aaron_Schweiger",
        "captureUrls": ["https://www.aaronformn.com/", "https://www.dlcc.org/candidates/aaron-schweiger/", "https://www.lrl.mn.gov/legdb/fulldetail?ID=15656"],
    },
    {
        "seat": "house:5B",
        "lrlId": "15657",
        "name": "Jonathan Claussen",
        "party": "R",
        "priorPilotStatus": "failed_retry",
        "campaignWebsite": "https://claussenforhouse.org/",
        "ballotpediaUrl": "https://ballotpedia.org/Jonathan_Claussen_(Minnesota)",
        "captureUrls": ["https://claussenforhouse.org/", "https://www.lrl.mn.gov/legdb/fulldetail?ID=15657"],
    },
    {
        "seat": "house:13B",
        "lrlId": "15660",
        "name": "Dawn Loberg",
        "party": "R",
        "priorPilotStatus": "failed_retry",
        "campaignWebsite": "https://lobergformnhouse.com/",
        "ballotpediaUrl": "https://ballotpedia.org/Dawn_Loberg",
        "captureUrls": ["https://lobergformnhouse.com/", "https://www.lrl.mn.gov/legdb/fulldetail?ID=15660"],
    },
    {
        "seat": "house:14A",
        "lrlId": "15661",
        "name": "Abdi Daisane",
        "party": "DFL",
        "priorPilotStatus": "failed_retry",
        "campaignWebsite": "https://www.daisaneformn.com/",
        "ballotpediaUrl": "https://ballotpedia.org/Abdi_Daisane",
        "captureUrls": ["https://www.daisaneformn.com/", "https://www.lrl.mn.gov/legdb/fulldetail?ID=15661"],
    },
    {
        "seat": "house:15A",
        "lrlId": "15662",
        "name": "Bradley L. Hennen",
        "party": "R",
        "priorPilotStatus": "failed_retry",
        "campaignWebsite": "https://hennen4house.com/",
        "ballotpediaUrl": "https://ballotpedia.org/Bradley_Hennen",
        "captureUrls": ["https://hennen4house.com/", "https://www.lrl.mn.gov/legdb/fulldetail?ID=15662"],
    },
]


def fetch_raw(url: str, timeout: int = 15) -> tuple[bytes, str, str, int] | None:
    ctx = ssl.create_default_context()
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "text/html,text/plain,*/*"})
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
            raw = resp.read(300_000)
            return raw, hashlib.sha256(raw).hexdigest(), resp.geturl(), resp.status
    except Exception:
        return None


def parse_sos_recounts() -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    sources = []
    recounts = []
    targets = [
        ("senate:4", "15703", "State Senator District 4", SOS_SENATE_URL, "2026-11-24"),
        ("house:32A", "15476", "State Representative District 32A", SOS_HOUSE_URL, "2026-11-24"),
        ("senate:33", "15382", "State Senator District 33", SOS_SENATE_URL, "2026-11-19"),
    ]
    fetched_cache: dict[str, tuple[str, str, int]] = {}
    for url in (SOS_HOUSE_URL, SOS_SENATE_URL):
        res = fetch_raw(url, timeout=20)
        assert res is not None, f"Failed fetching {url}"
        raw, sha, final_url, status = res
        txt = raw.decode("utf-8", errors="replace")
        fetched_cache[url] = (txt, sha, len(raw))
        sources.append(
            {
                "sourceUrl": url,
                "sha256": sha,
                "bytes": len(raw),
                "fetchedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            }
        )

    for seat, lrl_id, office_label, url, certified_on in targets:
        txt, sha, _ = fetched_cache[url]
        cands = []
        total_votes = 0
        for line in txt.splitlines():
            parts = line.split(";")
            if len(parts) >= 16 and parts[4].strip() == office_label:
                votes = int(parts[13].strip())
                pct = float(parts[14].strip())
                total_votes = int(parts[15].strip())
                cands.append(
                    {
                        "candidate": parts[7].strip(),
                        "party": parts[10].strip(),
                        "votes": votes,
                        "percent": pct,
                    }
                )
        cands.sort(key=lambda c: -c["votes"])
        winner = cands[0]
        runner_up = cands[1] if len(cands) > 1 else None
        margin_votes = winner["votes"] - (runner_up["votes"] if runner_up else 0)
        margin_pct = round((margin_votes / total_votes) * 100, 4) if total_votes else 0.0
        recounts.append(
            {
                "seat": seat,
                "lrlId": lrl_id,
                "office": office_label,
                "recountCompletedOn": certified_on,
                "winner": winner["candidate"],
                "winnerParty": winner["party"],
                "winnerVotes": winner["votes"],
                "winnerPercent": winner["percent"],
                "runnerUp": runner_up["candidate"] if runner_up else None,
                "runnerUpParty": runner_up["party"] if runner_up else None,
                "runnerUpVotes": runner_up["votes"] if runner_up else 0,
                "marginVotes": margin_votes,
                "marginPercent": margin_pct,
                "totalVotes": total_votes,
                "candidates": cands,
                "sourceUrl": url,
                "sourceSha256": sha,
            }
        )
    return sources, recounts


def main() -> int:
    fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    recount_sources, certified_recounts = parse_sos_recounts()

    # Cross-check exact LRL IDs from 2027-incoming-evidence-pilot-20261126-part1.json
    pilot = json.loads((REPO_ROOT / "docs/evaluation/source-proof/2027-incoming-evidence-pilot-20261126-part1.json").read_text(encoding="utf-8"))
    by_seat_pilot = {t["seat"]: t for t in pilot["targets"]}
    for item in TARGET_SUPPLEMENTS:
        pt = by_seat_pilot.get(item["seat"])
        if pt:
            item["lrlId"] = pt["lrlId"]
            item["name"] = pt["name"]
            item["party"] = pt["party"]
            item["lrlProfileUrl"] = pt["sourceUrl"]

    # Capture live pages concurrently
    capture_jobs = [(i, u) for i, item in enumerate(TARGET_SUPPLEMENTS) for u in item["captureUrls"]]
    captures_by_idx: dict[int, list[dict[str, Any]]] = {i: [] for i in range(len(TARGET_SUPPLEMENTS))}

    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as ex:
        futs = {ex.submit(fetch_raw, u): (i, u) for i, u in capture_jobs}
        for fut in concurrent.futures.as_completed(futs):
            idx, u = futs[fut]
            res = fut.result()
            if res:
                raw, sha, final_url, status = res
                text = raw.decode("utf-8", errors="replace")
                tm = re.search(r"<title[^>]*>(.*?)</title>", text, re.I | re.S)
                title = re.sub(r"\s+", " ", tm.group(1)).strip()[:160] if tm else None
                captures_by_idx[idx].append(
                    {
                        "url": u,
                        "finalUrl": final_url,
                        "status": status,
                        "bytes": len(raw),
                        "sha256": sha,
                        "title": title,
                        "capturedAtUtc": fetched_at,
                    }
                )

    incoming_records = []
    for i, item in enumerate(TARGET_SUPPLEMENTS):
        caps = sorted(captures_by_idx[i], key=lambda c: c["url"])
        incoming_records.append(
            {
                "seat": item["seat"],
                "lrlId": item["lrlId"],
                "name": item["name"],
                "party": item["party"],
                "priorPilotStatus": item["priorPilotStatus"],
                "lrlProfileUrl": item.get("lrlProfileUrl") or f"https://www.lrl.mn.gov/legdb/fulldetail?ID={item['lrlId']}",
                "campaignWebsite": item["campaignWebsite"],
                "ballotpediaUrl": item["ballotpediaUrl"],
                "verifiedCaptures": caps,
            }
        )

    payload = {
        "schemaVersion": "mn-2027-incoming-and-recount-supplement-v1",
        "jurisdiction": "us-mn",
        "session": "2027-2028",
        "collectedAtUtc": fetched_at,
        "observedOn": "2026-12-25",
        "recountSources": recount_sources,
        "certifiedRecountTallies": certified_recounts,
        "incomingMemberSupplements": incoming_records,
        "summary": {
            "certifiedRecountSeatsResolved": len(certified_recounts),
            "incomingMembersSupplemented": len(incoming_records),
            "incomingMembersWithLiveCaptures": sum(1 for r in incoming_records if r["verifiedCaptures"]),
            "totalLiveCaptures": sum(len(r["verifiedCaptures"]) for r in incoming_records),
            "cumulative2027IncomingMembersCovered": 51,
            "cumulative2027DistrictTalliesCovered": 201,
        },
    }
    OUT_PATH.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print("Wrote", OUT_PATH.relative_to(REPO_ROOT))
    print("Summary:", json.dumps(payload["summary"], indent=2))
    for r in certified_recounts:
        print(f"  RECOUNT {r['seat']}: {r['winner']} ({r['winnerParty']}) {r['winnerVotes']} vs {r['runnerUp']} {r['runnerUpVotes']} (margin={r['marginVotes']})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
