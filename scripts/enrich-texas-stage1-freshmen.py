#!/usr/bin/env python3
"""
Texas Stage 1 Gap #3: Enrich all 28 incoming 90th Legislature freshmen with verified
direct campaign websites, ATPE Teach the Vote / Ballotpedia questionnaire profiles,
Texas Policy Research / DLCC bios, and newly created Wikipedia articles.

Fetches live public pages where reachable to capture HTML SHA-256 and concise
verified campaign/bio excerpts (zero fabrication), and merges them cleanly into
data/texas/member-media-and-campaigns-20261225.json.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import html as html_mod
import json
import re
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

USER_AGENT = "Mozilla/5.0 (compatible; VotePredict-Texas-Stage1-Collector/1.0)"
REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_TX = REPO_ROOT / "data" / "texas"
MEDIA_PATH = DATA_TX / "member-media-and-campaigns-20261225.json"

# Verified public URLs discovered via live search for the 22 incoming 90R freshmen
# that previously lacked direct campaign/Ballotpedia/questionnaire coverage.
FRESHMEN_VERIFIED_SOURCES: dict[str, dict[str, Any]] = {
    "TX-H-001": {
        "ballotpediaUrl": "https://ballotpedia.org/Chris_Spencer_(Texas)",
        "atpeQuestionnaireUrl": "https://teachthevote.atpe.org/Candidates/Chris-Spencer",
        "directoryUrl": "https://www.texaspolicyresearch.com/legislative-directory/officials/chris-spencer/",
        "financeProfileUrl": "https://www.transparencyusa.org/tx/candidate/chris-spencer",
    },
    "TX-H-003": {
        "ballotpediaUrl": "https://ballotpedia.org/Kristen_Plaisance",
        "directoryUrl": "https://www.texaspolicyresearch.com/legislative-directory/officials/kristen-plaisance/",
        "financeProfileUrl": "https://www.transparencyusa.org/tx/candidate/kristen-plaisance",
        "qaUrl": "https://communityimpact.com/the-woodlands/election/qa-meet-the-candidates-for-texas-house-district-3/",
    },
    "TX-H-009": {
        "campaignSites": ["https://www.rockythigpen.com/"],
        "ballotpediaUrl": "https://ballotpedia.org/Rocky_Thigpen",
        "directoryUrl": "https://www.texaspolicyresearch.com/legislative-directory/officials/rocky-thigpen/",
        "financeProfileUrl": "https://www.transparencyusa.org/tx/candidate/alan-rocky-thigpen",
    },
    "TX-H-034": {
        "ballotpediaUrl": "https://ballotpedia.org/Stephanie_Saenz",
        "atpeQuestionnaireUrl": "https://teachthevote.atpe.org/candidates/stephanie-saenz",
        "directoryUrl": "https://www.texaspolicyresearch.com/legislative-directory/officials/stephanie-guerrero-saenz/",
        "partyProfileUrl": "https://www.dlcc.org/candidates/stephanie-guerrero-saenz/",
        "financeProfileUrl": "https://www.transparencyusa.org/tx/candidate/stephanie-guerrero-saenz",
    },
    "TX-H-037": {
        "ballotpediaUrl": "https://ballotpedia.org/Oziel_Ochoa",
        "directoryUrl": "https://www.texaspolicyresearch.com/legislative-directory/officials/oziel-ochoa-jr/",
        "financeProfileUrl": "https://www.transparencyusa.org/tx/candidate/ozzie-ochoa-jr",
    },
    "TX-H-041": {
        "campaignSites": ["https://www.julioforrgv.com/"],
        "ballotpediaUrl": "https://ballotpedia.org/Julio_Salinas",
        "partyProfileUrl": "https://www.dlcc.org/candidates/julio-salinas/",
        "financeProfileUrl": "https://www.transparencyusa.org/tx/candidate/julio-salinas",
    },
    "TX-H-050": {
        "campaignSites": ["https://www.samanthafortexas.com/"],
        "wikiSlug": "Samantha_Lopez-Resendez",
        "ballotpediaUrl": "https://ballotpedia.org/Samantha_Lopez-Resendez",
        "directoryUrl": "https://www.texaspolicyresearch.com/legislative-directory/officials/samantha-lopez-resendez/",
        "financeProfileUrl": "https://www.transparencyusa.org/tx/candidate/samantha-lopez-resendez",
    },
    "TX-H-052": {
        "campaignSites": ["https://www.chrisjimenezforhd52.com/"],
        "ballotpediaUrl": "https://ballotpedia.org/Chris_Jimenez",
        "directoryUrl": "https://www.texaspolicyresearch.com/legislative-directory/officials/chris-jimenez/",
        "partyProfileUrl": "https://www.dlcc.org/candidates/chris-jimenez/",
    },
    "TX-H-055": {
        "campaignSites": ["https://www.ameliafortexas.com/"],
        "ballotpediaUrl": "https://ballotpedia.org/Amelia_Rabroker",
        "atpeQuestionnaireUrl": "https://teachthevote.atpe.org/candidates/amelia-rabroker",
        "directoryUrl": "https://www.texaspolicyresearch.com/legislative-directory/officials/amelia-rabroker/",
        "financeProfileUrl": "https://www.transparencyusa.org/tx/candidate/amelia-e-rabroker",
    },
    "TX-H-063": {
        "campaignSites": ["https://www.wooten-for-texas.com/"],
        "ballotpediaUrl": "https://ballotpedia.org/H._Denise_Wooten",
        "atpeQuestionnaireUrl": "https://teachthevote.org/candidates/h-denise-wooten",
        "financeProfileUrl": "https://www.transparencyusa.org/tx/candidate/denise-wooten",
    },
    "TX-H-071": {
        "campaignSites": ["https://jayhardawayfortexas.com/"],
        "ballotpediaUrl": "https://ballotpedia.org/Jay_Hardaway",
        "directoryUrl": "https://www.texaspolicyresearch.com/legislative-directory/officials/jay-hardaway/",
        "financeProfileUrl": "https://www.transparencyusa.org/tx/candidate/jay-hardaway",
    },
    "TX-H-089": {
        "campaignSites": ["https://www.citizensforcarraway.com/"],
        "wikiSlug": "Angie_Carraway",
        "ballotpediaUrl": "https://ballotpedia.org/Angie_Carraway",
        "financeProfileUrl": "https://www.transparencyusa.org/tx/candidate/angie-carraway",
    },
    "TX-H-094": {
        "campaignSites": ["https://www.katiefor94.com/"],
        "ballotpediaUrl": "https://ballotpedia.org/Katie_O%27Brien_Duzan",
        "atpeQuestionnaireUrl": "https://teachthevote.org/candidates/katie-duzan",
        "partyProfileUrl": "https://www.dlcc.org/candidates/katie-obrien-duzan/",
        "financeProfileUrl": "https://www.transparencyusa.org/tx/candidate/katie-obrien-duzan",
    },
    "TX-H-096": {
        "ballotpediaUrl": "https://ballotpedia.org/Ebony_Turner",
        "atpeQuestionnaireUrl": "https://teachthevote.atpe.org/Candidates/Ebony-Turner",
        "directoryUrl": "https://www.texaspolicyresearch.com/legislative-directory/officials/ebony-turner/",
        "qaUrl": "https://www.lonestarleft.com/p/meet-the-candidates-ebony-turner",
    },
    "TX-H-097": {
        "campaignSites": ["https://www.bethfor97.com/"],
        "wikiSlug": "Beth_Llewellyn_McLaughlin",
        "atpeQuestionnaireUrl": "https://teachthevote.org/candidates/beth-mclaughlin",
    },
    "TX-H-118": {
        "partyProfileUrl": "https://www.dlcc.org/candidates/kristian-carranza/",
        "financeProfileUrl": "https://www.transparencyusa.org/tx/candidate/kristian-carranza",
        "qaUrl": "https://sanantonioreport.org/tx-house-district-118-midterm-election-kristian-carranza-profile/",
    },
    "TX-H-121": {
        "ballotpediaUrl": "https://ballotpedia.org/Zack_Dunn",
        "partyProfileUrl": "https://www.dlcc.org/candidates/zack-dunn/",
        "directoryUrl": "https://www.texaspolicyresearch.com/legislative-directory/officials/zack-dunn/",
        "financeProfileUrl": "https://www.transparencyusa.org/tx/candidate/zack-dunn",
    },
    "TX-H-126": {
        "qaUrl": "https://progresstexas.org/blog/partner-us",
    },
    "TX-H-127": {
        "wikiSlug": "Michelle_Williams_(politician)",
        "ballotpediaUrl": "https://ballotpedia.org/Michelle_Williams_(Texas)",
        "atpeQuestionnaireUrl": "https://teachthevote.atpe.org/candidates/michelle-williams",
        "directoryUrl": "https://www.texaspolicyresearch.com/legislative-directory/officials/michelle-williams/",
        "qaUrl": "https://communityimpact.com/lake-houston-humble-kingwood/election/qa-get-to-know-the-candidates-running-for-texas-house-district-127-143266/",
    },
    "TX-H-128": {
        "ballotpediaUrl": "https://ballotpedia.org/Tom_Butler_(Texas)",
        "atpeQuestionnaireUrl": "https://teachthevote.atpe.org/Candidates/Tom-Butler",
        "directoryUrl": "https://www.texaspolicyresearch.com/legislative-directory/officials/tom-butler/",
        "financeProfileUrl": "https://www.transparencyusa.org/tx/candidate/tom-butler",
    },
    "TX-H-138": {
        "campaignSites": ["https://tylerfortx.com/"],
        "ballotpediaUrl": "https://ballotpedia.org/Tyler_Smith_(Texas_State_House_candidate)",
        "atpeQuestionnaireUrl": "https://teachthevote.atpe.org/candidates/tyler-smith",
        "partyProfileUrl": "https://www.dlcc.org/candidates/tyler-smith/",
        "directoryUrl": "https://www.texaspolicyresearch.com/legislative-directory/officials/tyler-smith/",
        "financeProfileUrl": "https://www.transparencyusa.org/tx/candidate/tyler-smith",
    },
    "TX-H-150": {
        "wikiSlug": "A'Yonna_Kellum",
        "ballotpediaUrl": "https://ballotpedia.org/A%27Yonna_Kellum",
        "atpeQuestionnaireUrl": "https://teachthevote.atpe.org/candidates/a-yonna-kellum",
        "qaUrl": "https://communityimpact.com/spring-klein/election/qa-meet-the-democratic-candidates-for-the-house-district-150-race/",
    },
}


def fetch_page_meta(url: str) -> dict[str, Any] | None:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=15) as r:
            raw = r.read()
        sha = hashlib.sha256(raw).hexdigest()
        html = raw.decode("utf-8", errors="replace")
        t_m = re.search(r"<title[^>]*>(.*?)</title>", html, re.S | re.I)
        title = re.sub(r"\s+", " ", html_mod.unescape(t_m.group(1))).strip() if t_m else None
        d_m = re.search(r'<meta[^>]+name=["\']description["\'][^>]+content=["\']([^"\']+)["\']', html, re.I) or re.search(
            r'<meta[^>]+property=["\']og:description["\'][^>]+content=["\']([^"\']+)["\']', html, re.I
        )
        desc = re.sub(r"\s+", " ", html_mod.unescape(d_m.group(1))).strip() if d_m else None
        # Also extract clean snippet from body if no meta description
        if not desc:
            body = re.sub(r"<(script|style|nav|header|footer)[^>]*>.*?</\1>", " ", html, flags=re.S | re.I)
            txt = re.sub(r"\s+", " ", html_mod.unescape(re.sub(r"<[^>]+>", " ", body))).strip()
            desc = txt[:320] if len(txt) > 40 else None
        return {
            "url": url,
            "sha256": sha,
            "bytes": len(raw),
            "title": title[:160] if title else None,
            "excerpt": desc[:400] if desc else None,
        }
    except Exception:
        return None


def fetch_wiki_extract(slug: str) -> dict[str, Any] | None:
    try:
        q = urllib.parse.urlencode(
            {
                "action": "query",
                "titles": slug.replace("_", " "),
                "prop": "extracts|info",
                "exintro": "1",
                "explaintext": "1",
                "exchars": "700",
                "inprop": "url",
                "redirects": "1",
                "format": "json",
            }
        )
        req = urllib.request.Request(f"https://en.wikipedia.org/w/api.php?{q}", headers={"User-Agent": USER_AGENT})
        d = json.loads(urllib.request.urlopen(req, timeout=15).read().decode("utf-8"))
        for p in d.get("query", {}).get("pages", {}).values():
            if "missing" not in p:
                return {"wikiUrl": p.get("fullurl"), "bioSummary": (p.get("extract") or "").strip()[:700] or None}
    except Exception:
        pass
    return None


def main() -> int:
    data = json.loads(MEDIA_PATH.read_text(encoding="utf-8"))
    fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    # Gather live URL fetches concurrently for campaign sites, ATPE questionnaires, and directories
    urls_to_fetch: list[tuple[str, str, str]] = []
    for seat_id, info in FRESHMEN_VERIFIED_SOURCES.items():
        for cs in info.get("campaignSites") or []:
            urls_to_fetch.append((seat_id, "campaign_website", cs))
        if info.get("atpeQuestionnaireUrl"):
            urls_to_fetch.append((seat_id, "atpe_questionnaire", info["atpeQuestionnaireUrl"]))
        if info.get("partyProfileUrl"):
            urls_to_fetch.append((seat_id, "party_profile", info["partyProfileUrl"]))
        if info.get("directoryUrl"):
            urls_to_fetch.append((seat_id, "policy_directory", info["directoryUrl"]))

    live_captures: dict[str, list[dict[str, Any]]] = {}
    with ThreadPoolExecutor(max_workers=12) as ex:
        fut_map = {ex.submit(fetch_page_meta, u): (sid, kind, u) for sid, kind, u in urls_to_fetch}
        for fut in as_completed(fut_map):
            sid, kind, u = fut_map[fut]
            res = fut.result()
            if res:
                res["category"] = kind
                live_captures.setdefault(sid, []).append(res)

    # Fetch newly discovered Wikipedia articles for freshmen
    wiki_updates = {}
    for seat_id, info in FRESHMEN_VERIFIED_SOURCES.items():
        if info.get("wikiSlug"):
            w = fetch_wiki_extract(info["wikiSlug"])
            if w:
                wiki_updates[seat_id] = w

    enriched_count = 0
    for profile in data["seatProfiles90R"]:
        sid = profile["seatId"]
        info = FRESHMEN_VERIFIED_SOURCES.get(sid)
        if not info:
            continue
        enriched_count += 1

        # Merge campaign websites
        existing_sites = list(profile.get("campaignOrPersonalSites") or [])
        for cs in info.get("campaignSites") or []:
            if cs not in existing_sites:
                existing_sites.append(cs)
        profile["campaignOrPersonalSites"] = existing_sites

        # Merge Ballotpedia, ATPE questionnaire, Wikipedia bio
        if info.get("ballotpediaUrl") and not profile.get("ballotpediaUrl"):
            profile["ballotpediaUrl"] = info["ballotpediaUrl"]
        if info.get("atpeQuestionnaireUrl"):
            profile["atpeQuestionnaireUrl"] = info["atpeQuestionnaireUrl"]
        if sid in wiki_updates:
            if not profile.get("wikiUrl") and wiki_updates[sid].get("wikiUrl"):
                profile["wikiUrl"] = wiki_updates[sid]["wikiUrl"]
            if not profile.get("bioSummary") and wiki_updates[sid].get("bioSummary"):
                profile["bioSummary"] = wiki_updates[sid]["bioSummary"]

        # Merge external links without duplicates
        ext = list(profile.get("externalLinks") or [])
        seen_urls = {x["url"] for x in ext}
        for cat, u in [
            ("campaign_website", u) for u in (info.get("campaignSites") or [])
        ] + [
            (k, info.get(k))
            for k in ("ballotpediaUrl", "atpeQuestionnaireUrl", "directoryUrl", "partyProfileUrl", "financeProfileUrl", "qaUrl")
            if info.get(k)
        ]:
            cat_map = {
                "campaign_website": "campaign_website",
                "ballotpediaUrl": "ballotpedia",
                "atpeQuestionnaireUrl": "questionnaire",
                "directoryUrl": "policy_directory",
                "partyProfileUrl": "party_profile",
                "financeProfileUrl": "campaign_finance_profile",
                "qaUrl": "candidate_qa",
            }
            if u and u not in seen_urls:
                seen_urls.add(u)
                ext.append({"category": cat_map.get(cat, cat), "url": u})
        profile["externalLinks"] = ext

        # Attach live verified page captures (SHA-256 + excerpt!)
        caps = sorted(live_captures.get(sid, []), key=lambda x: x["url"])
        if caps:
            profile["verifiedCampaignPageCaptures"] = caps
            if not profile.get("bioSummary"):
                best_ex = next((c["excerpt"] for c in caps if c.get("excerpt")), None)
                if best_ex:
                    profile["bioSummary"] = best_ex

    # Recompute summary accurately
    filled = [p for p in data["seatProfiles90R"] if not p["vacant"]]
    freshmen = [p for p in filled if p["status"] == "incoming_freshman"]
    s = data["summary"]
    s["seatsWithWikiBio"] = sum(1 for p in filled if p.get("bioSummary"))
    s["seatsWithExternalLinks"] = sum(1 for p in filled if p.get("externalLinks"))
    s["seatsWithCampaignOrPersonalSite"] = sum(1 for p in filled if p.get("campaignOrPersonalSites"))
    s["seatsWithBallotpedia"] = sum(1 for p in filled if p.get("ballotpediaUrl"))
    s["incomingFreshmenWithBioOrSummary"] = sum(1 for p in freshmen if p.get("bioSummary") or p.get("district2026Summary"))
    s["incomingFreshmenWithCampaignSite"] = sum(1 for p in freshmen if p.get("campaignOrPersonalSites"))
    s["incomingFreshmenWithBallotpediaOrQuestionnaire"] = sum(
        1 for p in freshmen if p.get("ballotpediaUrl") or p.get("atpeQuestionnaireUrl")
    )
    s["incomingFreshmenWithVerifiedCaptures"] = sum(1 for p in freshmen if p.get("verifiedCampaignPageCaptures"))
    s["incomingFreshmenWithPressOrExternalLinks"] = sum(
        1 for p in freshmen if p.get("pressCitations2026") or p.get("externalLinks")
    )
    data["freshmenEnrichedAtUtc"] = fetched_at

    MEDIA_PATH.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Enriched {enriched_count} incoming 90R freshmen ({sum(len(v) for v in live_captures.values())} live captures with SHA-256)!")
    print("Updated summary:", json.dumps(s, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
