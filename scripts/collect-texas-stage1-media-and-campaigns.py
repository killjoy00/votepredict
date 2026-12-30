#!/usr/bin/env python3
"""
Collect Texas Stage 1 Gap 4:
1. Official Texas House member /media and /newsletters pages across all 150 House districts
   (https://house.texas.gov/members/{memberCode}/{media,newsletters}) — capturing official PDF
   newsletters, press releases, and media items to match the 274 Senate press releases already gathered.
2. Broad multi-issue legislator & 2026 candidate profiles, official/campaign websites, biographical
   summaries, and dated press/news references across all 181 seats of the incoming 90th Legislature
   (especially the 28 incoming freshmen and 12 returning prior legislators):
   - Batched Wikipedia API extracts & external links (official sites, campaign sites, Ballotpedia,
     VoteSmart, Texas Tribune, LRL, social profiles) for all 90R seats with Wikipedia pages.
   - District-level cited press/campaign/endorsement references from Wikipedia's
     2026_Texas_House_of_Representatives_election & 2026_Texas_Senate_election for every seat
     (giving rich multi-issue coverage for all 28 incoming freshmen, including those without standalone
     Wikipedia articles yet).
   - Cross-linked with official-member-websites-20261225.json (biographies & Senate press releases)
     and 90r-elected-roster-20261225.json.

Output:
  data/texas/member-media-and-campaigns-20261225.json
"""

from __future__ import annotations

import datetime as dt
import hashlib
import html as html_mod
import json
import re
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

USER_AGENT = "VotePredict-Texas-Stage1-Collector/1.0 (https://github.com/killjoy00/votepredict)"
REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_TX = REPO_ROOT / "data" / "texas"
OUT_PATH = DATA_TX / "member-media-and-campaigns-20261225.json"


def fetch_bytes(url: str, timeout: int = 25, retries: int = 3) -> bytes:
    last_err: Exception | None = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except Exception as exc:
            last_err = exc
            if attempt + 1 < retries:
                time.sleep(0.5 * (attempt + 1))
    raise RuntimeError(f"Failed {url}: {last_err}")


def fetch_house_member_subpages(member: dict[str, Any]) -> dict[str, Any]:
    code = member["memberCode"]
    district = int(member["district"])
    out: dict[str, Any] = {
        "district": district,
        "memberCode": code,
        "name": member.get("name"),
        "mediaUrl": f"https://house.texas.gov/members/{code}/media",
        "newslettersUrl": f"https://house.texas.gov/members/{code}/newsletters",
        "mediaItems": [],
        "newsletterItems": [],
        "errors": [],
    }

    for kind, key_items, url_key in (
        ("media", "mediaItems", "mediaUrl"),
        ("newsletters", "newsletterItems", "newslettersUrl"),
    ):
        url = out[url_key]
        try:
            raw = fetch_bytes(url)
            out[f"{kind}Sha256"] = hashlib.sha256(raw).hexdigest()
            out[f"{kind}Bytes"] = len(raw)
            body = raw.decode("utf-8", errors="replace")
            m_main = re.search(r"<main[^>]*>(.*?)</main>", body, re.S | re.I)
            seg = m_main.group(1) if m_main else body

            seen_hrefs: set[str] = set()
            for am in re.finditer(r'<a[^>]+href="([^"]+)"[^>]*>(.*?)</a>', seg, re.S | re.I):
                href = html_mod.unescape(am.group(1)).strip()
                label = re.sub(r"\s+", " ", html_mod.unescape(re.sub(r"<[^>]+>", " ", am.group(2)))).strip()
                if not href or href.startswith("#") or href.startswith("mailto:"):
                    continue
                if "/members/" in href and href.rstrip("/").endswith(("/email", "/biography", "/committees", "/media", "/newsletters")):
                    continue
                if href.startswith("/"):
                    href = "https://house.texas.gov" + href
                if href in seen_hrefs:
                    continue
                # Keep PDFs, press/media/video/newsletter/external items
                if (
                    ".pdf" in href.lower()
                    or "/pdfs/" in href.lower()
                    or "youtube.com" in href.lower()
                    or "youtu.be" in href.lower()
                    or (href.startswith("http") and "house.texas.gov/members/" not in href)
                ):
                    seen_hrefs.add(href)
                    date_m = re.search(r"(\d{2}[.\-/]\d{2}[.\-/]\d{2,4}|\d{4}[.\-/]\d{2}[.\-/]\d{2})", f"{label} {href}")
                    out[key_items].append(
                        {
                            "title": label or Path(urllib.parse.urlparse(href).path).name,
                            "url": href,
                            "dateHint": date_m.group(1) if date_m else None,
                            "isPdf": ".pdf" in href.lower(),
                        }
                    )
        except Exception as exc:
            out["errors"].append(f"{kind}: {exc}")

    return out


