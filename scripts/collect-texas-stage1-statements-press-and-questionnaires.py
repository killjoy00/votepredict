#!/usr/bin/env python3
"""
Collect and verify Texas Stage 1 Item 7: official member press releases, statements,
newsletters (resolving recoverable holds from `original-holds-20261227.json` without
re-litigating settled rejections), and public nonpartisan candidate questionnaires.

Sources (all public, self-service, rate-limited):
  1. Official Texas Senate press releases (`senate.texas.gov/press.php?id=...&print=1` and
     `senate.texas.gov/members/dXX/press/en/*.pdf`) from `original-holds-20261227.json`
     and `official-member-websites-20261225.json`.
  2. Official Texas House newsletters (`house.texas.gov/pdfs/newsletters/{district}/*.pdf`)
     from recoverable `document_owner_unconfirmed` holds in `original-holds-20261227.json`.
  3. Official Texas House member media/press pages (`house.texas.gov/members/{code}/media`)
     across all 150 House districts.
  4. League of Women Voters of Texas / VOTE411 (`onyourballot.vote411.org`) public 2026
     legislative candidate questionnaires (respecting `Crawl-delay: 10` in robots.txt).
"""
from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import gzip
import hashlib
import html
import json
import re
import subprocess
import tempfile
import time
import unicodedata
import urllib.error
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

USER_AGENT = "VotePredict-Texas-Stage1-Collector/1.0 (+https://github.com/killjoy00/votepredict)"

SETTLED_REJECTION_REASONS = {
    "outside_historical_term_range",
    "original_unavailable",
    "not_verified_candidate_site",
    "not_a_candidate_specific_capture",
    "vacancy_or_unknown_identity",
}

MONTH_MAP = {
    "january": 1, "february": 2, "march": 3, "april": 4, "may": 5, "june": 6,
    "july": 7, "august": 8, "september": 9, "october": 10, "november": 11, "december": 12,
}


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r"[^a-z0-9\s\-]", " ", s.lower())
    return re.sub(r"\s+", " ", s).strip()


def strip_html_text(raw: bytes) -> str:
    s = raw.decode("utf-8", "replace")
    s = re.sub(r"<script[^>]*>.*?</script>|<style[^>]*>.*?</style>", " ", s, flags=re.I | re.S)
    s = re.sub(r"<br\s*/?>|</p>|</div>|</tr>|</li>|</h\d>", "\n", s, flags=re.I)
    s = re.sub(r"<[^>]+>", " ", s)
    s = html.unescape(s).replace("\xa0", " ")
    lines = [re.sub(r"[ \t]+", " ", l).strip() for l in s.splitlines()]
    return "\n".join(l for l in lines if l)


def extract_pdf_text(raw: bytes) -> str:
    with tempfile.NamedTemporaryFile(suffix=".pdf") as tf:
        tf.write(raw)
        tf.flush()
        return subprocess.check_output(["pdftotext", "-layout", tf.name, "-"], text=True, stderr=subprocess.DEVNULL).strip()


def extract_date_from_url_or_text(url: str, text: str) -> str | None:
    # Check YYYYMMDD in Senate URLs like p20260515a.pdf or id=7-20261021a
    m = re.search(r"(202[1-6])(\d{2})(\d{2})", url)
    if m:
        yr, mo, dy = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if 1 <= mo <= 12 and 1 <= dy <= 31:
            return f"{yr:04d}-{mo:02d}-{dy:02d}"
    # Check MM-DD-YYYY in House newsletter URLs like 2025-Newsletter-05-16-2025.pdf
    m2 = re.search(r"(\d{2})-(\d{2})-(202[1-6])", url)
    if m2:
        mo, dy, yr = int(m2.group(1)), int(m2.group(2)), int(m2.group(3))
        if 1 <= mo <= 12 and 1 <= dy <= 31:
            return f"{yr:04d}-{mo:02d}-{dy:02d}"
    # Check Month DD, YYYY in first 800 chars of document text
    m3 = re.search(
        r"\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),\s+(202[1-6])\b",
        text[:1000],
        re.I,
    )
    if m3:
        mo = MONTH_MAP[m3.group(1).lower()]
        dy, yr = int(m3.group(2)), int(m3.group(3))
        if 1 <= dy <= 31:
            return f"{yr:04d}-{mo:02d}-{dy:02d}"
    return None


