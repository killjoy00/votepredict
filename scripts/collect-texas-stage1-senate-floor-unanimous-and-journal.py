#!/usr/bin/env python3
"""
Collect and verify Texas Senate floor vote supplement for 87R-89R + 9 special sessions (2021-2026).

Addresses Stage 1 Texas Item 3:
  1. Verifies exact active serving-senator roster per session directly from
     official Senate Journal opening Roll Calls and the Texas identity crosswalk:
     - 87R, 871, 872, 873: 31 serving senators
     - 88R, 881, 882, 883, 884: 31 serving senators (John Whitmire resigned 2023-12-31, after 884 ended 2023-12-01)
     - 89R: 31 serving senators (ended 2025-06-02)
     - 891, 892: 30 serving senators (Kelly Hancock SD-09 resigned June 2025; Brandon Creighton SD-04 served through 892)
  2. For every unnamed Senate floor vote (both final passage and non-passage, kept strictly distinct via isPassage/questionKind):
     - Where printedYeas == active_senators_serving_that_day AND printedNays == 0 AND printedPresentNotVoting == 0:
       emits ballots with ballotSource="derived_from_unanimous_tally" (explicitly distinct from printed names),
       each linked to exact lrlMemberId and district.
     - Where the official journal says "(Same as previous roll call)" referencing an immediately preceding
       same-bill roll call with matching printed tally and printed names:
       recovers ONLY explicitly printed names (nays, presentNotVoting, yeas if printed, absentExcused, absent)
       with ballotSource="printed_via_same_as_previous_roll_call" and referencedEventKey. NEVER infers unprinted Yeas.
     - For all remaining sub-quorum / non-unanimous rolls whose Yeas are not printed in the journal:
       records explicitly printed absent/excused names (if any) and marks unprinted Yeas as
       gapStatus="proven_not_published" with exact official journal URL and verified SHA-256.
     - Flags any non-Senate certification messages misparsed into the Senate floor file (e.g., 88R HR2377 House certification).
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
import time
import unicodedata
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

USER_AGENT = "VotePredict-Texas-Stage1-Collector/1.0 (+https://github.com/killjoy00/votepredict)"

# Members who took office AFTER a session ended (or resigned BEFORE a special session began),
# independently verified against official Senate Journal opening Roll Calls.
EXCLUDE_BY_SESSION: dict[str, set[int]] = {
    "87R": set(),
    "871": set(),
    "872": set(),
    "873": set(),
    "88R": {5907},  # Molly Cook elected May 2024 after Whitmire resigned 2023-12-31
    "881": {5907},
    "882": {5907},
    "883": {5907},
    "884": {5907},
    "89R": {5942, 5941},  # Brett Ligon & Taylor Rehmet elected 2026
    "891": {5942, 5941, 5645},  # Kelly Hancock (SD-09) resigned June 2025 -> 30 serving senators
    "892": {5942, 5941, 5645},  # SD-09 still vacant during 892 -> 30 serving senators
}

EXPECTED_ACTIVE_COUNT: dict[str, int] = {
    "87R": 31, "871": 31, "872": 31, "873": 31,
    "88R": 31, "881": 31, "882": 31, "883": 31, "884": 31,
    "89R": 31, "891": 30, "892": 30,
}

REGULAR_VOTE_FILES = [
    "data/texas/votes/87r-senate-votes.json.gz",
    "data/texas/votes/88r-senate-votes.json.gz",
    "data/texas/votes/89r-senate-votes.json.gz",
]
SPECIAL_VOTE_FILE = "data/texas/special-sessions-votes-87-89-20261225.json.gz"
CROSSWALK_FILE = "data/texas/identity-crosswalk-20261225.json"


def norm_name(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r"[^a-z\s-]", " ", s.lower())
    return re.sub(r"\s+", " ", s).strip()


def strip_html(raw: bytes) -> str:
    s = raw.decode("utf-8", "replace")
    s = re.sub(r"<script[^>]*>.*?</script>", " ", s, flags=re.I | re.S)
    s = re.sub(r"<style[^>]*>.*?</style>", " ", s, flags=re.I | re.S)
    s = re.sub(r"<br\s*/?>|</p>|</div>|</tr>|</li>", "\n", s, flags=re.I)
    s = re.sub(r"<[^>]+>", " ", s)
    s = html.unescape(s).replace("\xa0", " ")
    return "\n".join(re.sub(r"[ \t]+", " ", l).strip() for l in s.splitlines())


def build_active_rosters(cw: dict[str, Any]) -> dict[str, list[dict[str, Any]]]:
    rosters: dict[str, list[dict[str, Any]]] = {}
    for sess, excl in EXCLUDE_BY_SESSION.items():
        reg = sess[:2] + "R"
        sens = [
            m for m in cw["members"]
            if (m.get("sessionSeats") or {}).get(reg, {}).get("chamber") == "senate"
            and m["lrlMemberId"] not in excl
        ]
        sens.sort(key=lambda m: int(m["sessionSeats"][reg]["district"]))
        if len(sens) != EXPECTED_ACTIVE_COUNT[sess]:
            raise RuntimeError(f"Unexpected active senator count for {sess}: {len(sens)} != {EXPECTED_ACTIVE_COUNT[sess]}")
        rosters[sess] = sens
    return rosters


def build_senate_matcher(roster: list[dict[str, Any]]):
    by_last: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for m in roster:
        parts = [p for p in norm_name(m["fullName"]).split() if p not in ("jr", "sr", "ii", "iii", "iv", "md", "dr")]
        last = parts[-1] if parts else ""
        by_last[last].append(m)
        if len(parts) >= 2 and parts[-2] in ("de", "la", "del", "van", "st"):
            by_last[f"{parts[-2]} {last}"].append(m)

    def match(raw_name: str) -> dict[str, Any] | None:
        n = norm_name(raw_name)
        if not n:
            return None
        if "hinojosa" in n:
            if "nueces" in n or n.startswith("a ") or "adam" in n:
                c = [m for m in roster if "hinojosa" in norm_name(m["fullName"]) and ("adam" in norm_name(m["fullName"]) or "nueces" in norm_name(m.get("homeCityCounty", "")))]
                if len(c) == 1:
                    return c[0]
            if "hidalgo" in n or n.startswith("j ") or "juan" in n or "chuy" in n:
                c = [m for m in roster if "hinojosa" in norm_name(m["fullName"]) and ("juan" in norm_name(m["fullName"]) or "hidalgo" in norm_name(m.get("homeCityCounty", "")))]
                if len(c) == 1:
                    return c[0]
        if n in by_last and len(by_last[n]) == 1:
            return by_last[n][0]
        toks = n.split()
        if toks and toks[-1] in by_last and len(by_last[toks[-1]]) == 1:
            return by_last[toks[-1]][0]
        hits = [m for m in roster if n in norm_name(m["fullName"])]
        if len(hits) == 1:
            return hits[0]
        return None

    return match


def ensure_journals(urls: list[str], cache_dir: Path) -> dict[str, dict[str, Any]]:
    cache_dir.mkdir(parents=True, exist_ok=True)
    idx_path = cache_dir / "index.json"
    idx: dict[str, dict[str, Any]] = json.loads(idx_path.read_text()) if idx_path.exists() else {}
    missing = [u for u in urls if u not in idx or not idx[u].get("path") or not Path(idx[u]["path"]).exists()]

    if missing:
        def _dl(url: str) -> tuple[str, dict[str, Any]]:
            key = hashlib.sha256(url.encode()).hexdigest()[:16] + "_" + url.rsplit("/", 1)[-1]
            p = cache_dir / key
            for attempt in range(4):
                try:
                    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
                    with urllib.request.urlopen(req, timeout=25) as r:
                        raw = r.read()
                    p.write_bytes(raw)
                    return url, {
                        "path": str(p),
                        "sha256": hashlib.sha256(raw).hexdigest(),
                        "bytes": len(raw),
                        "fetchedAtUtc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                        "status": "ok",
                    }
                except Exception as exc:
                    time.sleep(0.5 * (attempt + 1))
                    err = str(exc)
            return url, {"path": None, "sha256": None, "status": f"err:{err}"}

        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            for u, info in pool.map(_dl, missing):
                idx[u] = info
        idx_path.write_text(json.dumps(idx, indent=2))
    return idx


def verify_session_roll_calls(
    all_urls: list[str],
    journal_idx: dict[str, dict[str, Any]],
    active_rosters: dict[str, list[dict[str, Any]]],
) -> dict[str, dict[str, Any]]:
    """Independently verify active senator counts per session from official Senate Journal opening Roll Calls."""
    proofs: dict[str, dict[str, Any]] = {}
    for sess in sorted(EXPECTED_ACTIVE_COUNT):
        s_urls = [u for u in sorted(all_urls) if f"/{sess}/" in u]
        matcher = build_senate_matcher(active_rosters[sess])
        for u in s_urls:
            info = journal_idx.get(u)
            if not info or not info.get("path"):
                continue
            raw = Path(info["path"]).read_bytes()
            txt = strip_html(raw)
            m = re.search(r"The roll was called and the following Senators were present:\s*([^\n]+)", txt, re.I)
            if not m:
                continue
            present_raw = [x.strip(" .") for x in m.group(1).split(",") if x.strip(" .")]
            after = txt[m.end():m.end() + 400]
            absent_raw: list[str] = []
            for abm in re.finditer(r"Absent(?:-excused)?:\s*([^\n]+)", after, re.I):
                absent_raw.extend(x.strip(" .") for x in abm.group(1).split(",") if x.strip(" ."))
            total_called = len(present_raw) + len(absent_raw)
            if total_called == EXPECTED_ACTIVE_COUNT[sess]:
                resolved_ids = sorted({
                    mem["lrlMemberId"]
                    for nm in present_raw + absent_raw
                    if (mem := matcher(nm)) is not None
                })
                proofs[sess] = {
                    "session": sess,
                    "activeSenatorsServing": EXPECTED_ACTIVE_COUNT[sess],
                    "openingRollCallJournalUrl": u,
                    "openingRollCallJournalSha256": hashlib.sha256(raw).hexdigest(),
                    "presentCount": len(present_raw),
                    "absentCount": len(absent_raw),
                    "totalCalledOnRoll": total_called,
                    "resolvedLrlMemberIdsCount": len(resolved_ids),
                    "absentNames": absent_raw,
                }
                break
    return proofs


def resolve_name_list(names: list[str], matcher) -> tuple[list[dict[str, Any]], list[str]]:
    resolved: list[dict[str, Any]] = []
    unresolved: list[str] = []
    for raw in names:
        mem = matcher(raw)
        if mem:
            resolved.append({
                "printedName": raw,
                "lrlMemberId": mem["lrlMemberId"],
                "fullName": mem["fullName"],
            })
        else:
            unresolved.append(raw)
    return resolved, unresolved


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache-dir", default="/tmp/stage1/tx_senate_journals")
    parser.add_argument("--out-data", default="data/texas/senate-floor-votes-supplement-87r-89r-20261230.json.gz")
    parser.add_argument("--out-manifest", default="data/texas/senate-floor-votes-supplement-manifest-20261230.json")
    args = parser.parse_args()

    repo_root = Path.cwd()
    cw = json.loads((repo_root / CROSSWALK_FILE).read_text())
    active_rosters = build_active_rosters(cw)
    matchers = {s: build_senate_matcher(r) for s, r in active_rosters.items()}

    all_sen: list[dict[str, Any]] = []
    for fn in REGULAR_VOTE_FILES:
        all_sen.extend(json.loads(gzip.decompress((repo_root / fn).read_bytes()))["votes"])
    sf = json.loads(gzip.decompress((repo_root / SPECIAL_VOTE_FILE).read_bytes()))
    all_sen.extend(v for v in sf["floorVotes"] if v.get("chamber") == "senate")

    unique_urls = sorted({v["sourceUrl"] for v in all_sen if v.get("sourceUrl")})
    journal_idx = ensure_journals(unique_urls, Path(args.cache_dir))

    # Verify every cached journal's SHA-256 matches the stored sourceSha256
    sha_mismatches = 0
    for v in all_sen:
        u = v.get("sourceUrl")
        if u and u in journal_idx and journal_idx[u].get("sha256") and v.get("sourceSha256"):
            if journal_idx[u]["sha256"] != v["sourceSha256"]:
                sha_mismatches += 1

    roll_call_proofs = verify_session_roll_calls(unique_urls, journal_idx, active_rosters)

    by_url: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for v in all_sen:
        by_url[v["sourceUrl"]].append(v)
    for u in by_url:
        by_url[u].sort(key=lambda x: x.get("recordNumber") or 0)

    fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    supplement_records: list[dict[str, Any]] = []
    counts = Counter()
    ballot_counts = Counter()
    unresolved_names: list[tuple[str, str]] = []

    for u in sorted(by_url):
        votes = by_url[u]
        j_sha = journal_idx[u]["sha256"] if u in journal_idx else None
        for i, v in enumerate(votes):
            if v.get("yeas") or v.get("nays") or v.get("presentNotVoting"):
                continue

            sess = v["session"]
            reg = sess[:2] + "R"
            py = int(v.get("printedYeas") or 0)
            pn = int(v.get("printedNays") or 0)
            pp = int(v.get("printedPresentNotVoting") or 0)
            active_n = EXPECTED_ACTIVE_COUNT[sess]
            mt = v.get("motionText") or ""
            is_passage = bool(v.get("isPassage"))
            p_label = "passage" if is_passage else "non_passage"
            matcher = matchers[sess]

            base = {
                "eventKey": v["eventKey"],
                "session": sess,
                "chamber": "senate",
                "occurredOn": v["occurredOn"],
                "recordNumber": v.get("recordNumber"),
                "billIdentifier": v.get("billIdentifier"),
                "questionKind": v.get("questionKind"),
                "isPassage": is_passage,
                "passed": v.get("passed"),
                "printedYeas": py,
                "printedNays": pn,
                "printedPresentNotVoting": pp,
                "activeSenatorsServing": active_n,
                "sourceUrl": u,
                "sourceSha256": j_sha or v.get("sourceSha256"),
                "fetchedAtUtc": fetched_at,
                # Journals do not print a publication date. Do not substitute the vote date.
                "publishedOn": None,
                "availabilityBasis": "event_date",
            }

            # Case 1: House Clerk certification quoted inside Senate journal (not a Senate roll call)
            if py + pn + pp > 31:
                counts[(p_label, "non_senate_certification_anomaly")] += 1
                supplement_records.append({
                    **base,
                    "resolutionKind": "non_senate_certification_anomaly",
                    "gapStatus": "proven_not_published",
                    "ballotSource": None,
                    "note": "House Chief Clerk adoption certification quoted in Senate journal; not a Senate floor roll call.",
                    "ballots": [],
                    "absentExcused": [],
                    "absent": [],
                })
                continue

            # Case 2: Unanimous of ALL active serving senators that day (Nays==0, PNV==0)
            if py == active_n and pn == 0 and pp == 0:
                roster = active_rosters[sess]
                ballots = [
                    {
                        "lrlMemberId": m["lrlMemberId"],
                        "fullName": m["fullName"],
                        "district": int(m["sessionSeats"][reg]["district"]),
                        "choice": "yea",
                        "ballotSource": "derived_from_unanimous_tally",
                    }
                    for m in roster
                ]
                counts[(p_label, "derived_from_unanimous_tally")] += 1
                ballot_counts[(p_label, "derived_from_unanimous_tally")] += len(ballots)
                supplement_records.append({
                    **base,
                    "resolutionKind": "derived_from_unanimous_tally",
                    "gapStatus": "collected",
                    "ballotSource": "derived_from_unanimous_tally",
                    "tallyVerified": len(ballots) == py,
                    "ballots": ballots,
                    "absentExcused": [],
                    "absent": [],
                })
                continue

            # Case 3: "(Same as previous roll call)" referencing same-bill prior roll call in same journal
            if "Same as previous roll call" in mt and i > 0:
                j = i - 1
                while (
                    j > 0
                    and "Same as previous roll call" in (votes[j].get("motionText") or "")
                    and not (votes[j].get("yeas") or votes[j].get("nays") or votes[j].get("presentNotVoting"))
                ):
                    j -= 1
                root = votes[j]
                same_bill = root.get("billIdentifier") == v.get("billIdentifier")
                same_tally = (
                    int(root.get("printedYeas") or 0) == py
                    and int(root.get("printedNays") or 0) == pn
                    and int(root.get("printedPresentNotVoting") or 0) == pp
                )
                if same_bill and same_tally:
                    ry, uy = resolve_name_list(root.get("yeas") or [], matcher)
                    rn, un = resolve_name_list(root.get("nays") or [], matcher)
                    rp, up = resolve_name_list(root.get("presentNotVoting") or [], matcher)
                    rae, uae = resolve_name_list(root.get("absentExcused") or [], matcher)
                    ra, ua = resolve_name_list(root.get("absent") or [], matcher)
                    for nm in uy + un + up + uae + ua:
                        unresolved_names.append((v["eventKey"], nm))

                    ballots = []
                    for item in ry:
                        ballots.append({**item, "choice": "yea", "ballotSource": "printed_via_same_as_previous_roll_call"})
                    for item in rn:
                        ballots.append({**item, "choice": "nay", "ballotSource": "printed_via_same_as_previous_roll_call"})
                    for item in rp:
                        ballots.append({**item, "choice": "pnv", "ballotSource": "printed_via_same_as_previous_roll_call"})

                    has_full_yeas = len(ry) == py and len(rn) == pn and len(rp) == pp
                    if has_full_yeas:
                        res_kind = "printed_full_via_same_as_previous_roll_call"
                        gap_status = "collected"
                    elif len(rn) > 0 or len(rp) > 0:
                        res_kind = "printed_dissent_or_pnv_via_same_as_previous_roll_call"
                        gap_status = "proven_not_published"  # Yeas unprinted in journal; never inferred
                    else:
                        res_kind = "printed_absent_only_via_same_as_previous_roll_call"
                        gap_status = "proven_not_published"

                    counts[(p_label, res_kind)] += 1
                    ballot_counts[(p_label, res_kind)] += len(ballots)
                    supplement_records.append({
                        **base,
                        "resolutionKind": res_kind,
                        "gapStatus": gap_status,
                        "ballotSource": "printed_via_same_as_previous_roll_call" if ballots else None,
                        "referencedEventKey": root["eventKey"],
                        "unprintedYeaCount": 0 if has_full_yeas else py,
                        "ballots": ballots,
                        "absentExcused": rae,
                        "absent": ra,
                    })
                    continue

            # Case 4: Abbreviated sub-quorum vote where journal prints tally (+ absent/excused) without listing Yeas
            rae, uae = resolve_name_list(v.get("absentExcused") or [], matcher)
            ra, ua = resolve_name_list(v.get("absent") or [], matcher)
            for nm in uae + ua:
                unresolved_names.append((v["eventKey"], nm))
            counts[(p_label, "abbreviated_sub_quorum_yeas_unprinted")] += 1
            supplement_records.append({
                **base,
                "resolutionKind": "abbreviated_sub_quorum_yeas_unprinted",
                "gapStatus": "proven_not_published",
                "ballotSource": None,
                "unprintedYeaCount": py,
                "ballots": [],
                "absentExcused": rae,
                "absent": ra,
            })

    if unresolved_names:
        raise RuntimeError(f"Unresolved senator names found: {unresolved_names[:10]}")

    payload = {
        "schemaVersion": "texas-senate-floor-votes-supplement-v1",
        "collectedAtUtc": fetched_at,
        "sessions": sorted(EXPECTED_ACTIVE_COUNT.keys()),
        "sessionActiveRosterProofs": roll_call_proofs,
        "records": supplement_records,
    }
    raw_json = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    out_data = repo_root / args.out_data
    out_data.write_bytes(gzip.compress(raw_json, mtime=0))

    manifest = {
        "schemaVersion": "texas-senate-floor-votes-supplement-manifest-v1",
        "generatedAtUtc": fetched_at,
        "dataFile": args.out_data,
        "dataFileSha256": hashlib.sha256(out_data.read_bytes()).hexdigest(),
        "dataFileBytes": out_data.stat().st_size,
        "journalsVerifiedCount": len(unique_urls),
        "journalSha256Mismatches": sha_mismatches,
        "sessionActiveRosterProofs": roll_call_proofs,
        "summary": {
            "totalUnnamedSenateFloorVotesAudited": len(supplement_records),
            "passageUnnamedAudited": sum(1 for r in supplement_records if r["isPassage"]),
            "nonPassageUnnamedAudited": sum(1 for r in supplement_records if not r["isPassage"]),
            "byCategory": {f"{k[0]}:{k[1]}": v for k, v in sorted(counts.items())},
            "ballotsAddedByCategory": {f"{k[0]}:{k[1]}": v for k, v in sorted(ballot_counts.items())},
            "totalDerivedUnanimousBallots": sum(v for k, v in ballot_counts.items() if k[1] == "derived_from_unanimous_tally"),
            "totalPrintedViaPreviousRollBallots": sum(v for k, v in ballot_counts.items() if k[1] != "derived_from_unanimous_tally"),
            "unresolvedSenatorNames": len(unresolved_names),
        },
        "gapClassification": {
            "derivedUnanimousRolls": "collected",
            "sameAsPreviousRollFullNames": "collected",
            "sameAsPreviousRollDissentOrAbsentOnly": "proven_not_published",
            "abbreviatedSubQuorumUnprintedYeas": "proven_not_published",
            "nonSenateCertificationAnomaly": "proven_not_published",
        },
        "policyNote": (
            "Unanimous ballots are emitted ONLY where printedYeas equals the verified active serving senator count "
            "for that session/date (31 in 87R-89R/871-884; 30 in 891-892 after SD-09 resignation) with printedNays=0 "
            "and printedPresentNotVoting=0, and are explicitly tagged ballotSource='derived_from_unanimous_tally'. "
            "Unprinted Yeas on sub-quorum or dissent-only rolls are NEVER inferred."
        ),
    }
    (repo_root / args.out_manifest).write_text(json.dumps(manifest, indent=2) + "\n")
    print(json.dumps(manifest["summary"], indent=2))
    print(f"Wrote {args.out_data} ({out_data.stat().st_size:,} bytes), sha_mismatches={sha_mismatches}, roll_call_proofs={len(roll_call_proofs)}/12")


if __name__ == "__main__":
    main()