def classify_external_url(url: str) -> str:
    u = url.lower()
    if "house.texas.gov" in u or "senate.texas.gov" in u or "capitol.texas.gov" in u:
        return "official_legislature"
    if "lrl.texas.gov" in u:
        return "lrl_profile"
    if "ballotpedia.org" in u:
        return "ballotpedia"
    if "votesmart.org" in u or "justfacts.votesmart.org" in u:
        return "votesmart"
    if "texastribune.org" in u:
        return "texas_tribune"
    if "followthemoney.org" in u or "transparencyusa.org" in u or "ethics.state.tx.us" in u:
        return "campaign_finance_profile"
    if any(d in u for d in ("twitter.com", "x.com", "facebook.com", "instagram.com", "youtube.com", "linkedin.com")):
        return "social_media"
    if any(k in u for k in ("forhouse", "forsenate", "fortexas", "vote", "campaign", "elect", "4texas", "4tx")):
        return "campaign_website"
    if u.endswith(".gov") or ".gov/" in u:
        return "other_gov"
    return "external_website"


def fetch_wiki_member_profiles(slugs: list[str]) -> dict[str, dict[str, Any]]:
    """Batch-fetch intro extract and external links for Wikipedia member pages."""
    results: dict[str, dict[str, Any]] = {}
    unique_slugs = sorted({s for s in slugs if s})

    # MediaWiki allows up to 20 titles per exintro extract request
    for i in range(0, len(unique_slugs), 20):
        batch = unique_slugs[i : i + 20]
        titles_param = "|".join(s.replace("_", " ") for s in batch)
        # 1. Extracts
        q1 = urllib.parse.urlencode(
            {
                "action": "query",
                "titles": titles_param,
                "prop": "extracts|info",
                "exintro": "1",
                "explaintext": "1",
                "exchars": "700",
                "inprop": "url",
                "redirects": "1",
                "format": "json",
            }
        )
        d1 = json.loads(fetch_bytes(f"https://en.wikipedia.org/w/api.php?{q1}").decode("utf-8"))
        # Build normalized/redirect title map
        norm_map = {n["from"]: n["to"] for n in d1.get("query", {}).get("normalized", [])}
        redir_map = {r["from"]: r["to"] for r in d1.get("query", {}).get("redirects", [])}
        pages1 = {p["title"]: p for p in d1.get("query", {}).get("pages", {}).values() if "missing" not in p}

        # 2. External links (ellimit=max)
        q2 = urllib.parse.urlencode(
            {
                "action": "query",
                "titles": titles_param,
                "prop": "extlinks",
                "ellimit": "max",
                "redirects": "1",
                "format": "json",
            }
        )
        d2 = json.loads(fetch_bytes(f"https://en.wikipedia.org/w/api.php?{q2}").decode("utf-8"))
        pages2 = {p["title"]: p for p in d2.get("query", {}).get("pages", {}).values() if "missing" not in p}

        for orig_slug in batch:
            t = orig_slug.replace("_", " ")
            t = norm_map.get(t, t)
            t = redir_map.get(t, t)
            p1 = pages1.get(t)
            p2 = pages2.get(t)
            if not p1:
                continue
            raw_links = [
                (el.get("url") or el.get("*") or "").strip()
                for el in (p2.get("extlinks") or [])
                if isinstance(el, dict)
            ]
            # Filter to high-signal links (official, campaign, ballotpedia, votesmart, texas tribune, social, finance)
            curated_links = []
            seen_u = set()
            for u in raw_links:
                if not u.startswith(("http://", "https://")) or u in seen_u:
                    continue
                if any(skip in u.lower() for skip in ("web.archive.org", "wikipedia.org", "wikimedia.org", "wikidata.org", "worldcat.org", "viaf.org", "isni.org")):
                    continue
                cat = classify_external_url(u)
                if cat in ("official_legislature", "campaign_website", "ballotpedia", "votesmart", "texas_tribune", "lrl_profile", "campaign_finance_profile", "social_media"):
                    seen_u.add(u)
                    curated_links.append({"category": cat, "url": u})
                elif len(curated_links) < 12 and any(k in u.lower() for k in (".com", ".org", ".tx.us")):
                    # Keep likely personal/campaign sites (root domain or short path)
                    parsed = urllib.parse.urlparse(u)
                    if parsed.path in ("", "/") and not any(news in parsed.netloc.lower() for news in ("nytimes", "washingtonpost", "dallasnews", "houstonchronicle", "statesman", "kxan", "kvue", "wfaa", "cbsnews", "nbc", "abc", "fox", "chron.com", "mysanantonio", "expressnews", "star-telegram", "quorumreport")):
                        seen_u.add(u)
                        curated_links.append({"category": "candidate_or_personal_site", "url": u})

            results[orig_slug] = {
                "wikiTitle": p1.get("title"),
                "wikiUrl": p1.get("fullurl") or f"https://en.wikipedia.org/wiki/{orig_slug}",
                "bioSummary": (p1.get("extract") or "").strip()[:700] or None,
                "externalLinks": curated_links[:16],
            }

    return results


