#!/usr/bin/env python3
"""
Texas Stage 1 Evidence Collector:
1. Official 90R (2027) prefiled bills & resolutions from ftp://ftp.legis.state.tx.us/bills/90R/reports/
2. Official 181 Texas Legislature member pages & websites from house.texas.gov and senate.texas.gov

Pure Stage 1 public evidence gathering with SHA-256 provenance, exact fetch timestamps,
and zero Stage 2/3 database mutations.
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import hashlib
import html
import json
import os
import re
import sys
import time
import urllib.request
from pathlib import Path
from typing import Any

USER_AGENT = "VotePredict-Texas-Stage1-Collector/1.0 (+https://github.com/killjoy00/votepredict)"
REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = REPO_ROOT / "data" / "texas"

GAMBLING_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("sports_betting", re.compile(r"\b(?:sports\s+(?:wager|betting)|mobile\s+sports\s+wager|sporting\s+event\s+wager)\b", re.I)),
    ("casino", re.compile(r"\b(?:casino|destination\s+resort|gaming\s+commission|table\s+games?|slot\s+machines?)\b", re.I)),
    ("lottery", re.compile(r"\b(?:state\s+lottery|texas\s+lottery|lottery\s+commission|lottery\s+ticket|lottery\s+courier)\b", re.I)),
    ("racing", re.compile(r"\b(?:horse\s+rac|greyhound\s+rac|pari-?mutuel|racing\s+commission|racetrack)\b", re.I)),
    ("charitable_bingo", re.compile(r"\b(?:bingo|charitable\s+raffle|raffles?|amusement\s+redemption|eight-?liner|8-?liner)\b", re.I)),
    ("gambling_general", re.compile(r"\b(?:gambl(?:ing|e)|wager(?:ing)?|sweepstakes|prediction\s+market|fantasy\s+sports?)\b", re.I)),
]


def fetch_bytes(url: str, timeout: int = 25, retries: int = 3) -> tuple[bytes, str, str]:
    last_err: Exception | None = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read()
            fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            digest = hashlib.sha256(raw).hexdigest()
            return raw, digest, fetched_at
        except Exception as exc:
            last_err = exc
            if attempt + 1 < retries:
                time.sleep(0.8 * (attempt + 1))
    raise RuntimeError(f"Failed to fetch {url}: {last_err}")


def strip_tags(raw_html: str) -> str:
    clean = re.sub(r"<(script|style)[^>]*>.*?</\1>", "", raw_html, flags=re.I | re.S)
    text = re.sub(r"</?(?:div|p|br|tr|li|h\d|td|th)[^>]*>", "\n", clean, flags=re.I)
    text = html.unescape(re.sub(r"<[^>]+>", "", text))
    text = re.sub(r"[ \t\xa0]+", " ", text)
    return text


def clean_inline(raw_html: str) -> str:
    text = html.unescape(re.sub(r"<[^>]+>", " ", raw_html))
    return re.sub(r"[\s\xa0]+", " ", text).strip()


def normalize_bill_id(raw: str) -> str:
    compact = re.sub(r"[^A-Za-z0-9]", "", raw).upper()
    return compact


def classify_gambling_topics(text: str) -> list[str]:
    topics = [name for name, pat in GAMBLING_PATTERNS if pat.search(text)]
    return topics


def parse_filed_date(last_action: str) -> str | None:
    m = re.match(r"^(\d{2})/(\d{2})/(\d{4})\b", last_action.strip())
    if not m:
        return None
    mm, dd, yyyy = m.groups()
    return f"{yyyy}-{mm}-{dd}"


def parse_tlo_filed_report(raw_html: str, default_chamber: str) -> list[dict[str, Any]]:
    bills: list[dict[str, Any]] = []
    # Each bill sits inside <div class="row">...</div>
    row_blocks = re.split(r'<div\s+class="row"\s*>', raw_html, flags=re.I)[1:]
    for block in row_blocks:
        link_m = re.search(
            r'<a\s+href="([^"]*BillLookup/History\.aspx\?[^"]+)"[^>]*>([^<]+)</a>',
            block,
            flags=re.I,
        )
        if not link_m:
            continue
        raw_url = html.unescape(link_m.group(1)).replace("http://", "https://")
        raw_bill = clean_inline(link_m.group(2))
        bill_id = normalize_bill_id(raw_bill)
        bill_type_m = re.match(r"^([A-Z]+)(\d+)$", bill_id)
        bill_type = bill_type_m.group(1) if bill_type_m else "UNKNOWN"
        chamber = "house" if bill_type.startswith("H") else "senate" if bill_type.startswith("S") else default_chamber

        author_m = re.search(
            r"<b>\s*Author\s*</b>\s*:?\s*</div>\s*<div[^>]*>(.*?)</div>",
            block,
            flags=re.I | re.S,
        )
        authors_raw = clean_inline(author_m.group(1)) if author_m else ""
        authors = [a.strip() for a in authors_raw.split("|") if a.strip()] if authors_raw else []

        action_m = re.search(
            r"<b>\s*Last\s+Action:?\s*</b>\s*</div>\s*<div[^>]*>(.*?)</div>",
            block,
            flags=re.I | re.S,
        )
        last_action = clean_inline(action_m.group(1)) if action_m else ""

        caption_m = re.search(
            r"<b>\s*Caption\s*</b>\s*:?\s*</div>\s*<div[^>]*>(.*?)</div>",
            block,
            flags=re.I | re.S,
        )
        caption = clean_inline(caption_m.group(1)) if caption_m else ""

        topics = classify_gambling_topics(caption)
        bills.append(
            {
                "billIdentifier": bill_id,
                "displayIdentifier": raw_bill,
                "billType": bill_type,
                "chamber": chamber,
                "authors": authors,
                "filedDate": parse_filed_date(last_action),
                "lastAction": last_action,
                "caption": caption,
                "sourceUrl": raw_url,
                "gamblingRelated": len(topics) > 0,
                "gamblingTopics": topics,
            }
        )
    return bills


def collect_90r_prefiles() -> dict[str, Any]:
    sources_spec = [
        ("house_filed", "ftp://ftp.legis.state.tx.us/bills/90R/reports/housefiled.htm", "house"),
        ("senate_filed", "ftp://ftp.legis.state.tx.us/bills/90R/reports/senatefiled.htm", "senate"),
        ("enabling_legislation", "ftp://ftp.legis.state.tx.us/bills/90R/reports/enablinglegislation.htm", "house"),
    ]
    source_receipts: list[dict[str, Any]] = []
    by_id: dict[str, dict[str, Any]] = {}

    for key, url, default_chamber in sources_spec:
        raw_bytes, sha256, fetched_at = fetch_bytes(url, timeout=30)
        text = raw_bytes.decode("utf-8", errors="replace")
        report_date_m = re.search(r"Report\s+Date:\s*([0-9/]+)", text, flags=re.I)
        parsed = parse_tlo_filed_report(text, default_chamber)
        source_receipts.append(
            {
                "key": key,
                "url": url,
                "sha256": sha256,
                "bytes": len(raw_bytes),
                "fetchedAtUtc": fetched_at,
                "reportDate": report_date_m.group(1) if report_date_m else None,
                "parsedBillCount": len(parsed),
            }
        )
        for bill in parsed:
            bid = bill["billIdentifier"]
            if bid not in by_id:
                by_id[bid] = bill
            else:
                # Merge any extra caption/author detail if enabling legislation repeated a bill
                if not by_id[bid]["caption"] and bill["caption"]:
                    by_id[bid]["caption"] = bill["caption"]
                if not by_id[bid]["authors"] and bill["authors"]:
                    by_id[bid]["authors"] = bill["authors"]

    bills = sorted(by_id.values(), key=lambda b: (b["billType"], int(re.sub(r"\D", "", b["billIdentifier"]) or "0")))
    by_chamber: dict[str, int] = {}
    by_type: dict[str, int] = {}
    unique_authors: set[str] = set()
    gambling_bills: list[dict[str, Any]] = []

    for b in bills:
        by_chamber[b["chamber"]] = by_chamber.get(b["chamber"], 0) + 1
        by_type[b["billType"]] = by_type.get(b["billType"], 0) + 1
        for a in b["authors"]:
            unique_authors.add(a)
        if b["gamblingRelated"]:
            gambling_bills.append(b)

    return {
        "schemaVersion": "texas-stage1-90r-prefiles-v1",
        "jurisdiction": "us-tx",
        "session": "90R",
        "collectedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "stage": "stage_1_evidence_collection",
        "sources": source_receipts,
        "summary": {
            "totalBills": len(bills),
            "byChamber": by_chamber,
            "byBillType": by_type,
            "uniqueAuthorCount": len(unique_authors),
            "gamblingPrefileCount": len(gambling_bills),
        },
        "gamblingBills": gambling_bills,
        "bills": bills,
    }


def parse_house_member_page(entry: dict[str, Any]) -> dict[str, Any]:
    url = entry["link"]
    raw_bytes, sha256, fetched_at = fetch_bytes(url, timeout=25)
    body = raw_bytes.decode("utf-8", errors="replace")
    lines = [l.strip() for l in strip_tags(body).splitlines() if l.strip()]

    counties: list[str] = []
    for i, line in enumerate(lines):
        if line.lower().startswith("counties represented"):
            for j in range(i + 1, min(len(lines), i + 6)):
                if lines[j].lower().startswith("return to top"):
                    break
                counties.append(lines[j])
            break

    capitol_links = sorted(
        set(
            html.unescape(u)
            for u in re.findall(r'https?://capitol\.texas\.gov/reports/report\.aspx\?[^"\'<> ]+', body, re.I)
        )
    )
    district_pdf_links = sorted(
        set(
            html.unescape(u)
            for u in re.findall(r'https?://fyi\.capitol\.texas\.gov/[^"\'<> ]+', body, re.I)
        )
    )

    # Check biography / committee subpage links if present
    subpages = sorted(
        set(
            html.unescape(u)
            for u in re.findall(
                rf'https?://house\.texas\.gov/members/{entry["member_bill_code"]}/[a-z0-9_-]+',
                body,
                re.I,
            )
        )
    )

    # Fetch official biography subpage for House member
    bio_url = f"https://house.texas.gov/members/{entry['member_bill_code']}/biography"
    bio_excerpt: str | None = None
    bio_sha: str | None = None
    try:
        bio_raw, bio_sha, _ = fetch_bytes(bio_url, timeout=20, retries=2)
        bio_lines = [l.strip() for l in strip_tags(bio_raw.decode("utf-8", errors="replace")).splitlines() if l.strip()]
        bio_paras: list[str] = []
        for idx, line in enumerate(bio_lines):
            if line == "Biography" and idx >= 50:
                for k in range(idx + 1, min(len(bio_lines), idx + 15)):
                    if bio_lines[k].lower().startswith("return to top"):
                        break
                    bio_paras.append(bio_lines[k])
                break
        if bio_paras:
            bio_excerpt = " ".join(bio_paras)[:1200]
    except Exception:
        bio_sha = None

    name_clean = html.unescape(entry["member_name"]).strip()
    return {
        "chamber": "house",
        "district": int(entry["id"]),
        "memberCode": str(entry["member_bill_code"]),
        "name": name_clean,
        "active": bool(entry.get("active", 1)),
        "party": None,
        "officialPageUrl": url,
        "officialPageSha256": sha256,
        "officialPageBytes": len(raw_bytes),
        "biographyUrl": bio_url,
        "biographySha256": bio_sha,
        "biographyExcerpt": bio_excerpt,
        "fetchedAtUtc": fetched_at,
        "countiesRepresented": counties,
        "capitolReportLinks": capitol_links,
        "districtAnalysisLinks": district_pdf_links[:4],
        "subpageLinks": subpages,
        "committees": [],
        "pressReleases": [],
    }


def parse_senate_member_page(district: int, name_hint: str) -> dict[str, Any]:
    url = f"https://senate.texas.gov/member.php?d={district}"
    raw_bytes, sha256, fetched_at = fetch_bytes(url, timeout=25)
    body = raw_bytes.decode("utf-8", errors="replace")
    lines = [l.strip() for l in strip_tags(body).splitlines() if l.strip()]

    party: str | None = None
    hometown: str | None = None
    experience: str | None = None
    committees: list[str] = []
    bio_paras: list[str] = []

    for i, line in enumerate(lines):
        low = line.lower()
        if low == "party:" and i + 1 < len(lines):
            party = lines[i + 1]
            # Capture biography lines right after Party until E-MAIL YOUR SENATOR / Press Room
            for k in range(i + 2, min(len(lines), i + 20)):
                lk = lines[k].lower()
                if "e-mail your senator" in lk or lk == "press room" or lk == "office information":
                    break
                if len(lines[k]) > 25:
                    bio_paras.append(lines[k])
        elif low == "hometown:" and i + 1 < len(lines):
            hometown = lines[i + 1]
        elif low == "legislative experience:" and i + 1 < len(lines):
            experience = lines[i + 1]
        elif low == "committee membership" and i > 60:
            cur: list[str] = []
            for j in range(i + 1, min(len(lines), i + 30)):
                lj = lines[j]
                if lj.lower().startswith("district analysis") or lj.startswith("**"):
                    break
                if lj.startswith("—") or lj.startswith("-"):
                    if cur:
                        cur[-1] = f"{cur[-1]} {lj}"
                else:
                    cur.append(lj)
            committees = cur

    # Extract Press Room releases (<p class="pr"><span class="sm">MM/DD/YYYY</span> ... <a ... href="...">Title</a>)
    press_releases: list[dict[str, str | None]] = []
    for m in re.finditer(
        r'<p\s+class="pr"[^>]*>.*?<span\s+class="sm"[^>]*>([^<]+)</span>.*?<a[^>]+href="([^"]+)"[^>]*>(.*?)</a>',
        body,
        flags=re.I | re.S,
    ):
        pr_date_raw = clean_inline(m.group(1))
        href_raw = html.unescape(m.group(2)).strip()
        href = href_raw if href_raw.startswith("http") else "https://senate.texas.gov/" + href_raw.lstrip("/")
        title = clean_inline(m.group(3))
        if title and len(title) > 4:
            press_releases.append({"date": parse_filed_date(pr_date_raw) or pr_date_raw, "title": title, "url": href})

    return {
        "chamber": "senate",
        "district": district,
        "memberCode": f"S{district:02d}",
        "name": name_hint.strip(),
        "active": True,
        "party": party,
        "hometown": hometown,
        "legislativeExperience": experience,
        "officialPageUrl": url,
        "officialPageSha256": sha256,
        "officialPageBytes": len(raw_bytes),
        "biographyUrl": url,
        "biographySha256": sha256,
        "biographyExcerpt": " ".join(bio_paras)[:1200] if bio_paras else None,
        "fetchedAtUtc": fetched_at,
        "countiesRepresented": [],
        "capitolReportLinks": [],
        "districtAnalysisLinks": [],
        "subpageLinks": [],
        "committees": committees,
        "pressReleases": press_releases[:12],
    }


def collect_official_member_websites() -> dict[str, Any]:
    house_index_url = "https://house.texas.gov/members"
    senate_index_url = "https://senate.texas.gov/members.php"

    house_raw, house_sha, house_fetched = fetch_bytes(house_index_url, timeout=25)
    senate_raw, senate_sha, senate_fetched = fetch_bytes(senate_index_url, timeout=25)

    house_html = house_raw.decode("utf-8", errors="replace")
    senate_html = senate_raw.decode("utf-8", errors="replace")

    m = re.search(r'<get-members\s+:members="([^"]+)"', house_html)
    if not m:
        raise RuntimeError("Could not locate <get-members :members=...> JSON on house.texas.gov/members")
    house_entries = json.loads(html.unescape(m.group(1)))

    senate_pairs_raw = re.findall(r'member\.php\?d=(\d+)[^>]*>([^<]+)', senate_html)
    senate_by_district: dict[int, str] = {}
    for d_str, nm in senate_pairs_raw:
        d = int(d_str)
        nm_clean = clean_inline(nm)
        if nm_clean and d not in senate_by_district:
            senate_by_district[d] = nm_clean

    members: list[dict[str, Any]] = []
    errors: list[dict[str, str]] = []

    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
        house_futs = {pool.submit(parse_house_member_page, e): e for e in house_entries}
        senate_futs = {
            pool.submit(parse_senate_member_page, d, nm): (d, nm)
            for d, nm in sorted(senate_by_district.items())
        }

        for fut in concurrent.futures.as_completed(house_futs):
            entry = house_futs[fut]
            try:
                members.append(fut.result())
            except Exception as exc:
                errors.append({"chamber": "house", "district": str(entry.get("id")), "error": str(exc)})

        for fut in concurrent.futures.as_completed(senate_futs):
            d, _ = senate_futs[fut]
            try:
                members.append(fut.result())
            except Exception as exc:
                errors.append({"chamber": "senate", "district": str(d), "error": str(exc)})

    members.sort(key=lambda x: (0 if x["chamber"] == "senate" else 1, x["district"]))
    house_count = sum(1 for x in members if x["chamber"] == "house")
    senate_count = sum(1 for x in members if x["chamber"] == "senate")
    press_count = sum(len(x["pressReleases"]) for x in members)
    committee_covered = sum(1 for x in members if len(x["committees"]) > 0)
    bio_covered = sum(1 for x in members if x.get("biographyExcerpt"))

    return {
        "schemaVersion": "texas-stage1-official-member-websites-v1",
        "jurisdiction": "us-tx",
        "collectedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "stage": "stage_1_evidence_collection",
        "indexSources": [
            {
                "chamber": "house",
                "url": house_index_url,
                "sha256": house_sha,
                "bytes": len(house_raw),
                "fetchedAtUtc": house_fetched,
                "listedMembers": len(house_entries),
            },
            {
                "chamber": "senate",
                "url": senate_index_url,
                "sha256": senate_sha,
                "bytes": len(senate_raw),
                "fetchedAtUtc": senate_fetched,
                "listedMembers": len(senate_by_district),
            },
        ],
        "summary": {
            "totalMembers": len(members),
            "houseMembers": house_count,
            "senateMembers": senate_count,
            "fetchErrors": len(errors),
            "senatePressReleaseLinks": press_count,
            "membersWithCommitteeLists": committee_covered,
            "membersWithBiographies": bio_covered,
        },
        "errors": errors,
        "members": members,
    }


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    date_tag = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d")

    print("1) Collecting official 90R Texas prefiled bills & resolutions...", flush=True)
    prefiles = collect_90r_prefiles()
    prefiles_path = OUT_DIR / f"90r-prefiles-{date_tag}.json"
    prefiles_path.write_text(json.dumps(prefiles, indent=2) + "\n", encoding="utf-8")
    print(f"   Saved {prefiles_path.relative_to(REPO_ROOT)}: {prefiles['summary']}", flush=True)

    print("2) Collecting official 181 Texas legislator pages & websites...", flush=True)
    members = collect_official_member_websites()
    members_path = OUT_DIR / f"official-member-websites-{date_tag}.json"
    members_path.write_text(json.dumps(members, indent=2) + "\n", encoding="utf-8")
    print(f"   Saved {members_path.relative_to(REPO_ROOT)}: {members['summary']}", flush=True)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
