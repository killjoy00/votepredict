#!/usr/bin/env python3
"""
Enrich Texas Stage 1 identity crosswalk with exact day-level official LRL
service dates (`startsOn`, `endsOn`, `sworn`, `neverSworn`) and verified
per-session chamber/district assignments from official Texas Legislative
Reference Library member pages:
  https://lrl.texas.gov/legeLeaders/members/memberDisplay.cfm?memberID=<id>

Fixes:
- Exact day-level oath / resignation / special-election dates for every
  87R, 88R, and 89R legislator (replacing year-level Jan 1 / Dec 31 approximations).
- Resolves multi-chamber / elected-but-never-sworn collisions in the same
  legislature (e.g., Drew Springer 5723 served 87R in Senate District 30 from
  2021-01-06 to 2023-01-10 while listed as "Elected but never sworn" for 87R HD-68).
- Preserves exact per-page SHA-256 provenance for audit replay.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import hashlib
import html
import json
import re
import urllib.request
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
CROSSWALK_PATH = REPO_ROOT / "data" / "texas" / "identity-crosswalk-20261225.json"
UA = "Mozilla/5.0 (X11; Linux x86_64) VotePredict-Stage1-LRL/2.0"

LEG_NUM_TO_SESSION = {
    "87": "87R",
    "88": "88R",
    "89": "89R",
    "90": "90R",
}

MONTH_FORMATS = ("%b %d, %Y", "%B %d, %Y", "%m/%d/%Y", "%Y-%m-%d")


def parse_lrl_date(raw: str) -> str | None:
    s = re.sub(r"\s+", " ", (raw or "").strip().rstrip("."))
    if not s or s.lower() in {"present", "incumbent", "current", "tbd"}:
        return None
    # Normalize "Sept." / "Sept " -> "Sep "
    s = re.sub(r"\bSept\.?\b", "Sep", s, flags=re.I)
    s = re.sub(r"\b([A-Za-z]{3})\.\s", r"\1 ", s)
    for fmt in MONTH_FORMATS:
        try:
            return dt.datetime.strptime(s, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def clean_cell(raw_html: str) -> str:
    txt = re.sub(r"<br\s*/?>", " ", raw_html, flags=re.I)
    txt = re.sub(r"<[^>]+>", " ", txt)
    return re.sub(r"\s+", " ", html.unescape(txt)).strip()


import time
import urllib.error


def fetch_member_page(member_id: int, cache_dir: Path | None, delay_sec: float = 0.35) -> tuple[int, str, str]:
    url = f"https://lrl.texas.gov/legeLeaders/members/memberDisplay.cfm?memberID={member_id}"
    cache_file = (cache_dir / f"lrl_{member_id}.html") if cache_dir else None
    if cache_file and cache_file.exists():
        raw = cache_file.read_bytes()
    else:
        raw = b""
        for attempt in range(6):
            if delay_sec > 0:
                time.sleep(delay_sec)
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            try:
                raw = urllib.request.urlopen(req, timeout=25).read()
                break
            except urllib.error.HTTPError as e:
                if e.code in (429, 503, 502) and attempt < 5:
                    time.sleep(2.0 * (attempt + 1))
                    continue
                raise
        if cache_file:
            cache_file.parent.mkdir(parents=True, exist_ok=True)
            cache_file.write_bytes(raw)
    sha = hashlib.sha256(raw).hexdigest()
    return member_id, raw.decode("utf-8", errors="replace"), sha


def parse_service_rows(page_html: str) -> list[dict[str, Any]]:
    rows_out: list[dict[str, Any]] = []
    for tr_html in re.findall(r"<tr[^>]*>([\s\S]*?)</tr>", page_html, re.I):
        tds = re.findall(r"<td[^>]*>([\s\S]*?)</td>", tr_html, re.I)
        if len(tds) < 4:
            continue
        chamber_raw = clean_cell(tds[0]).upper()
        if chamber_raw not in {"H", "S", "HOUSE", "SENATE"}:
            continue
        chamber = "senate" if chamber_raw.startswith("S") else "house"
        dist_raw = clean_cell(tds[1])
        dm = re.search(r"\d+", dist_raw)
        district = int(dm.group(0)) if dm else None
        dates_raw = clean_cell(tds[2])
        leg_raw = clean_cell(tds[3])

        # Find all legislature numbers referenced in this row (87th, 88th, 89th, 90th)
        leg_nums = re.findall(r"\b(87|88|89|90)(?:th|st|nd|rd)\b", leg_raw)
        if not leg_nums:
            continue

        never_sworn = bool(re.search(r"never\s+sworn|did\s+not\s+serve|ineligible", dates_raw, re.I))
        starts_on: str | None = None
        ends_on: str | None = None
        if not never_sworn:
            parts = [p.strip() for p in re.split(r"\s*[-–]\s*", dates_raw, maxsplit=1)]
            if parts:
                starts_on = parse_lrl_date(parts[0])
            if len(parts) > 1:
                ends_on = parse_lrl_date(parts[1])

        for lnum in dict.fromkeys(leg_nums):
            sess = LEG_NUM_TO_SESSION[lnum]
            rows_out.append(
                {
                    "session": sess,
                    "chamber": chamber,
                    "district": district,
                    "datesRaw": dates_raw,
                    "startsOn": starts_on,
                    "endsOn": ends_on,
                    "sworn": not never_sworn,
                    "neverSworn": never_sworn,
                }
            )
    return rows_out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache-dir", default="/tmp/tx_lrl_member_pages", help="Cache dir for LRL HTML pages")
    ap.add_argument("--workers", type=int, default=2)
    ap.add_argument("--delay", type=float, default=0.35)
    ap.add_argument("--cached-only", action="store_true", help="Only process already-cached LRL HTML pages in cache-dir")
    args = ap.parse_args()

    cache_dir = Path(args.cache_dir)
    doc = json.loads(CROSSWALK_PATH.read_text(encoding="utf-8"))
    members: list[dict[str, Any]] = doc["members"]
    member_ids = [int(m["lrlMemberId"]) for m in members]
    if args.cached_only:
        member_ids = [mid for mid in member_ids if (cache_dir / f"lrl_{mid}.html").exists()]
    print(f"Processing official LRL memberDisplay.cfm pages for {len(member_ids)} members (cached_only={args.cached_only})...", flush=True)

    pages: dict[int, tuple[str, str]] = {}
    errors: list[tuple[int, str]] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as ex:
        futs = {ex.submit(fetch_member_page, mid, cache_dir, 0.0 if args.cached_only else args.delay): mid for mid in member_ids}
        for i, fut in enumerate(concurrent.futures.as_completed(futs), 1):
            mid = futs[fut]
            try:
                _, html_txt, sha = fut.result()
                pages[mid] = (html_txt, sha)
            except Exception as exc:
                errors.append((mid, str(exc)))
            if i % 50 == 0 or i == len(member_ids):
                print(f"  loaded {i}/{len(member_ids)} (errors={len(errors)})", flush=True)

    if errors:
        raise RuntimeError(f"Failed fetching {len(errors)} LRL pages: {errors[:5]}")

    fixed_session_seats = 0
    partial_terms_found: list[dict[str, Any]] = []
    never_sworn_entries: list[dict[str, Any]] = []
    total_sworn_windows = 0

    for m in members:
        mid = int(m["lrlMemberId"])
        if mid not in pages:
            continue
        html_txt, sha = pages[mid]
        rows = parse_service_rows(html_txt)
        m["lrlProfileSha256"] = sha

        # Group by session; sworn rows take strict precedence over elected-but-never-sworn rows
        by_sess: dict[str, list[dict[str, Any]]] = {}
        for r in rows:
            by_sess.setdefault(r["session"], []).append(r)

        session_windows: dict[str, dict[str, Any]] = {}
        new_session_seats = dict(m.get("sessionSeats") or {})
        for sess in ("87R", "88R", "89R"):
            s_rows = by_sess.get(sess) or []
            if not s_rows:
                continue
            sworn_rows = [r for r in s_rows if r["sworn"]]
            for r in s_rows:
                if r["neverSworn"]:
                    never_sworn_entries.append(
                        {"lrlMemberId": mid, "name": m["fullName"], "session": sess, "chamber": r["chamber"], "district": r["district"], "datesRaw": r["datesRaw"]}
                    )
            if sworn_rows:
                # Choose earliest start and latest end if multiple sworn segments in same legislature
                # Prefer matching chamber/district of primary sworn row
                primary = sworn_rows[0]
                starts = [r["startsOn"] for r in sworn_rows if r["startsOn"]]
                ends = [r["endsOn"] for r in sworn_rows if r["endsOn"]]
                any_open = any(r["endsOn"] is None for r in sworn_rows)
                win = {
                    "chamber": primary["chamber"],
                    "district": primary["district"],
                    "startsOn": min(starts) if starts else None,
                    "endsOn": None if any_open else (max(ends) if ends else None),
                    "datesRaw": " ; ".join(dict.fromkeys(r["datesRaw"] for r in sworn_rows)),
                    "sworn": True,
                    "neverSworn": False,
                    "segments": sworn_rows,
                }
                session_windows[sess] = win
                total_sworn_windows += 1

                # Fix sessionSeats if previously polluted by an elected-but-never-sworn or wrong-chamber row (e.g. Drew Springer 87R)
                prev_seat = new_session_seats.get(sess)
                if prev_seat is None or prev_seat.get("chamber") != primary["chamber"] or prev_seat.get("district") != primary["district"]:
                    if primary["district"] is not None:
                        print(
                            f"  FIX sessionSeat {m['fullName']} ({mid}) {sess}: {prev_seat} -> "
                            f"{{chamber: {primary['chamber']}, district: {primary['district']}}} ({win['startsOn']}..{win['endsOn']})",
                            flush=True,
                        )
                        new_session_seats[sess] = {"chamber": primary["chamber"], "district": primary["district"]}
                        fixed_session_seats += 1

                # Log non-standard / partial term dates
                if win["startsOn"] and win["startsOn"] not in {"2021-01-12", "2023-01-10", "2025-01-14"}:
                    partial_terms_found.append({"lrlMemberId": mid, "name": m["fullName"], "session": sess, "startsOn": win["startsOn"], "endsOn": win["endsOn"], "datesRaw": win["datesRaw"]})
                elif win["endsOn"] and win["endsOn"] not in {"2023-01-10", "2025-01-14", "2027-01-12"}:
                    partial_terms_found.append({"lrlMemberId": mid, "name": m["fullName"], "session": sess, "startsOn": win["startsOn"], "endsOn": win["endsOn"], "datesRaw": win["datesRaw"]})
            else:
                # Only elected-but-never-sworn row(s) for this session!
                ns = s_rows[0]
                session_windows[sess] = {
                    "chamber": ns["chamber"],
                    "district": ns["district"],
                    "startsOn": None,
                    "endsOn": None,
                    "datesRaw": ns["datesRaw"],
                    "sworn": False,
                    "neverSworn": True,
                    "segments": s_rows,
                }

        m["sessionSeats"] = new_session_seats
        m["sessionServiceWindows"] = session_windows
        # Ensure sessionsServed only lists sessions where sworn=True (if window is present)
        if session_windows:
            sworn_sessions = sorted(
                s for s in ("87R", "88R", "89R")
                if (s in session_windows and session_windows[s]["sworn"])
                or (s not in session_windows and s in (m.get("sessionsServed") or []))
            )
            m["sessionsServed"] = sworn_sessions

    doc["lrlServiceDatesEnrichedAtUtc"] = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    doc["summary"]["lrlMemberPagesFetched"] = len(pages)
    doc["summary"]["swornSessionServiceWindowsVerified"] = total_sworn_windows
    doc["summary"]["sessionSeatMismatchesFixed"] = fixed_session_seats
    doc["summary"]["partialTermWindowsDetected"] = len(partial_terms_found)
    doc["summary"]["neverSwornSessionRowsDetected"] = len(never_sworn_entries)

    CROSSWALK_PATH.write_text(json.dumps(doc, indent=2) + "\n", encoding="utf-8")
    print(f"\nDONE! Enriched {len(pages)} LRL member pages:")
    print(f"  swornSessionServiceWindowsVerified: {total_sworn_windows}")
    print(f"  sessionSeatMismatchesFixed: {fixed_session_seats}")
    print(f"  partialTermWindowsDetected: {len(partial_terms_found)}")
    print(f"  neverSwornSessionRowsDetected: {len(never_sworn_entries)}")
    for ns in never_sworn_entries:
        print("  NEVER SWORN:", ns)
    for pt in partial_terms_found[:20]:
        print("  PARTIAL TERM:", pt)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