def parse_2026_district_citations(page_title: str) -> tuple[dict[str, Any], dict[int, dict[str, Any]]]:
    """Extract district narrative summary + dated press/campaign citations from 2026 election Wikipedia page."""
    url = f"https://en.wikipedia.org/w/api.php?action=parse&page={page_title}&prop=wikitext|revid&format=json"
    raw = fetch_bytes(url)
    data = json.loads(raw.decode("utf-8"))
    wt = data["parse"]["wikitext"]["*"]
    meta = {
        "page": page_title,
        "url": f"https://en.wikipedia.org/wiki/{page_title}",
        "revid": data["parse"].get("revid"),
        "sha256": hashlib.sha256(raw).hexdigest(),
        "bytes": len(raw),
    }

    def sanitize_extracted_url(raw_url: str) -> str:
        # Guard against malformed comma-joined URLs (e.g. "https://a.com/,%20https://a.com/")
        cleaned = re.split(r",(?:%20|\s)*https?://", raw_url.strip(), maxsplit=1, flags=re.I)[0]
        return cleaned.rstrip(",.;")

    # Build named-ref dictionary for resolving <ref name="..." />
    named_refs: dict[str, dict[str, str | None]] = {}
    for rm in re.finditer(r'<ref\s+name=["\']?([^"\'/>\s]+)["\']?\s*>(.*?)</ref>', wt, re.S | re.I):
        rname = rm.group(1).strip()
        rbody = rm.group(2)
        u_m = re.search(r"\|\s*url\s*=\s*(https?://[^|\s}<]+)", rbody, re.I) or re.search(r"(https?://[^\s\]<>|]+)", rbody)
        t_m = re.search(r"\|\s*title\s*=\s*([^|}\n]+)", rbody, re.I)
        d_m = re.search(r"\|\s*date\s*=\s*([^|}\n]+)", rbody, re.I)
        w_m = re.search(r"\|\s*(?:website|work|publisher|newspaper)\s*=\s*([^|}\n]+)", rbody, re.I)
        if u_m:
            named_refs[rname] = {
                "url": sanitize_extracted_url(u_m.group(1)),
                "title": re.sub(r"\[\[([^\]|]+\|)?([^\]]+)\]\]", r"\2", t_m.group(1)).strip() if t_m else None,
                "date": d_m.group(1).strip() if d_m else None,
                "publisher": re.sub(r"\[\[([^\]|]+\|)?([^\]]+)\]\]", r"\2", w_m.group(1)).strip() if w_m else None,
            }

    out: dict[int, dict[str, Any]] = {}
    pat = re.compile(r"^===\s*District\s+(\d+)\s*===$", re.M)
    matches = list(pat.finditer(wt))
    for i, m in enumerate(matches):
        dist = int(m.group(1))
        start = m.end()
        end = matches[i + 1].start() if i + 1 < len(matches) else len(wt)
        next_h2 = re.search(r"^==[^=]", wt[start:end], re.M)
        if next_h2:
            end = start + next_h2.start()
        blk = wt[start:end]

        # Extract narrative prose before first Election box
        box_pos = blk.find("{{Election box")
        prose_raw = blk[:box_pos] if box_pos != -1 else blk[:1500]
        # Strip files, templates, refs
        prose = re.sub(r"\[\[File:[^\n]+\]\]", "", prose_raw)
        prose = re.sub(r"<ref[^>]*>.*?</ref>", "", prose, flags=re.S)
        prose = re.sub(r"<ref[^/]*/>", "", prose)
        prose = re.sub(r"\{\{[^}]+\}\}", "", prose)
        prose = re.sub(r"\[\[([^\]|]+\|)?([^\]]+)\]\]", r"\2", prose)
        prose = re.sub(r"'{2,3}", "", prose)
        prose = re.sub(r"\s+", " ", prose).strip()

        # Extract all citations in this district section (both inline and named)
        cites = []
        seen_urls = set()
        for cm in re.finditer(r"<ref[^>]*>(.*?)</ref>", blk, re.S | re.I):
            rbody = cm.group(1)
            u_m = re.search(r"\|\s*url\s*=\s*(https?://[^|\s}<]+)", rbody, re.I) or re.search(r"(https?://[^\s\]<>|]+)", rbody)
            if not u_m:
                continue
            u = sanitize_extracted_url(u_m.group(1))
            if u in seen_urls or "results.texas-election.com" in u.lower():
                continue
            seen_urls.add(u)
            t_m = re.search(r"\|\s*title\s*=\s*([^|}\n]+)", rbody, re.I)
            d_m = re.search(r"\|\s*date\s*=\s*([^|}\n]+)", rbody, re.I)
            w_m = re.search(r"\|\s*(?:website|work|publisher|newspaper)\s*=\s*([^|}\n]+)", rbody, re.I)
            cites.append(
                {
                    "url": u,
                    "title": re.sub(r"\[\[([^\]|]+\|)?([^\]]+)\]\]", r"\2", t_m.group(1)).strip() if t_m else None,
                    "date": d_m.group(1).strip() if d_m else None,
                    "publisher": re.sub(r"\[\[([^\]|]+\|)?([^\]]+)\]\]", r"\2", w_m.group(1)).strip() if w_m else None,
                }
            )
        for nm in re.finditer(r'<ref\s+name=["\']?([^"\'/>\s]+)["\']?\s*/>', blk, re.I):
            ref = named_refs.get(nm.group(1).strip())
            if ref and ref["url"] not in seen_urls and "results.texas-election.com" not in ref["url"].lower():
                seen_urls.add(ref["url"])
                cites.append(ref)

        out[dist] = {
            "district2026Summary": prose[:600] if prose else None,
            "pressCitations": cites[:10],
        }

    return meta, out


