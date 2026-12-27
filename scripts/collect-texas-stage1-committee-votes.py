#!/usr/bin/env python3
"""
Collect Texas Stage 1 Gap 3: Official 87R-89R Committee-Level Recorded Roll-Call Votes
from Texas Legislature Online (TLO) official committee minutes HTML files:
  https://capitol.texas.gov/tlodocs/{87R,88R,89R}/minutes/html/*.HTM

Zero fabrication policy:
  - House committee minutes print individual named ballots (Ayes / Nays / Present, Not Voting / Absent)
    plus printed integer tallies; every ballot is verified against printed tallies and resolved to
    verified Texas LRL `lrlMemberId` via data/texas/identity-crosswalk-20261225.json.
  - Senate committee minutes print official record-vote tallies, bill ID, motion, and mover
    (individual ballots are not printed in Senate minutes HTML, so individual Senate ballots are
    NOT fabricated).

Outputs:
  - data/texas/committee-votes-87r-89r-20261225.json.gz
  - data/texas/committee-votes-manifest-87r-89r-20261225.json
"""

from __future__ import annotations

import datetime as dt
import gzip
import hashlib
import html as html_mod
import json
import re
import time
import unicodedata
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

USER_AGENT = "VotePredict-Texas-Stage1-Collector/1.0 (https://github.com/killjoy00/votepredict)"
REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_TX = REPO_ROOT / "data" / "texas"
SESSIONS = [(87, "87R"), (88, "88R"), (89, "89R")]


def fetch_bytes(url: str, data: bytes | None = None, timeout: int = 25, retries: int = 3) -> bytes:
    last_err: Exception | None = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, data=data, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except Exception as exc:
            last_err = exc
            if attempt + 1 < retries:
                time.sleep(0.5 * (attempt + 1))
    raise RuntimeError(f"Failed {url}: {last_err}")


def strip_accents(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c))


def norm_key(s: str) -> str:
    s = strip_accents(s or "").lower()
    s = re.sub(r",?\s*\b(jr|sr|ii|iii|iv)\b\.?", "", s)
    s = re.sub(r"[^a-z0-9, ]", " ", s)
    s = re.sub(r"\s*,\s*", ", ", s)
    return re.sub(r"\s+", " ", s).strip(" ,.")


EXPLICIT_HOUSE_ALIASES: dict[tuple[str, str], int] = {
    ("87R", "neave"): 5803,       # Victoria Neave -> Victoria Neave Criado
    ("87R", "ordaz perez"): 5861, # Claudia Ordaz Perez -> Claudia Ordaz
    ("88R", "wilson"): 5811,      # Terry M. Wilson (Terri Leo Wilson printed Leo-Wilson)
    ("89R", "wilson"): 5811,      # Terry M. Wilson (Terri Leo Wilson printed Leo Wilson)
    ("88R", "jetton"): 5873,      # Jacey Jetton (served full 88R regular session)
}


REGULAR_SESSION_ENDS: dict[str, str] = {
    "87R": "2021-05-31",
    "88R": "2023-05-29",
    "89R": "2025-06-02",
}

BIENNIUM_BOUNDS: dict[str, tuple[str, str]] = {
    "87R": ("2021-01-12", "2023-01-09"),
    "88R": ("2023-01-10", "2025-01-13"),
    "89R": ("2025-01-14", "2027-01-11"),
}

# Exact Texas Legislature called special session windows.
# Boundary day 2025-08-15 (891 Sine Die / 892 Day 1): official Senate Finance & State Affairs
# minutes on 2025-08-15 heard 892 bills (e.g. SB 17, which only exists in 892), so 892 takes
# precedence on 2025-08-15; similarly 884 takes precedence on 2023-11-07 if bills belong to 884.
SPECIAL_SESSION_WINDOWS: list[tuple[str, str, str, str]] = [
    ("871", "87R", "2021-07-08", "2021-08-06"),
    ("872", "87R", "2021-08-07", "2021-09-02"),
    ("873", "87R", "2021-09-20", "2021-10-18"),
    ("881", "88R", "2023-05-30", "2023-06-27"),
    ("882", "88R", "2023-06-28", "2023-07-13"),
    ("884", "88R", "2023-11-07", "2023-12-05"),
    ("883", "88R", "2023-10-09", "2023-11-07"),
    ("892", "89R", "2025-08-15", "2025-09-04"),
    ("891", "89R", "2025-07-21", "2025-08-15"),
]