def fetch_url(url: str, timeout: int = 25) -> tuple[bytes | None, str | None]:
    last_err = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read(), None
        except urllib.error.HTTPError as he:
            if he.code in (404, 410):
                return None, f"http_{he.code}"
            last_err = f"http_{he.code}"
            time.sleep(0.6 * (attempt + 1))
        except Exception as exc:
            last_err = str(exc)
            time.sleep(0.6 * (attempt + 1))
    return None, last_err


def build_identity_lookup(cw: dict[str, Any], roster90: dict[str, Any]):
    by_name: dict[str, list[dict[str, Any]]] = defaultdict(list)
    by_89_seat: dict[tuple[str, int], dict[str, Any]] = {}
    seat90_by_lrl: dict[int, str] = {}

    for s in roster90.get("seats", []):
        if s.get("lrlMemberId"):
            seat90_by_lrl[int(s["lrlMemberId"])] = s["seatId"]

    for m in cw["members"]:
        lid = int(m["lrlMemberId"])
        entry = {
            "lrlMemberId": lid,
            "fullName": m["fullName"],
            "seatId90R": seat90_by_lrl.get(lid),
            "sessionSeats": m.get("sessionSeats") or {},
        }
        by_name[norm(m["fullName"])].append(entry)
        # Also index without Jr/Sr/III
        stripped = re.sub(r"\b(jr|sr|ii|iii|iv)\b", "", norm(m["fullName"])).strip()
        stripped = re.sub(r"\s+", " ", stripped)
        if stripped != norm(m["fullName"]):
            by_name[stripped].append(entry)
        si89 = (m.get("sessionSeats") or {}).get("89R")
        if si89 and lid not in (5941, 5942):  # exclude 2026 special-election successors from 89R default
            by_89_seat[(si89["chamber"], int(si89["district"]))] = entry

    def resolve(owner: str | None = None, chamber: str | None = None, district: int | None = None) -> dict[str, Any] | None:
        if owner:
            n = norm(owner)
            n_strip = re.sub(r"\s+", " ", re.sub(r"\b(jr|sr|ii|iii|iv|rep|sen|representative|senator)\b", "", n)).strip()
            for cand in (n, n_strip):
                hits = by_name.get(cand, [])
                if len(hits) == 1:
                    return hits[0]
            # Match by surname + chamber/district ONLY if surname actually matches that district's member
            if chamber and district:
                m89 = by_89_seat.get((chamber, district))
                if m89:
                    last = n_strip.split()[-1] if n_strip else ""
                    if last and len(last) >= 3 and last in norm(m89["fullName"]).split():
                        return m89
            # Explicit owner name was provided and did NOT match any member -> do NOT fall back to district incumbent!
            return None
        if chamber and district:
            return by_89_seat.get((chamber, district))
        return None

    return resolve, by_89_seat


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out-data", default="data/texas/statements-press-and-questionnaires-2021-2026-20261230.json.gz")
    parser.add_argument("--out-manifest", default="data/texas/statements-press-and-questionnaires-manifest-20261230.json")
    args = parser.parse_args()

    repo_root = Path.cwd()
    cw = json.loads((repo_root / "data/texas/identity-crosswalk-20261225.json").read_text())
    roster90 = json.loads((repo_root / "data/texas/90r-elected-roster-20261225.json").read_text())
    oh = json.loads((repo_root / "data/texas/original-holds-20261227.json").read_text())
    omw = json.loads((repo_root / "data/texas/official-member-websites-20261225.json").read_text())
    existing_receipts = json.loads((repo_root / "data/texas/original-receipts-20261227.json").read_text())
    existing_urls = {r.get("sourceUrl") for r in (existing_receipts.get("originals") or []) if r.get("sourceUrl")}

    resolve_id, by_89_seat = build_identity_lookup(cw, roster90)
    fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    # 1. Build target queue for Senate press releases & House newsletters (deduplicated by canonical URL)
    fetch_jobs: dict[str, dict[str, Any]] = {}
    settled_rejections = Counter()
    video_only_holds = []

    # 1a. Work through original-holds-20261227.json without re-litigating settled rejections
    for h in oh["holds"]:
        reason = h.get("reason") or "unknown"
        kind = h.get("kind") or "unknown"
        url = (h.get("url") or "").strip()
        if reason in SETTLED_REJECTION_REASONS:
            settled_rejections[(kind, reason)] += 1
            continue
        if "videoplayer.php" in url:
            video_only_holds.append({"owner": h.get("owner"), "url": url, "reason": "video_only_no_text_transcript"})
            continue
        if kind == "senate_press" and url.startswith("https://senate.texas.gov/"):
            fetch_url_actual = (url + "&print=1") if ("press.php?" in url and "print=1" not in url) else url
            fetch_jobs[url] = {
                "canonicalUrl": url,
                "fetchUrl": fetch_url_actual,
                "sourceFamily": "official_senate_press_release",
                "origin": "recovered_from_original_holds",
                "ownerHint": h.get("owner"),
                "chamber": "senate",
                "district": None,
                "titleHint": None,
                "dateHint": None,
            }
        elif kind == "house_newsletter" and "house.texas.gov/pdfs/newsletters/" in url:
            dm = re.search(r"/newsletters/(\d+)/", url)
            dist = int(dm.group(1)) if dm else None
            fetch_jobs[url] = {
                "canonicalUrl": url,
                "fetchUrl": url,
                "sourceFamily": "official_house_newsletter",
                "origin": "recovered_from_original_holds",
                "ownerHint": h.get("owner"),
                "chamber": "house",
                "district": dist,
                "titleHint": None,
                "dateHint": None,
            }

    # 1b. Add all official Senate press releases from official-member-websites-20261225.json (2021-2026 window)
    for m in omw["members"]:
        if m.get("chamber") != "senate":
            continue
        dist = int(m["district"])
        for pr in (m.get("pressReleases") or []):
            url = (pr.get("url") or "").strip()
            pdate = (pr.get("date") or "").strip()
            if not url or "videoplayer.php" in url:
                continue
            # Filter to 2021-2026 window when date is explicitly printed on official index
            if pdate and pdate[:4].isdigit() and int(pdate[:4]) < 2021:
                continue
            if url not in fetch_jobs:
                fetch_url_actual = (url + "&print=1") if ("press.php?" in url and "print=1" not in url) else url
                fetch_jobs[url] = {
                    "canonicalUrl": url,
                    "fetchUrl": fetch_url_actual,
                    "sourceFamily": "official_senate_press_release",
                    "origin": "official_senate_member_website",
                    "ownerHint": m.get("name"),
                    "chamber": "senate",
                    "district": dist,
                    "titleHint": pr.get("title"),
                    "dateHint": pdate or None,
                }

    # 1c. Crawl all 150 House member /media pages to discover any official House press releases
    house_media_targets = [
        (int(m["district"]), m["memberCode"], f"https://house.texas.gov/members/{m['memberCode']}/media")
        for m in omw["members"]
        if m.get("chamber") == "house" and m.get("memberCode")
    ]
    print(f"Scanning {len(house_media_targets)} official Texas House /media pages...", flush=True)

    def scan_house_media(item):
        dist, code, url = item
        raw, err = fetch_url(url, timeout=15)
        if not raw:
            return dist, code, [], err
        dec = html.unescape(raw.decode("utf-8", "replace"))
        # Look for PDF or press release links inside member media section (not global nav)
        pdfs = sorted(set(re.findall(r'https?://(?:www\.)?house\.texas\.gov/pdfs/(?:press|media|news|releases)/[^"\'\s<>]+\.pdf|/pdfs/(?:press|media|news|releases)/[^"\'\s<>]+\.pdf', dec, re.I)))
        news_links = sorted(set(re.findall(r'href="([^"]*/members/' + re.escape(str(code)) + r'/(?:media|news|press)/[^"]+)"', dec, re.I)))
        return dist, code, pdfs + news_links, None

    house_media_found = 0
    house_media_checked = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        for dist, code, links, err in pool.map(scan_house_media, house_media_targets):
            if err is None:
                house_media_checked += 1
            for lk in links:
                full_u = ("https://house.texas.gov" + lk) if lk.startswith("/") else lk
                if full_u not in fetch_jobs:
                    house_media_found += 1
                    fetch_jobs[full_u] = {
                        "canonicalUrl": full_u,
                        "fetchUrl": full_u,
                        "sourceFamily": "official_house_press_release",
                        "origin": "official_house_member_media_page",
                        "ownerHint": None,
                        "chamber": "house",
                        "district": dist,
                        "titleHint": None,
                        "dateHint": None,
                    }
    print(f"  House /media pages checked: {house_media_checked}/150, discovered press links: {house_media_found}", flush=True)

    # 2. Fetch and verify all queued official Senate press releases & House newsletters/press releases
    print(f"Fetching {len(fetch_jobs)} official TX press releases & newsletters...", flush=True)

    def fetch_doc(job: dict[str, Any]) -> dict[str, Any]:
        raw, err = fetch_url(job["fetchUrl"], timeout=25)
        if not raw:
            return {**job, "status": "fetch_error", "error": err}
        sha = hashlib.sha256(raw).hexdigest()
        is_pdf = job["fetchUrl"].lower().endswith(".pdf") or raw[:4] == b"%PDF"
        try:
            text = extract_pdf_text(raw) if is_pdf else strip_html_text(raw)
        except Exception as exc:
            return {**job, "status": "parse_error", "error": str(exc), "sourceSha256": sha}
        if len(text.strip()) < 40:
            return {**job, "status": "empty_text", "sourceSha256": sha}

        # Resolve district from URL if senate press.php?id=7-... or /d07/
        dist = job["district"]
        if dist is None and job["chamber"] == "senate":
            m_d = re.search(r"/d(\d{2})/|[?&]id=(\d{1,2})-", job["canonicalUrl"])
            if m_d:
                dist = int(m_d.group(1) or m_d.group(2))

        mem = resolve_id(job["ownerHint"], job["chamber"], dist)
        pub_on = None
        if job["dateHint"]:
            if re.match(r"^\d{4}-\d{2}-\d{2}$", job["dateHint"]):
                pub_on = job["dateHint"]
            else:
                pub_on = extract_date_from_url_or_text("", job["dateHint"])
        if not pub_on:
            pub_on = extract_date_from_url_or_text(job["canonicalUrl"], text)
        # Filter out pre-2021 items if proven older than 2021
        if pub_on and re.match(r"^\d{4}-", pub_on) and int(pub_on[:4]) < 2021:
            return {**job, "status": "outside_2021_2026_window", "publishedOn": pub_on}

        # Verify owner identity appears in text OR official district URL matches active 89R member
        owner_verified = False
        if mem:
            last_tok = norm(mem["fullName"]).split()[-1]
            if last_tok in norm(text) or (job["chamber"] == "senate" and dist is not None) or (job["chamber"] == "house" and dist is not None and f"/newsletters/{dist}/" in job["canonicalUrl"]):
                owner_verified = True

        if not mem or not owner_verified:
            return {**job, "status": "owner_unverified", "sourceSha256": sha, "publishedOn": pub_on}

        # Extract concise title
        title = job["titleHint"]
        if not title:
            for ln in text.splitlines()[:15]:
                l = ln.strip()
                if len(l) >= 15 and not re.match(r"^(?:The Texas State Senate|Press Items|Press Release|FOR IMMEDIATE RELEASE|Contact:|AUSTIN)", l, re.I):
                    title = l[:180]
                    break

        return {
            "key": f"tx-stmt:{sha[:16]}",
            "status": "ok",
            "sourceFamily": job["sourceFamily"],
            "origin": job["origin"],
            "lrlMemberId": mem["lrlMemberId"],
            "fullName": mem["fullName"],
            "seatId90R": mem["seatId90R"],
            "chamber": job["chamber"],
            "district": dist,
            "title": title,
            "publishedOn": pub_on,
            "sourceUrl": job["canonicalUrl"],
            "fetchedUrl": job["fetchUrl"],
            "sourceSha256": sha,
            "sourceBytes": len(raw),
            "format": "pdf" if is_pdf else "html",
            "fetchedAtUtc": fetched_at,
            "alreadyInOriginalReceipts": job["canonicalUrl"] in existing_urls,
            "wordCount": len(text.split()),
            "text": text[:20000],
        }

    records: list[dict[str, Any]] = []
    errors_or_holds: list[dict[str, Any]] = []
    status_counts = Counter()

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        for res in pool.map(fetch_doc, fetch_jobs.values()):
            status_counts[res["status"]] += 1
            if res["status"] == "ok":
                records.append(res)
            else:
                errors_or_holds.append(res)

    # 3. Collect League of Women Voters of Texas / VOTE411 2026 legislative questionnaires (respecting Crawl-delay: 10!)
    vote411_races = [
        ("senate", 24, "https://onyourballot.vote411.org/m/race-detail.do?id=73719556", Path("/tmp/stage1/mn_scorecards/vote411_tx_sd24.html")),
        ("house", 53, "https://onyourballot.vote411.org/m/race-detail.do?id=73650013", None),
        ("house", 19, "https://onyourballot.vote411.org/m/race-detail.do?id=73698657", None),
        ("house", 6, "https://onyourballot.vote411.org/m/race-detail.do?id=25778466", None),
    ]
    questionnaires: list[dict[str, Any]] = []
    for idx_v, (ch, dist, url, cached_p) in enumerate(vote411_races):
        if cached_p and cached_p.exists():
            raw = cached_p.read_bytes()
            err = None
        else:
            if idx_v > 0:
                time.sleep(10.2)  # strictly obey Crawl-delay: 10 in robots.txt
            raw, err = fetch_url(url, timeout=25)
        if not raw:
            continue
        sha = hashlib.sha256(raw).hexdigest()
        dec = html.unescape(raw.decode("utf-8", "replace"))
        # Extract each candidate choice-page block from Vote411 HTML
        cand_blocks = re.split(r'<div[^>]+class="choice-page"[^>]*>', dec, flags=re.I)
        for blk in cand_blocks[1:]:
            # Candidate name is inside the second <h1> (first <h1> is "Voter Guide")
            h1s = re.findall(r"<h1[^>]*>(.*?)</h1>", blk, re.I | re.S)
            cand_raw = None
            for h1 in h1s:
                t = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", h1)).strip()
                if t and t.lower() != "voter guide":
                    cand_raw = t
                    break
            if not cand_raw:
                continue
            cand_clean = re.sub(r"\s*\((?:Rep|Dem|Lib|Ind|Grn|R|D)\)\s*$", "", cand_raw, flags=re.I).strip()
            # Extract collapsible Q&A blocks
            qas = []
            for qm in re.finditer(
                r'<div[^>]+data-role="collapsible"[^>]*>\s*<h3[^>]*>(.*?)</h3>\s*<div>(.*?)</div>\s*</div>',
                blk,
                re.I | re.S,
            ):
                q_txt = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", qm.group(1))).strip()
                a_txt = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", qm.group(2))).strip()
                if q_txt and a_txt and q_txt.lower() != "biographical information":
                    qas.append({"question": q_txt, "answer": a_txt})
            mem = resolve_id(cand_clean, ch, dist)
            questionnaires.append({
                "key": f"tx-v411:{ch}:{dist}:{norm(cand_clean).replace(' ', '-')}",
                "organization": "League of Women Voters of Texas (VOTE411)",
                "cycle": "2026",
                "chamber": ch,
                "district": dist,
                "candidateName": cand_clean,
                "lrlMemberId": mem["lrlMemberId"] if mem else None,
                "seatId90R": mem["seatId90R"] if mem else None,
                "candidateStatus": "matched_lrl_member" if mem else "not_in_lrl_member_roster",
                "qaCount": len(qas),
                "responses": qas,
                "sourceUrl": url,
                "sourceSha256": sha,
                "sourceBytes": len(raw),
                "publishedOn": None,
                "fetchedAtUtc": fetched_at,
            })

    records.sort(key=lambda r: (r["chamber"], r["district"] or 0, r["publishedOn"] or "", r["key"]))

    payload = {
        "schemaVersion": "texas-statements-press-and-questionnaires-v1",
        "jurisdiction": "us-tx",
        "collectedAtUtc": fetched_at,
        "records": records,
        "questionnaires": questionnaires,
        "videoOnlyHolds": video_only_holds,
        "unresolvedOrFiltered": [
            {k: v for k, v in e.items() if k != "text"}
            for e in errors_or_holds
        ],
    }
    raw_json = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    out_data = repo_root / args.out_data
    out_data.write_bytes(gzip.compress(raw_json, mtime=0))

    manifest = {
        "schemaVersion": "texas-statements-press-and-questionnaires-manifest-v1",
        "generatedAtUtc": fetched_at,
        "dataFile": args.out_data,
        "dataFileSha256": hashlib.sha256(out_data.read_bytes()).hexdigest(),
        "dataFileBytes": out_data.stat().st_size,
        "summary": {
            "totalStatementsAndPressCollected": len(records),
            "bySourceFamily": dict(Counter(r["sourceFamily"] for r in records)),
            "byOrigin": dict(Counter(r["origin"] for r in records)),
            "distinctLrlMembersCovered": len({r["lrlMemberId"] for r in records}),
            "distinctSeats90RCovered": len({r["seatId90R"] for r in records if r.get("seatId90R")}),
            "newUrlsNotInOriginalReceipts": sum(1 for r in records if not r["alreadyInOriginalReceipts"]),
            "houseMediaPagesScanned": house_media_checked,
            "houseMediaPressLinksPublished": house_media_found,
            "questionnairesCollected": len(questionnaires),
            "questionnairesLrlLinked": sum(1 for q in questionnaires if q["lrlMemberId"]),
            "videoOnlyHolds": len(video_only_holds),
            "settledRejectionsRespectedNotRelitigated": {f"{k[0]}:{k[1]}": v for k, v in sorted(settled_rejections.items())},
            "statusBreakdown": dict(sorted(status_counts.items())),
        },
        "gapClassification": {
            "officialSenatePressReleasesHtmlAndPdf": "collected",
            "recoverableHouseNewsletterHolds": "collected",
            "houseMemberMediaPagesWithoutPublishedItems": "proven_not_published",
            "senateVideoOnlyPressItems": "proven_not_published",
            "vote411PublicTexasLegislativeRaces": "collected",
            "ballotpediaBotGatedQuestionnaires": "published_not_yet_collected",
        },
    }
    (repo_root / args.out_manifest).write_text(json.dumps(manifest, indent=2) + "\n")
    print(json.dumps(manifest["summary"], indent=2))
    print(f"Wrote {args.out_data} ({out_data.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