def main() -> int:
    t0 = time.time()
    fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    official_web = json.loads((DATA_TX / "official-member-websites-20261225.json").read_text(encoding="utf-8"))
    roster_90r = json.loads((DATA_TX / "90r-elected-roster-20261225.json").read_text(encoding="utf-8"))

    house_members = [m for m in official_web["members"] if m["chamber"] == "house"]
    print(f"1) Fetching official /media & /newsletters for all {len(house_members)} Texas House districts...", flush=True)
    house_media_records = []
    with ThreadPoolExecutor(max_workers=16) as ex:
        futs = [ex.submit(fetch_house_member_subpages, m) for m in house_members]
        for fut in as_completed(futs):
            house_media_records.append(fut.result())
    house_media_records.sort(key=lambda x: x["district"])

    house_media_items_total = sum(len(r["mediaItems"]) for r in house_media_records)
    house_news_items_total = sum(len(r["newsletterItems"]) for r in house_media_records)
    house_with_media = sum(1 for r in house_media_records if r["mediaItems"])
    house_with_news = sum(1 for r in house_media_records if r["newsletterItems"])
    house_errors = sum(len(r["errors"]) for r in house_media_records)
    print(
        f"   House official pages done ({time.time()-t0:.1f}s): "
        f"{house_media_items_total} media items ({house_with_media} districts), "
        f"{house_news_items_total} newsletters ({house_with_news} districts), {house_errors} errors",
        flush=True,
    )

    print("2) Fetching Wikipedia bio summaries & official/campaign/Ballotpedia/VoteSmart links for 90R roster...", flush=True)
    slugs = [s["wikiSlug"] for s in roster_90r["seats"] if s.get("wikiSlug")]
    wiki_profiles = fetch_wiki_member_profiles(slugs)
    print(f"   Retrieved {len(wiki_profiles)} Wikipedia member profiles", flush=True)

    print("3) Extracting 2026 district race narratives & dated press citations (covering incoming freshmen)...", flush=True)
    h_meta, h_cites = parse_2026_district_citations("2026_Texas_House_of_Representatives_election")
    s_meta, s_cites = parse_2026_district_citations("2026_Texas_Senate_election")

    # Join everything cleanly per 90R seat (181 seats)
    house_media_by_dist = {r["district"]: r for r in house_media_records}
    senate_web_by_dist = {int(m["district"]): m for m in official_web["members"] if m["chamber"] == "senate"}

    seat_profiles = []
    for s in roster_90r["seats"]:
        ch = s["chamber"]
        d = int(s["district"])
        wp = wiki_profiles.get(s.get("wikiSlug")) if s.get("wikiSlug") else None
        dc = (h_cites if ch == "house" else s_cites).get(d, {})
        hm = house_media_by_dist.get(d) if ch == "house" else None
        sw = senate_web_by_dist.get(d) if ch == "senate" else None

        ext_links = (wp or {}).get("externalLinks") or []
        campaign_sites = [x["url"] for x in ext_links if x["category"] in ("campaign_website", "candidate_or_personal_site")]
        ballotpedia_url = next((x["url"] for x in ext_links if x["category"] == "ballotpedia"), None)
        votesmart_url = next((x["url"] for x in ext_links if x["category"] == "votesmart"), None)
        tribune_url = next((x["url"] for x in ext_links if x["category"] == "texas_tribune"), None)

        seat_profiles.append(
            {
                "seatId": s["seatId"],
                "chamber": ch,
                "district": d,
                "electedMemberName": s["electedMemberName"],
                "party": s["party"],
                "status": s["status"],
                "vacant": s["vacant"],
                "lrlMemberId": s["lrlMemberId"],
                "wikiUrl": (wp or {}).get("wikiUrl"),
                "bioSummary": (wp or {}).get("bioSummary"),
                "campaignOrPersonalSites": campaign_sites,
                "ballotpediaUrl": ballotpedia_url,
                "votesmartUrl": votesmart_url,
                "texasTribuneUrl": tribune_url,
                "externalLinks": ext_links,
                "district2026Summary": dc.get("district2026Summary"),
                "pressCitations2026": dc.get("pressCitations") or [],
                "officialHouseMediaCount": len(hm["mediaItems"]) if hm else 0,
                "officialHouseNewsletterCount": len(hm["newsletterItems"]) if hm else 0,
                "officialSenatePressReleaseCount": len(sw.get("pressReleases") or []) if sw else 0,
            }
        )

    filled_seats = [p for p in seat_profiles if not p["vacant"]]
    freshmen = [p for p in filled_seats if p["status"] == "incoming_freshman"]

    summary = {
        "totalHouseDistrictsScraped": len(house_media_records),
        "houseFetchErrors": house_errors,
        "officialHouseMediaItems": house_media_items_total,
        "officialHouseNewsletterItems": house_news_items_total,
        "houseDistrictsWithMedia": house_with_media,
        "houseDistrictsWithNewsletters": house_with_news,
        "total90RSeatsProfiled": len(seat_profiles),
        "filled90RSeats": len(filled_seats),
        "seatsWithWikiBio": sum(1 for p in filled_seats if p["bioSummary"]),
        "seatsWithExternalLinks": sum(1 for p in filled_seats if p["externalLinks"]),
        "seatsWithCampaignOrPersonalSite": sum(1 for p in filled_seats if p["campaignOrPersonalSites"]),
        "seatsWithBallotpedia": sum(1 for p in filled_seats if p["ballotpediaUrl"]),
        "seatsWithVoteSmart": sum(1 for p in filled_seats if p["votesmartUrl"]),
        "seatsWith2026PressCitations": sum(1 for p in filled_seats if p["pressCitations2026"]),
        "total2026PressCitations": sum(len(p["pressCitations2026"]) for p in filled_seats),
        "incomingFreshmenTotal": len(freshmen),
        "incomingFreshmenWithBioOrSummary": sum(1 for p in freshmen if p["bioSummary"] or p["district2026Summary"]),
        "incomingFreshmenWithPressOrExternalLinks": sum(1 for p in freshmen if p["pressCitations2026"] or p["externalLinks"]),
    }

    payload = {
        "schemaVersion": "texas-stage1-media-and-campaigns-v1",
        "jurisdiction": "us-tx",
        "collectedAtUtc": fetched_at,
        "stage": "stage_1_evidence_collection",
        "sources": [
            {
                "key": "house_official_media_and_newsletters",
                "urlPattern": "https://house.texas.gov/members/{memberCode}/{media,newsletters}",
                "districtsFetched": len(house_media_records),
                "errors": house_errors,
            },
            h_meta,
            s_meta,
            {
                "key": "wikipedia_member_profiles_api",
                "url": "https://en.wikipedia.org/w/api.php",
                "profilesFetched": len(wiki_profiles),
            },
        ],
        "summary": summary,
        "houseOfficialMediaAndNewsletters": house_media_records,
        "seatProfiles90R": seat_profiles,
    }

    OUT_PATH.write_text(json.dumps(payload, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"\nDONE in {time.time()-t0:.1f}s! Wrote {OUT_PATH.relative_to(REPO_ROOT)} ({OUT_PATH.stat().st_size:,} bytes)")
    print("Summary:", json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