def resolve_committee_session_and_bill(
    parent_reg_session: str,
    meeting_date: str | None,
    bill_id: str | None,
) -> tuple[str, str | None, bool, str | None]:
    """
    Resolve actual legislative session from official meeting date.
    Returns (resolved_session, resolved_bill_id, is_interim_hearing, interim_bill_mention).
    Post-Sine-Die hearings during called special sessions resolve to that special session (871..892);
    interim hearings outside all session windows clear billId so they never attach to ended regular-session bills.
    """
    reg = parent_reg_session.strip().upper()
    if not meeting_date or reg not in REGULAR_SESSION_ENDS:
        return reg, bill_id, False, None
    if meeting_date <= REGULAR_SESSION_ENDS[reg]:
        return reg, bill_id, False, None
    for sp_code, sp_parent, s_start, s_end in SPECIAL_SESSION_WINDOWS:
        if sp_parent == reg and s_start <= meeting_date <= s_end:
            return sp_code, bill_id, False, None
    return reg, None, True, bill_id


def load_crosswalk():
    cw = json.loads((DATA_TX / "identity-crosswalk-20261225.json").read_text(encoding="utf-8"))
    # Build lookup keyed by (session, chamber, normalized_label) -> set of lrlMemberId
    idx: dict[tuple[str, str, str], set[int]] = {}
    idx_any_sess: dict[tuple[str, str], set[int]] = {}
    by_full: dict[str, int] = {}
    member_windows: dict[tuple[int, str], tuple[str, str]] = {}

    def add(sess: str, ch: str, key: str, lid: int):
        if not key:
            return
        idx.setdefault((sess, ch, key), set()).add(lid)
        idx_any_sess.setdefault((ch, key), set()).add(lid)

    for m in cw["members"]:
        lid = m["lrlMemberId"]
        fn_all = norm_key(m["fullName"])
        by_full[fn_all] = lid
        p_all = fn_all.split()
        if len(p_all) >= 2:
            by_full.setdefault(f"{p_all[0]} {p_all[-1]}", lid)
        sessions = list((m.get("sessionSeats") or {}).keys()) or m.get("sessionsServed") or []
        svc_windows = m.get("sessionServiceWindows") or {}
        jp_raw = m.get("journalPrintedNames")
        for sess in sessions:
            seat = (m.get("sessionSeats") or {}).get(sess) or {}
            ch = seat.get("chamber") or m.get("latestChamber")
            if not ch:
                continue
            default_start, default_end = BIENNIUM_BOUNDS.get(sess, ("2021-01-01", "2027-12-31"))
            sw = svc_windows.get(sess) or {}
            member_windows[(lid, sess)] = (
                sw.get("startsOn") or default_start,
                sw.get("endsOn") or default_end,
            )
            if isinstance(jp_raw, dict):
                shard_names = jp_raw.get(f"{sess}:{ch}") or jp_raw.get(f"{sess}:{ch.lower()}") or []
            elif isinstance(jp_raw, list):
                shard_names = jp_raw
            else:
                shard_names = []
            for jp in shard_names:
                add(sess, ch, norm_key(jp), lid)
                add(sess, ch, norm_key(jp.replace(",", "")), lid)
            fn = norm_key(m["fullName"])
            add(sess, ch, fn, lid)
            parts = fn.split()
            if len(parts) >= 2:
                last = parts[-1]
                first = parts[0]
                add(sess, ch, last, lid)
                add(sess, ch, f"{last}, {first}", lid)
                add(sess, ch, f"{last} {first}", lid)
                if len(parts) >= 3:
                    two_last = f"{parts[-2]} {parts[-1]}"
                    add(sess, ch, two_last, lid)
                    add(sess, ch, f"{two_last}, {first}", lid)
                    add(sess, ch, f"{two_last} {first}", lid)
                    add(sess, ch, f"{parts[-2]}, {first}", lid)
            sn = norm_key(m.get("sortName") or "")
            if sn:
                add(sess, ch, sn, lid)
            # Also index surname after stripping generational suffixes (Jr., Sr., II, III, IV)
            # so "Harold V. Dutton, Jr." indexes under "dutton" instead of "jr".
            base_full = re.sub(r"\b(?:jr|sr|ii|iii|iv)\.?(?=$|,)", "", (m.get("fullName") or "").strip(), flags=re.I).strip(" ,")
            base_parts = norm_key(base_full).split()
            if len(base_parts) >= 2:
                add(sess, ch, base_parts[-1], lid)
                add(sess, ch, f"{base_parts[-1]}, {base_parts[0]}", lid)
                add(sess, ch, f"{base_parts[-1]} {base_parts[0]}", lid)

    # Load 89R committee rosters for deterministic same-surname disambiguation
    cmte89_members: dict[str, list[tuple[int, str]]] = {}
    roster_path = DATA_TX / "89r-committee-rosters-20261225.json"
    if roster_path.exists():
        rosters = json.loads(roster_path.read_text(encoding="utf-8"))
        for c in rosters.get("committees") or []:
            if c.get("chamber") != "house":
                continue
            mlist = []
            for mem in c.get("members") or []:
                clean = re.sub(r"^(?:Rep\.?|Sen\.?)\s+", "", mem["name"], flags=re.I).strip()
                nk = norm_key(clean)
                lid = by_full.get(nk)
                if not lid:
                    p = nk.split()
                    if len(p) >= 2:
                        lid = by_full.get(f"{p[0]} {p[-1]}")
                if lid:
                    mlist.append((lid, nk))
            cmte89_members[c["committeeCode"]] = mlist

    return idx, idx_any_sess, cmte89_members, member_windows


