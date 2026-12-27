#!/usr/bin/env python3
"""
Texas Stage 1 Evidence Collector:
Official 87R (2021), 88R (2023), and 89R (2025) Texas House & Senate Floor Roll-Call Votes
from the official Texas Legislature Salsa Journal API and journals.{house,senate}.texas.gov.

Rules:
- Zero fabricated individual ballots: unanimous Senate votes without printed member lists
  keep namedVotesPrinted=False and empty name lists.
- Strict printed-tally verification on every named roll call.
- Full SHA-256 provenance for every official journal HTML file fetched.
- Compact deterministic .json.gz shards + plain-JSON manifest & gambling subset.
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import gzip
import hashlib
import html
import json
import re
import time
import urllib.request
from pathlib import Path
from typing import Any

USER_AGENT = "VotePredict-Texas-Stage1-Collector/1.0 (+https://github.com/killjoy00/votepredict)"
REPO_ROOT = Path(__file__).resolve().parent.parent
VOTES_DIR = REPO_ROOT / "data" / "texas" / "votes"

LEGISLATURES = [87, 88, 89]
CHAMBERS = [
    ("H", "house", "https://journals.house.texas.gov"),
    ("S", "senate", "https://journals.senate.texas.gov"),
]

# Caption-verified Texas gambling / sports wagering / casino / lottery / bingo / raffle / racing classifier
GAMBLING_MOTION_RE = re.compile(
    r"\b(?:gambl\w*|wager\w*|sports\s+bet\w*|casino\w*|destination\s+resort\w*|lottery|lotteries|bingo|raffle\w*|horse\s+rac\w*|greyhound|pari-?mutuel|eight-?liner\w*|gaming\s+commission|amusement\s+redemption\s+machine\w*|sweepstakes|slot\s+machine\w*)\b",
    re.I,
)


def _load_caption_verified_gambling_bills() -> set[tuple[str, str]]:
    """Derive verified gambling bills strictly from official TLO bill captions."""
    idx_path = REPO_ROOT / "data" / "texas" / "bill-histories-index-86r-89r-20261225.json.gz"
    if not idx_path.exists():
        return set()
    doc = json.loads(gzip.decompress(idx_path.read_bytes()))
    verified: set[tuple[str, str]] = set()
    for b in doc.get("bills", []):
        cap = b.get("caption") or ""
        if GAMBLING_MOTION_RE.search(cap):
            sess = (b.get("session") or "").strip().upper()
            bid = re.sub(r"[^A-Z0-9]", "", (b.get("billId") or "").upper())
            if sess and bid:
                verified.add((sess, bid))
    return verified


KNOWN_GAMBLING_BILLS: set[tuple[str, str]] = _load_caption_verified_gambling_bills()

BILL_TOKEN_RE = re.compile(
    r"\b(CS)?(HB|SB|HJR|SJR|HCR|SCR|HR|SR)\s*(?:No\.?\s*)?(\d+)\b",
    re.I,
)
LONG_BILL_HEADING_RE = re.compile(
    r"\b(?:COMMITTEE\s+SUBSTITUTE\s+)?(HOUSE|SENATE)\s+(BILL|JOINT\s+RESOLUTION|CONCURRENT\s+RESOLUTION|RESOLUTION)\s+(\d+)\b",
    re.I,
)

HOUSE_RECORD_RE = re.compile(
    r"\(Record\s+(\d+)\):\s*(\d+)\s+Yeas?,\s*(\d+)\s+Nays?(?:,\s*(\d+)\s+Present,\s+not\s+voting)?",
    re.I,
)
SENATE_VOTE_RE = re.compile(
    r"(?:by\s+the\s+following\s+vote:|vote\s+of|adopted\s+by\s+the\s+following\s+vote:)\s*Yeas\s+(\d+),\s*Nays\s+(\d+)(?:,\s*Present-?not\s+voting\s+(\d+))?",
    re.I,
)
SENATE_VOTE_FALLBACK_RE = re.compile(
    r"\bYeas\s+(\d+),\s*Nays\s+(\d+)(?:,\s*Present-?not\s+voting\s+(\d+))?\.",
    re.I,
)


def fetch_bytes(url: str, timeout: int = 30, retries: int = 3) -> tuple[bytes, str, str]:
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
                time.sleep(0.75 * (attempt + 1))
    raise RuntimeError(f"Failed to fetch {url}: {last_err}")


def html_to_lines(raw_html: str) -> list[str]:
    clean = re.sub(r"<(script|style)[^>]*>.*?</\1>", "", raw_html, flags=re.I | re.S)
    text = re.sub(r"</?(?:div|p|br|tr|li|h\d|blockquote)[^>]*>", "\n", clean, flags=re.I)
    text = html.unescape(re.sub(r"<[^>]+>", "", text))
    text = re.sub(r"[ \t\xa0]+", " ", text)
    return [line.strip() for line in text.splitlines() if line.strip()]


def extract_bill_id(text: str) -> str | None:
    m = BILL_TOKEN_RE.search(text)
    if m:
        return f"{m.group(2).upper()}{int(m.group(3))}"
    lm = LONG_BILL_HEADING_RE.search(text)
    if lm:
        ch = "H" if lm.group(1).upper() == "HOUSE" else "S"
        kind_raw = re.sub(r"\s+", " ", lm.group(2).upper())
        kind = {
            "BILL": "B",
            "JOINT RESOLUTION": "JR",
            "CONCURRENT RESOLUTION": "CR",
            "RESOLUTION": "R",
        }.get(kind_raw, "B")
        return f"{ch}{kind}{int(lm.group(3))}"
    return None


def classify_question(text: str) -> tuple[str, bool]:
    low = text.lower()
    if re.search(r"\b(?:amendment|substitute)\b", low) and not re.search(r"\bas amended\b.*\bwas passed\b", low):
        if re.search(r"\b(?:table|tabling)\b", low):
            return ("procedural", False)
        return ("amendment", False)
    if re.search(r"\bconference\s+committee\s+report\b", low):
        return ("conference", True)
    if re.search(r"\bconcur(?:red|rence)?\b", low):
        return ("concurrence", True)
    if re.search(r"\b(?:suspend|reconsider|table|postpone|previous\s+question|point\s+of\s+order|call\s+of\s+the)\b", low):
        return ("procedural", False)
    if re.search(r"\b(?:third\s+reading|finally\s+passed|was\s+passed\s+by|was\s+finally\s+passed)\b", low):
        return ("passage", True)
    if re.search(r"\b(?:second\s+reading|passed\s+to\s+(?:engrossment|third\s+reading))\b", low):
        return ("second_reading", False)
    if re.search(r"\b(?:adopted|resolution)\b", low):
        return ("resolution", False)
    return ("other", False)


def split_house_names(payload: str) -> list[str]:
    text = payload.strip().rstrip(".")
    if not text:
        return []
    out: list[str] = []
    for part in text.split(";"):
        name = re.sub(r"\s+", " ", part).strip().rstrip(".")
        if not name:
            continue
        # Remove trailing parenthetical annotations like "(C)" or "(Chair)"
        name = re.sub(r"\s*\([^)]*\)\s*$", "", name).strip()
        if name:
            out.append(name)
    return out


def split_senate_names(payload: str) -> list[str]:
    text = payload.strip().rstrip(".")
    if not text:
        return []
    # Senate journals separate names with commas; occasional "; " or trailing notes
    # Keep initials like "A. Hinojosa" intact
    out: list[str] = []
    for part in text.split(","):
        name = re.sub(r"\s+", " ", part).strip().rstrip(".")
        if not name:
            continue
        if re.match(r"^(?:and\s+)?\d+$", name, re.I):
            continue
        name = re.sub(r"^and\s+", "", name, flags=re.I).strip()
        name = re.sub(r"\s*\([^)]*\)\s*$", "", name).strip()
        if name:
            out.append(name)
    return out


def parse_house_journal(
    lines: list[str],
    session: str,
    date_str: str,
    source_url: str,
    source_sha256: str,
) -> list[dict[str, Any]]:
    votes: list[dict[str, Any]] = []
    current_bill: str | None = None

    i = 0
    n = len(lines)
    while i < n:
        line = lines[i]
        # Update running bill heading context when a clear bill header appears
        if len(line) < 120:
            hb = extract_bill_id(line)
            if hb and (
                re.search(r"\b(?:ON\s+(?:SECOND|THIRD)\s+READING|CONSIDERATION|CALENDAR|PASSED|ADOPTED|AMENDMENT)\b", line, re.I)
                or re.match(r"^(?:CS)?(?:HB|SB|HJR|SJR|HCR|SCR|HR|SR)\s*\d+\b", line, re.I)
            ):
                current_bill = hb

        rm = HOUSE_RECORD_RE.search(line)
        if not rm:
            i += 1
            continue

        record_num = int(rm.group(1))
        yea_count = int(rm.group(2))
        nay_count = int(rm.group(3))
        pnv_count = int(rm.group(4)) if rm.group(4) is not None else 0

        # Resolve bill from this line first, then look back up to 8 lines
        bill_id = extract_bill_id(line)
        context_lines = lines[max(0, i - 6) : i]
        if not bill_id:
            for prev in reversed(context_lines):
                bill_id = extract_bill_id(prev)
                if bill_id:
                    break
        if not bill_id:
            bill_id = current_bill

        yeas: list[str] = []
        nays: list[str] = []
        present_not_voting: list[str] = []
        absent_excused: list[str] = []
        absent: list[str] = []

        j = i + 1
        while j < min(n, i + 12):
            nxt = lines[j]
            if HOUSE_RECORD_RE.search(nxt):
                break
            m_yea = re.match(r"^Yeas\s*[—–-]+\s*(.+)$", nxt)
            m_nay = re.match(r"^Nays\s*[—–-]+\s*(.+)$", nxt)
            m_pnv = re.match(r"^Present,\s+not\s+voting\s*[—–-]+\s*(.+)$", nxt, re.I)
            m_abex = re.match(r"^Absent,\s+Excused\s*[—–-]+\s*(.+)$", nxt, re.I)
            m_abs = re.match(r"^Absent\s*[—–-]+\s*(.+)$", nxt, re.I)
            if m_yea:
                yeas.extend(split_house_names(m_yea.group(1)))
            elif m_nay:
                nays.extend(split_house_names(m_nay.group(1)))
            elif m_pnv:
                present_not_voting.extend(split_house_names(m_pnv.group(1)))
            elif m_abex:
                absent_excused.extend(split_house_names(m_abex.group(1)))
            elif m_abs:
                absent.extend(split_house_names(m_abs.group(1)))
            else:
                # Stop once we've read at least one ballot line and hit non-ballot prose
                if yeas or nays or present_not_voting or absent_excused or absent:
                    break
            j += 1

        q_kind, is_passage = classify_question(line)
        if q_kind == "other" and context_lines:
            q_kind, is_passage = classify_question(" ".join(context_lines[-2:]) + " " + line)

        named_printed = bool(yeas or nays or present_not_voting)
        tally_verified = (
            named_printed
            and len(yeas) == yea_count
            and len(nays) == nay_count
            and (pnv_count == 0 or len(present_not_voting) == pnv_count)
        )
        passed = None
        low_line = line.lower()
        if re.search(r"\b(?:was\s+passed|was\s+finally\s+passed|was\s+adopted|prevailed|concurred)\b", low_line):
            passed = True
        elif re.search(r"\b(?:failed|lost|was\s+not\s+adopted|was\s+tabled)\b", low_line):
            passed = False

        votes.append(
            {
                "eventKey": f"{session}:H:{date_str}:R{record_num}",
                "session": session,
                "chamber": "house",
                "occurredOn": date_str,
                "recordNumber": record_num,
                "billIdentifier": bill_id,
                "questionKind": q_kind,
                "isPassage": is_passage,
                "passed": passed,
                "motionText": line[:350],
                "printedYeas": yea_count,
                "printedNays": nay_count,
                "printedPresentNotVoting": pnv_count,
                "namedVotesPrinted": named_printed,
                "tallyVerified": tally_verified,
                "yeas": yeas,
                "nays": nays,
                "presentNotVoting": present_not_voting,
                "absentExcused": absent_excused,
                "absent": absent,
                "sourceUrl": source_url,
                "sourceSha256": source_sha256,
            }
        )
        i = j if j > i + 1 else i + 1

    return votes


def parse_senate_journal(
    lines: list[str],
    session: str,
    date_str: str,
    source_url: str,
    source_sha256: str,
) -> list[dict[str, Any]]:
    votes: list[dict[str, Any]] = []
    current_bill: str | None = None
    ordinal = 0

    i = 0
    n = len(lines)
    while i < n:
        line = lines[i]
        # Track Senate bill headings like "HOUSE BILL 45 ON SECOND READING" or "SENATE BILL 643 ON THIRD READING"
        if len(line) < 140:
            sb = extract_bill_id(line)
            if sb and (
                re.search(r"\b(?:ON\s+(?:SECOND|THIRD)\s+READING|CONFERENCE\s+COMMITTEE|WITH\s+HOUSE\s+AMENDMENT|CONSIDERATION|PASSED|ADOPTED)\b", line, re.I)
                or LONG_BILL_HEADING_RE.search(line)
            ):
                current_bill = sb

        vm = SENATE_VOTE_RE.search(line) or SENATE_VOTE_FALLBACK_RE.search(line)
        if not vm:
            i += 1
            continue

        # Skip false positives inside quoted bill text or committee report prose unless vote verb is present
        if not re.search(
            r"\b(?:vote|passed|prevailed|adopted|failed|lost|concurred|refused|confirmed|sustained|overruled|tabled|reconsidered)\b",
            line,
            re.I,
        ):
            i += 1
            continue

        ordinal += 1
        yea_count = int(vm.group(1))
        nay_count = int(vm.group(2))
        pnv_count = int(vm.group(3)) if vm.group(3) is not None else 0

        bill_id = extract_bill_id(line)
        context_lines = lines[max(0, i - 6) : i]
        if not bill_id:
            for prev in reversed(context_lines):
                bill_id = extract_bill_id(prev)
                if bill_id:
                    break
        if not bill_id:
            bill_id = current_bill

        yeas: list[str] = []
        nays: list[str] = []
        present_not_voting: list[str] = []
        absent_excused: list[str] = []
        absent: list[str] = []

        j = i + 1
        while j < min(n, i + 10):
            nxt = lines[j]
            if SENATE_VOTE_RE.search(nxt) or SENATE_VOTE_FALLBACK_RE.search(nxt):
                break
            m_yea = re.match(r"^Yeas:\s*(.+)$", nxt)
            m_nay = re.match(r"^Nays:\s*(.+)$", nxt)
            m_pnv = re.match(r"^Present-?not\s+voting:\s*(.+)$", nxt, re.I)
            m_abex = re.match(r"^Absent-?excused:\s*(.+)$", nxt, re.I)
            m_abs = re.match(r"^Absent:\s*(.+)$", nxt, re.I)
            if m_yea:
                yeas.extend(split_senate_names(m_yea.group(1)))
            elif m_nay:
                nays.extend(split_senate_names(m_nay.group(1)))
            elif m_pnv:
                present_not_voting.extend(split_senate_names(m_pnv.group(1)))
            elif m_abex:
                absent_excused.extend(split_senate_names(m_abex.group(1)))
            elif m_abs:
                absent.extend(split_senate_names(m_abs.group(1)))
            else:
                break
            j += 1

        context_motion = line
        if re.match(r"^The\s+(?:motion|bill|resolution|amendment)\b", line, re.I) and context_lines:
            context_motion = f"{context_lines[-1][:180]} | {line[:180]}"

        q_kind, is_passage = classify_question(context_motion)
        named_printed = bool(yeas or nays or present_not_voting)
        tally_verified = (
            named_printed
            and len(yeas) == yea_count
            and len(nays) == nay_count
            and (pnv_count == 0 or len(present_not_voting) == pnv_count)
        )
        passed = None
        low_line = line.lower()
        if re.search(r"\b(?:passed|prevailed|adopted|concurred|confirmed)\b", low_line):
            passed = True
        elif re.search(r"\b(?:failed|lost|not\s+adopted|refused)\b", low_line):
            passed = False

        journal_stem = re.sub(r"[^A-Za-z0-9]+", "", Path(source_url).stem).upper() or "DAY"
        votes.append(
            {
                "eventKey": f"{session}:S:{date_str}:{journal_stem}:V{ordinal}",
                "session": session,
                "chamber": "senate",
                "occurredOn": date_str,
                "recordNumber": ordinal,
                "billIdentifier": bill_id,
                "questionKind": q_kind,
                "isPassage": is_passage,
                "passed": passed,
                "motionText": context_motion[:350],
                "printedYeas": yea_count,
                "printedNays": nay_count,
                "printedPresentNotVoting": pnv_count,
                "namedVotesPrinted": named_printed,
                "tallyVerified": tally_verified,
                "yeas": yeas,
                "nays": nays,
                "presentNotVoting": present_not_voting,
                "absentExcused": absent_excused,
                "absent": absent,
                "sourceUrl": source_url,
                "sourceSha256": source_sha256,
            }
        )
        i = j if j > i + 1 else i + 1

    return resolve_senate_journal_references(votes)


SAME_AS_PREV_ROLL_RE = re.compile(r"\(Same as previous roll(?:\s+call)?\)", re.I)


def resolve_senate_journal_references(votes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """
    Recover Texas Senate contested abbreviated rolls ONLY when the official
    journal text explicitly prints `(Same as previous roll call)` (or
    `(Same as previous roll)`) AND the immediately preceding roll in the exact
    same journal file is a verified complete named roll for the identical bill
    with matching printed Yeas and Nays. Never fabricates affirmative names on
    unanimous or dissent-only shorthand rolls, and never skips intervening rolls.
    """
    by_url: dict[str, list[dict[str, Any]]] = {}
    for v in votes:
        if v.get("chamber") != "senate":
            continue
        by_url.setdefault(str(v.get("sourceUrl") or ""), []).append(v)

    for rolls in by_url.values():
        rolls.sort(
            key=lambda r: (
                int(m.group(1))
                if (m := re.search(r":V(\d+)$", str(r.get("eventKey") or "")))
                else int(r.get("recordNumber") or 0)
            )
        )
        resolved_prev: dict[str, Any] | None = None
        for v in rolls:
            named = bool(v.get("namedVotesPrinted"))
            dissent = bool(v.get("dissentOnlyPrinted"))
            yeas_n = int(v.get("printedYeas") or 0)
            nays_n = int(v.get("printedNays") or 0)
            pnv_n = int(v.get("printedPresentNotVoting") or 0)
            yeas_list = v.get("yeas") or []
            nays_list = v.get("nays") or []
            pnv_list = v.get("presentNotVoting") or []

            if (
                named
                and not dissent
                and len(yeas_list) == yeas_n
                and len(nays_list) == nays_n
                and (pnv_n == 0 or len(pnv_list) == pnv_n)
            ):
                resolved_prev = v
                continue

            mt = str(v.get("motionText") or "")
            if (
                not named
                and yeas_n > 0
                and nays_n > 0
                and SAME_AS_PREV_ROLL_RE.search(mt)
                and resolved_prev is not None
                and resolved_prev.get("billIdentifier") == v.get("billIdentifier")
                and int(resolved_prev.get("printedYeas") or 0) == yeas_n
                and int(resolved_prev.get("printedNays") or 0) == nays_n
                and (pnv_n == 0 or int(resolved_prev.get("printedPresentNotVoting") or 0) == pnv_n)
            ):
                v["yeas"] = list(resolved_prev.get("yeas") or [])
                v["nays"] = list(resolved_prev.get("nays") or [])
                v["presentNotVoting"] = list(resolved_prev.get("presentNotVoting") or [])
                v["absentExcused"] = list(resolved_prev.get("absentExcused") or [])
                v["absent"] = list(resolved_prev.get("absent") or [])
                v["namedVotesPrinted"] = True
                v["dissentOnlyPrinted"] = False
                v["tallyVerified"] = True
                v["resolvedViaJournalReference"] = "same_as_previous_roll_call"
                v["referencedRollEventKey"] = resolved_prev.get("eventKey")
                # Keep resolved_prev active for contiguous same-bill chains
                continue

            # Any other roll breaks the immediate-preceding chain
            resolved_prev = None

    return votes


def fetch_and_parse_journal(task: dict[str, str]) -> dict[str, Any]:
    raw_bytes, sha256, fetched_at = fetch_bytes(task["url"], timeout=35)
    text = raw_bytes.decode("utf-8", errors="replace")
    lines = html_to_lines(text)
    if task["chamber"] == "house":
        votes = parse_house_journal(lines, task["session"], task["date"], task["url"], sha256)
    else:
        votes = parse_senate_journal(lines, task["session"], task["date"], task["url"], sha256)
    return {
        "session": task["session"],
        "chamber": task["chamber"],
        "date": task["date"],
        "fileName": task["fileName"],
        "url": task["url"],
        "sha256": sha256,
        "bytes": len(raw_bytes),
        "fetchedAtUtc": fetched_at,
        "votes": votes,
    }


def collect_session_chamber(leg: int, ch_code: str, chamber: str, base_url: str) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    session = f"{leg}R"
    api_url = f"https://salsajournalwebservices.legis.texas.gov/api/v1/JournalWebSite/journals-for-legislature/{leg}/{ch_code}"
    raw_api, api_sha, api_fetched = fetch_bytes(api_url, timeout=25)
    sessions_data = json.loads(raw_api.decode("utf-8"))
    reg_entries = [s for s in sessions_data if s.get("session") == "R"]
    if not reg_entries:
        raise RuntimeError(f"No regular session found for {session} {chamber}")

    tasks: list[dict[str, str]] = []
    seen_paths: set[str] = set()
    for d in reg_entries[0].get("legislativeDates", []):
        date_str = d["legislativeDate"]
        for day in d.get("legislativeDays", []):
            html_path = day.get("htmlPath")
            if not html_path or html_path in seen_paths:
                continue
            seen_paths.add(html_path)
            tasks.append(
                {
                    "session": session,
                    "chamber": chamber,
                    "date": date_str,
                    "fileName": day.get("fileName", ""),
                    "url": base_url + html_path,
                }
            )

    journal_receipts: list[dict[str, Any]] = []
    all_votes: list[dict[str, Any]] = []
    errors: list[dict[str, str]] = []

    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
        futs = {pool.submit(fetch_and_parse_journal, t): t for t in tasks}
        for fut in concurrent.futures.as_completed(futs):
            t = futs[fut]
            try:
                res = fut.result()
                journal_receipts.append(
                    {
                        "date": res["date"],
                        "fileName": res["fileName"],
                        "url": res["url"],
                        "sha256": res["sha256"],
                        "bytes": res["bytes"],
                        "fetchedAtUtc": res["fetchedAtUtc"],
                        "rollCallCount": len(res["votes"]),
                    }
                )
                all_votes.extend(res["votes"])
            except Exception as exc:
                errors.append({"date": t["date"], "url": t["url"], "error": str(exc)})

    journal_receipts.sort(key=lambda r: (r["date"], r["fileName"]))
    all_votes.sort(key=lambda v: (v["occurredOn"], v["recordNumber"], v["eventKey"]))

    named_rolls = [v for v in all_votes if v["namedVotesPrinted"]]
    verified_rolls = [v for v in named_rolls if v["tallyVerified"]]
    individual_votes = sum(
        len(v["yeas"]) + len(v["nays"]) + len(v["presentNotVoting"]) for v in all_votes
    )
    unique_bills = sorted({v["billIdentifier"] for v in all_votes if v["billIdentifier"]})
    unique_names = sorted(
        {
            nm
            for v in all_votes
            for nm in (v["yeas"] + v["nays"] + v["presentNotVoting"])
        }
    )

    shard_name = f"{session.lower()}-{chamber}-votes.json.gz"
    shard_path = VOTES_DIR / shard_name
    shard_payload = {
        "schemaVersion": "texas-stage1-floor-votes-shard-v1",
        "jurisdiction": "us-tx",
        "session": session,
        "chamber": chamber,
        "apiSourceUrl": api_url,
        "apiSourceSha256": api_sha,
        "apiFetchedAtUtc": api_fetched,
        "journalFilesFetched": len(journal_receipts),
        "fetchErrors": errors,
        "votes": all_votes,
    }
    raw_json = (json.dumps(shard_payload, separators=(",", ":")) + "\n").encode("utf-8")
    with gzip.open(shard_path, "wb", compresslevel=9) as gz:
        gz.write(raw_json)
    shard_sha = hashlib.sha256(shard_path.read_bytes()).hexdigest()

    summary = {
        "session": session,
        "chamber": chamber,
        "shardFile": f"data/texas/votes/{shard_name}",
        "shardBytes": shard_path.stat().st_size,
        "shardSha256": shard_sha,
        "journalFilesListed": len(tasks),
        "journalFilesFetched": len(journal_receipts),
        "fetchErrors": len(errors),
        "totalRollCalls": len(all_votes),
        "namedRollCalls": len(named_rolls),
        "tallyVerifiedRollCalls": len(verified_rolls),
        "tallyVerificationRate": round(len(verified_rolls) / len(named_rolls), 4) if named_rolls else 1.0,
        "individualMemberChoices": individual_votes,
        "uniqueBillCount": len(unique_bills),
        "uniquePrintedMemberNames": len(unique_names),
        "journals": journal_receipts,
    }

    gambling_votes = [
        v
        for v in all_votes
        if (v["billIdentifier"] and (session, v["billIdentifier"]) in KNOWN_GAMBLING_BILLS)
        or GAMBLING_MOTION_RE.search(v["motionText"])
    ]

    print(
        f"  [{session} {chamber}] journals={len(journal_receipts)}/{len(tasks)} "
        f"rolls={len(all_votes)} named={len(named_rolls)} verified={len(verified_rolls)} "
        f"({summary['tallyVerificationRate']*100:.1f}%) choices={individual_votes:,} "
        f"gambling={len(gambling_votes)} shard={shard_path.stat().st_size/1024:.0f}KB",
        flush=True,
    )
    return summary, gambling_votes


def main() -> int:
    VOTES_DIR.mkdir(parents=True, exist_ok=True)
    date_tag = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d")

    summaries: list[dict[str, Any]] = []
    all_gambling_votes: list[dict[str, Any]] = []

    print("Collecting official 87R-89R Texas House & Senate floor roll-call votes...", flush=True)
    for leg in LEGISLATURES:
        for ch_code, chamber, base_url in CHAMBERS:
            s, g_votes = collect_session_chamber(leg, ch_code, chamber, base_url)
            summaries.append(s)
            all_gambling_votes.extend(g_votes)

    totals = {
        "journalFilesFetched": sum(s["journalFilesFetched"] for s in summaries),
        "fetchErrors": sum(s["fetchErrors"] for s in summaries),
        "totalRollCalls": sum(s["totalRollCalls"] for s in summaries),
        "namedRollCalls": sum(s["namedRollCalls"] for s in summaries),
        "tallyVerifiedRollCalls": sum(s["tallyVerifiedRollCalls"] for s in summaries),
        "individualMemberChoices": sum(s["individualMemberChoices"] for s in summaries),
        "gamblingRollCalls": len(all_gambling_votes),
    }
    totals["tallyVerificationRate"] = (
        round(totals["tallyVerifiedRollCalls"] / totals["namedRollCalls"], 4)
        if totals["namedRollCalls"]
        else 1.0
    )

    manifest = {
        "schemaVersion": "texas-stage1-floor-votes-manifest-v1",
        "jurisdiction": "us-tx",
        "sessions": ["87R", "88R", "89R"],
        "collectedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "stage": "stage_1_evidence_collection",
        "totals": totals,
        "shards": summaries,
    }
    manifest_path = VOTES_DIR / f"manifest-87r-89r-{date_tag}.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    all_gambling_votes.sort(key=lambda v: (v["occurredOn"], v["chamber"], v["recordNumber"]))
    gambling_bills = sorted({f"{v['session']}:{v['billIdentifier']}" for v in all_gambling_votes if v["billIdentifier"]})
    gambling_dataset = {
        "schemaVersion": "texas-stage1-gambling-votes-87r-89r-v1",
        "jurisdiction": "us-tx",
        "sessions": ["87R", "88R", "89R"],
        "collectedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "stage": "stage_1_evidence_collection",
        "summary": {
            "totalRollCalls": len(all_gambling_votes),
            "namedRollCalls": sum(1 for v in all_gambling_votes if v["namedVotesPrinted"]),
            "tallyVerifiedRollCalls": sum(1 for v in all_gambling_votes if v["tallyVerified"]),
            "individualMemberChoices": sum(
                len(v["yeas"]) + len(v["nays"]) + len(v["presentNotVoting"])
                for v in all_gambling_votes
            ),
            "distinctBills": gambling_bills,
        },
        "votes": all_gambling_votes,
    }
    gambling_path = REPO_ROOT / "data" / "texas" / f"gambling-87r-89r-votes-{date_tag}.json"
    gambling_path.write_text(json.dumps(gambling_dataset, indent=2) + "\n", encoding="utf-8")

    print("\n=== TEXAS STAGE 1 FLOOR VOTE TOTALS ===", flush=True)
    print(json.dumps(totals, indent=2), flush=True)
    print(f"Manifest: {manifest_path.relative_to(REPO_ROOT)}", flush=True)
    print(f"Gambling subset: {gambling_path.relative_to(REPO_ROOT)}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