def _member_served_on(member_windows: dict[tuple[int, str], tuple[str, str]], lid: int, session: str, roll_date: str | None) -> bool:
    reg = f"{session[:2]}R" if len(session) == 3 and session[2].isdigit() else session
    if not roll_date:
        return (lid, reg) in member_windows
    win = member_windows.get((lid, reg))
    if not win:
        return False
    return win[0] <= roll_date <= win[1]


def resolve_member(
    idx,
    idx_any,
    cmte89_members,
    session: str,
    chamber: str,
    raw_name: str,
    cmte_code: str | None = None,
    roll_date: str | None = None,
    member_windows: dict[tuple[int, str], tuple[str, str]] | None = None,
) -> int | None:
    cleaned_raw = re.sub(r"^(?:representative|rep\.?|senator|sen\.?)\s+", "", (raw_name or "").strip(), flags=re.I)
    k = norm_key(cleaned_raw)
    if not k:
        return None

    def filter_by_service(cands: set[int]) -> set[int]:
        if not member_windows:
            return cands
        return {lid for lid in cands if _member_served_on(member_windows, lid, session, roll_date)}

    if chamber == "house" and (session, k) in EXPLICIT_HOUSE_ALIASES:
        cand = EXPLICIT_HOUSE_ALIASES[(session, k)]
        if not member_windows or _member_served_on(member_windows, cand, session, roll_date):
            return cand
    for candidate_key in [k, k.replace(",", "").strip()]:
        hits = filter_by_service(set(idx.get((session, chamber, candidate_key)) or ()))
        if len(hits) == 1:
            return next(iter(hits))
    if "," in k:
        last_part, first_part = [p.strip() for p in k.split(",", 1)]
        first_tok = first_part.split()[0] if first_part else ""
        if last_part and first_tok:
            hits2 = filter_by_service(set(idx.get((session, chamber, f"{last_part}, {first_tok}")) or ()))
            if len(hits2) == 1:
                return next(iter(hits2))
            if len(first_tok) == 1:
                cands = set()
                for (s, ch, kk), lids in idx.items():
                    if s == session and ch == chamber and kk.startswith(f"{last_part}, {first_tok}"):
                        cands.update(lids)
                cands = filter_by_service(cands)
                if len(cands) == 1:
                    return next(iter(cands))
    if session == "89R" and chamber == "house" and cmte_code and cmte_code in cmte89_members:
        cands_c = filter_by_service({lid for lid, full_n in cmte89_members[cmte_code] if full_n.split()[-1] == k or k in full_n.split()})
        if len(cands_c) == 1:
            return next(iter(cands_c))
    # Never assign cross-session candidates outside the roll's verified service window.
    if not member_windows:
        for candidate_key in [k, k.replace(",", "").strip()]:
            hits = idx_any.get((chamber, candidate_key))
            if hits and len(hits) == 1:
                return next(iter(hits))
    return None


def get_committees(leg_sess: str, chamber: str) -> list[tuple[str, str]]:
    url = f"https://capitol.texas.gov/Committees/ByCommittee.aspx?chamber={chamber}"
    h = fetch_bytes(url).decode("utf-8", errors="replace")
    fields = {
        k: m.group(1)
        for k in ["__VIEWSTATE", "__VIEWSTATEGENERATOR", "__EVENTVALIDATION"]
        if (m := re.search(rf'id="{k}"\s+value="([^"]*)"', h))
    }
    fields.update({"ddlLegislature": leg_sess, "btnLegislature": "Go"})
    h2 = fetch_bytes(url, data=urllib.parse.urlencode(fields).encode()).decode("utf-8", errors="replace")
    raw_pairs = re.findall(r'<option[^>]*value="(C\d+)"[^>]*>([^<]+)</option>', h2)
    seen = set()
    out = []
    for code, raw_name in raw_pairs:
        if code in seen:
            continue
        seen.add(code)
        name = html_mod.unescape(raw_name).strip()
        name = re.sub(r"\s*\([HSJ]-C\d+\)\s*$", "", name).strip()
        out.append((code, name))
    return out


def list_committee_minutes(leg_num: int, leg_sess: str, chamber: str, code: str, name: str):
    url = f"https://capitol.texas.gov/Committees/MeetingsByCmte.aspx?Leg={leg_num}&Chamber={chamber}&CmteCode={code}"
    h = fetch_bytes(url).decode("utf-8", errors="replace")
    paths = sorted(set(re.findall(rf"tlodocs/{leg_sess}/minutes/html/[^\"'<>\s]+", h, re.I)))
    return (leg_sess, "house" if chamber == "H" else "senate", code, name, paths)


def html_to_clean_text(raw: bytes) -> str:
    # TLO minutes HTML files are windows-1252 encoded (or utf-8 if declared)
    if b"charset=utf-8" in raw[:1024].lower():
        s = raw.decode("utf-8", errors="replace")
    else:
        s = raw.decode("cp1252", errors="replace")
    s = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", s, flags=re.I | re.S)
    s = re.sub(r"</?(?:p|div|tr|br|li|h[1-6])[^>]*>", "\n", s, flags=re.I)
    s = re.sub(r"<[^>]+>", " ", s)
    s = html_mod.unescape(s).replace("\xa0", " ")
    s = re.sub(r"[ \t\r]+", " ", s)
    s = re.sub(r"\n+", "\n", s)
    return s.strip()


BILL_RE = re.compile(r"\b(CS)?(HB|SB|HJR|SJR|HCR|SCR|HR|SR)\s*(\d{1,5})\b")

HOUSE_VOTE_RE = re.compile(
    r"Ayes:\s*(.*?)\s*\((\d+)\)\.\s*"
    r"Nays:\s*(.*?)\s*\((\d+)\)\.\s*"
    r"Present,\s*Not\s*Voting:\s*(.*?)\s*\((\d+)\)\.\s*"
    r"Absent:\s*(.*?)\s*\((\d+)\)\.",
    re.S | re.I,
)

SENATE_VOTE_RE = re.compile(
    r"record\s+vote\s+of\s+(\d+)\s+ayes?,\s*(\d+)\s+nays?,\s*(\d+)\s+present\s+not\s+voting,\s*and\s*(\d+)\s+absent",
    re.I,
)


def parse_name_list(raw_segment: str) -> list[str]:
    s = re.sub(r"\s+", " ", raw_segment).strip(" .;")
    if not s or s.lower() == "none":
        return []
    s = re.sub(r"^Representatives?\s+", "", s, flags=re.I).strip()
    if not s or s.lower() == "none":
        return []
    parts = [p.strip(" .") for p in s.split(";")]
    return [p for p in parts if p and p.lower() != "none"]


def extract_context_bill(text: str, pos: int) -> tuple[str | None, bool, str | None, str]:
    """Scan backward from vote position to identify the bill, substitute status, mover, and motion."""
    window = text[max(0, pos - 900) : pos]
    # Find the last bill mention before the vote
    bills = list(BILL_RE.finditer(window))
    bill_id = None
    is_sub = False
    if bills:
        last_b = bills[-1]
        is_sub = bool(last_b.group(1))
        bill_id = f"{last_b.group(2)} {int(last_b.group(3))}"

    # Extract mover (Representative X moved / Senator X moved)
    movers = list(re.finditer(r"(?:Representative|Senator)\s+([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ'.,\- ]{1,40}?)\s+moved\b", window))
    mover = movers[-1].group(1).strip(" ,.") if movers else None

    # Compact motion sentence (last 220 chars normalized)
    motion_tail = re.sub(r"\s+", " ", window[-240:]).strip()
    # Start from the last sentence boundary before 'moved' if present
    m_mov = re.search(r"((?:Representative|Senator)\s+[A-Z][^.\n]{0,260}moved[^.\n]{0,260}\.?)", motion_tail)
    motion = m_mov.group(1).strip() if m_mov else motion_tail[-180:]
    return bill_id, is_sub, mover, motion


def parse_meeting_date(path: str) -> str | None:
    m = re.search(r"C\d{3}(\d{4})(\d{2})(\d{2})", path)
    if m:
        return f"{m.group(1)}-{m.group(2)}-{m.group(3)}"
    return None


def process_minutes_file(job, idx, idx_any, cmte89_members, member_windows=None):
    parent_session, chamber, cmte_code, cmte_name, rel_path = job
    url = f"https://capitol.texas.gov/{rel_path}"
    try:
        raw = fetch_bytes(url)
    except Exception as exc:
        return {"error": str(exc), "url": url, "session": parent_session, "chamber": chamber}

    sha = hashlib.sha256(raw).hexdigest()
    text = html_to_clean_text(raw)
    meeting_date = parse_meeting_date(rel_path)
    resolved_file_session, _, file_is_interim, _ = resolve_committee_session_and_bill(parent_session, meeting_date, None)
    votes: list[dict[str, Any]] = []

    if chamber == "house":
        for seq, m in enumerate(HOUSE_VOTE_RE.finditer(text), 1):
            ayes_names = parse_name_list(m.group(1))
            ayes_cnt = int(m.group(2))
            nays_names = parse_name_list(m.group(3))
            nays_cnt = int(m.group(4))
            pnv_names = parse_name_list(m.group(5))
            pnv_cnt = int(m.group(6))
            abs_names = parse_name_list(m.group(7))
            abs_cnt = int(m.group(8))

            tally_ok = (
                len(ayes_names) == ayes_cnt
                and len(nays_names) == nays_cnt
                and len(pnv_names) == pnv_cnt
                and len(abs_names) == abs_cnt
            )

            raw_bill_id, is_sub, mover, motion = extract_context_bill(text, m.start())
            resolved_session, resolved_bill_id, is_interim, interim_mention = resolve_committee_session_and_bill(
                parent_session, meeting_date, raw_bill_id
            )
            pre_ctx = text[max(0, m.start() - 120) : m.start()].lower()
            outcome = "failed" if ("failed" in pre_ctx or "lost" in pre_ctx) else ("prevailed" if ("prevailed" in pre_ctx or "carried" in pre_ctx or "adopted" in pre_ctx) else None)

            ballots = []
            for choice, nlist in (("aye", ayes_names), ("nay", nays_names), ("pnv", pnv_names), ("absent", abs_names)):
                for nm in nlist:
                    lid = resolve_member(
                        idx,
                        idx_any,
                        cmte89_members,
                        parent_session,
                        "house",
                        nm,
                        cmte_code,
                        roll_date=meeting_date,
                        member_windows=member_windows,
                    )
                    ballots.append({"n": nm, "v": choice, "id": lid})

            resolved_ids = [b["id"] for b in ballots if b["id"] is not None]
            unique_member_choices = len(resolved_ids) == len(set(resolved_ids))
            quarantine_reasons = []
            if not tally_ok:
                quarantine_reasons.append("printed_tally_mismatch")
            if not unique_member_choices:
                quarantine_reasons.append("duplicate_member_choice")

            row_obj: dict[str, Any] = {
                "session": resolved_session,
                "chamber": "house",
                "committeeCode": cmte_code,
                "committeeName": cmte_name,
                "date": meeting_date,
                "seq": seq,
                "billId": resolved_bill_id,
                "isSubstitute": is_sub,
                "mover": mover,
                "outcome": outcome,
                "motion": motion[:240],
                "printedTally": {"ayes": ayes_cnt, "nays": nays_cnt, "pnv": pnv_cnt, "absent": abs_cnt},
                "tallyVerified": tally_ok,
                "uniqueMemberChoices": unique_member_choices,
                "quarantined": bool(quarantine_reasons),
                "quarantineReason": ",".join(quarantine_reasons) if quarantine_reasons else None,
                "hasNamedBallots": True,
                "ballots": ballots,
                "sourcePath": rel_path,
            }
            if is_interim:
                row_obj["interimHearing"] = True
                if interim_mention:
                    row_obj["interimBillMention"] = interim_mention
            votes.append(row_obj)
    else:
        for seq, m in enumerate(SENATE_VOTE_RE.finditer(text), 1):
            ayes_cnt = int(m.group(1))
            nays_cnt = int(m.group(2))
            pnv_cnt = int(m.group(3))
            abs_cnt = int(m.group(4))
            raw_bill_id, is_sub, mover, motion = extract_context_bill(text, m.start())
            resolved_session, resolved_bill_id, is_interim, interim_mention = resolve_committee_session_and_bill(
                parent_session, meeting_date, raw_bill_id
            )
            pre_ctx = text[max(0, m.start() - 100) : m.start()].lower()
            outcome = "failed" if ("failed" in pre_ctx or "lost" in pre_ctx) else ("carried" if ("carried" in pre_ctx or "prevailed" in pre_ctx) else None)

            row_obj = {
                "session": resolved_session,
                "chamber": "senate",
                "committeeCode": cmte_code,
                "committeeName": cmte_name,
                "date": meeting_date,
                "seq": seq,
                "billId": resolved_bill_id,
                "isSubstitute": is_sub,
                "mover": mover,
                "outcome": outcome,
                "motion": motion[:240],
                "printedTally": {"ayes": ayes_cnt, "nays": nays_cnt, "pnv": pnv_cnt, "absent": abs_cnt},
                "tallyVerified": True,
                "hasNamedBallots": False,
                "ballots": [],
                "sourcePath": rel_path,
            }
            if is_interim:
                row_obj["interimHearing"] = True
                if interim_mention:
                    row_obj["interimBillMention"] = interim_mention
            votes.append(row_obj)

    return {
        "file": {
            "session": resolved_file_session,
            "chamber": chamber,
            "committeeCode": cmte_code,
            "committeeName": cmte_name,
            "date": meeting_date,
            "url": url,
            "sha256": sha,
            "bytes": len(raw),
            "voteCount": len(votes),
            **({"interimHearing": True} if file_is_interim else {}),
        },
        "votes": votes,
    }


def main() -> int:
    t0 = time.time()
    fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    idx, idx_any, cmte89_members, member_windows = load_crosswalk()

    print("1) Enumerating 87R-89R House & Senate committees and minutes URLs...", flush=True)
    cmte_jobs = []
    for leg_num, leg_sess in SESSIONS:
        for ch in ("H", "S"):
            cmtes = get_committees(leg_sess, ch)
            for code, name in cmtes:
                cmte_jobs.append((leg_num, leg_sess, ch, code, name))

    file_jobs_map: dict[str, tuple[str, str, str, str, str]] = {}
    with ThreadPoolExecutor(max_workers=16) as ex:
        futs = [ex.submit(list_committee_minutes, *j) for j in cmte_jobs]
        for fut in as_completed(futs):
            sess, chamber, code, name, paths = fut.result()
            for p in paths:
                file_jobs_map.setdefault(p, (sess, chamber, code, name, p))

    file_jobs = sorted(file_jobs_map.values(), key=lambda x: (x[0], x[1], x[4]))
    print(f"   Found {len(file_jobs)} unique official committee minutes HTML files across {len(cmte_jobs)} committees", flush=True)

    print("2) Fetching & parsing official committee minutes HTML files (20 concurrent workers)...", flush=True)
    files_meta = []
    all_votes = []
    errors = []

    with ThreadPoolExecutor(max_workers=20) as ex:
        futs = [ex.submit(process_minutes_file, j, idx, idx_any, cmte89_members, member_windows) for j in file_jobs]
        done = 0
        for fut in as_completed(futs):
            done += 1
            res = fut.result()
            if "error" in res:
                errors.append(res)
            else:
                files_meta.append(res["file"])
                all_votes.extend(res["votes"])
            if done % 500 == 0 or done == len(file_jobs):
                print(f"   Progress: {done}/{len(file_jobs)} files | {len(all_votes)} committee votes | {len(errors)} errors ({time.time()-t0:.1f}s)", flush=True)

    files_meta.sort(key=lambda x: (x["session"], x["chamber"], x["url"]))
    all_votes.sort(key=lambda x: (x["session"], x["chamber"], x["committeeCode"], x["date"] or "", x["sourcePath"], x["seq"]))

    house_votes = [v for v in all_votes if v["chamber"] == "house"]
    senate_votes = [v for v in all_votes if v["chamber"] == "senate"]
    house_verified = sum(1 for v in house_votes if v["tallyVerified"])
    total_ballots = sum(len(v["ballots"]) for v in house_votes)
    linked_ballots = sum(1 for v in house_votes for b in v["ballots"] if b["id"] is not None)
    unlinked_names: dict[str, int] = {}
    for v in house_votes:
        for b in v["ballots"]:
            if b["id"] is None:
                k = f"{v['session']}:{b['n']}"
                unlinked_names[k] = unlinked_names.get(k, 0) + 1

    by_session_chamber: dict[str, dict[str, int]] = {}
    for v in all_votes:
        sc = f"{v['session']}_{v['chamber']}"
        if sc not in by_session_chamber:
            by_session_chamber[sc] = {"rollCalls": 0, "namedBallots": 0}
        by_session_chamber[sc]["rollCalls"] += 1
        by_session_chamber[sc]["namedBallots"] += len(v["ballots"])

    shard_path = DATA_TX / "committee-votes-87r-89r-20261225.json.gz"
    shard_payload = {
        "schemaVersion": "texas-stage1-committee-votes-87r-89r-v1",
        "generatedAtUtc": fetched_at,
        "files": files_meta,
        "votes": all_votes,
    }
    raw_json = (json.dumps(shard_payload, separators=(",", ":"), ensure_ascii=False) + "\n").encode("utf-8")
    with gzip.open(shard_path, "wb", compresslevel=9) as gz:
        gz.write(raw_json)
    shard_sha = hashlib.sha256(shard_path.read_bytes()).hexdigest()
    shard_bytes = shard_path.stat().st_size

    manifest = {
        "schemaVersion": "texas-stage1-committee-votes-manifest-v1",
        "jurisdiction": "us-tx",
        "sessions": ["87R", "88R", "89R"],
        "collectedAtUtc": fetched_at,
        "stage": "stage_1_evidence_collection",
        "sourceSystem": "Texas Legislature Online (capitol.texas.gov/tlodocs/{87R,88R,89R}/minutes/html/)",
        "zeroFabricationNote": "House committee minutes contain printed named roll-call ballots (verified against printed tallies); Senate committee minutes record aggregate roll-call tallies only, so individual Senate committee ballots are intentionally left empty rather than fabricated.",
        "shard": {
            "path": "data/texas/committee-votes-87r-89r-20261225.json.gz",
            "sha256": shard_sha,
            "compressedBytes": shard_bytes,
            "uncompressedBytes": len(raw_json),
        },
        "summary": {
            "totalMinutesFilesAttempted": len(file_jobs),
            "totalMinutesFilesFetched": len(files_meta),
            "fetchErrors": len(errors),
            "totalCommitteeRollCalls": len(all_votes),
            "houseCommitteeRollCalls": len(house_votes),
            "senateCommitteeRollCalls": len(senate_votes),
            "houseTallyVerifiedCount": house_verified,
            "houseTallyVerificationRate": round(house_verified / len(house_votes), 6) if house_votes else 1.0,
            "totalHouseNamedBallots": total_ballots,
            "lrlLinkedHouseBallots": linked_ballots,
            "lrlLinkRate": round(linked_ballots / total_ballots, 6) if total_ballots else 1.0,
            "uniqueBillsVoted": len({(v["session"], v["billId"]) for v in all_votes if v["billId"]}),
            "bySessionChamber": by_session_chamber,
            "topUnlinkedNames": sorted(unlinked_names.items(), key=lambda x: -x[1])[:15],
        },
    }

    manifest_path = DATA_TX / "committee-votes-manifest-87r-89r-20261225.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"\nDONE in {time.time()-t0:.1f}s! Shard={shard_bytes:,} bytes (gzipped)")
    print("Summary:", json.dumps(manifest["summary"], indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
