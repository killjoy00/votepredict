#!/usr/bin/env python3
"""
Collect Texas Stage 1 Official TEC Lobbying Disclosures (2021-2026) from official bulk archive:
  https://prd.tecprd.ethicsefile.com/public/cf/public/TEC_LA_CSV.zip

Produces:
  data/texas/tec-lobbying-2021-2026-20261225.json
containing:
  - Archive SHA-256 & byte-count provenance
  - Yearly (2021-2026) statewide Texas lobbyist activity report totals (State Senators, State Reps,
    food, events, gifts, transportation, entertainment, awards, media)
  - Top lobbying subject matters & top gambling/gaming/racing/bingo lobbying reports & clients
  - Deterministic per-legislator recipient-matched lobbyist expenditures/events/meals/gifts/travel/entertainment
    (2021-2026) linked to our canonical 87R-89R LRL + 90R targets (zero ambiguous guesses)
"""

from __future__ import annotations

import csv
import datetime as dt
import hashlib
import io
import json
import os
import re
import time
import unicodedata
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_TX = REPO_ROOT / "data" / "texas"
ZIP_PATH = Path(os.environ.get("TEC_LA_ZIP_PATH", "/tmp/TEC_LA_CSV.zip"))
TEC_LA_URL = "https://prd.tecprd.ethicsefile.com/public/cf/public/TEC_LA_CSV.zip"
OUT_PATH = DATA_TX / "tec-lobbying-2021-2026-20261225.json"

YEARS = {"2021", "2022", "2023", "2024", "2025", "2026"}
GAMBLING_RE = re.compile(
    r"\b(?:gambl|gaming|casino|sports\s+bett|wagering|lottery|horse\s+rac|parimutuel|pari-mutuel|"
    r"bingo|sands|draftkings|fanduel|betmgm|mgm|caesars|penn\s+entertainment|boyd\s+gaming|"
    r"churchill\s+downs|chickasaw|choctaw|kickapoo|alabama[\s-]+coushatta|tigua|ysleta|fertitta|golden\s+nugget)\b",
    re.I,
)


def strip_accents(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", s or "") if not unicodedata.combining(c))


def norm_tokens(s: str) -> list[str]:
    s = strip_accents(s).lower()
    s = re.sub(r"\([^)]*\)", " ", s)
    s = re.sub(r"\b(jr|sr|ii|iii|iv|mr|mrs|ms|dr|hon|the|honorable|rep|sen|representative|senator)\b\.?", " ", s)
    s = re.sub(r"[^a-z\s]", " ", s)
    return [t for t in s.split() if t]


def parse_money(raw: str | None) -> float:
    if not raw:
        return 0.0
    try:
        return float(str(raw).replace(",", "").strip())
    except ValueError:
        return 0.0


def build_member_matcher():
    cw = json.loads((DATA_TX / "identity-crosswalk-20261225.json").read_text(encoding="utf-8"))
    r90 = json.loads((DATA_TX / "90r-elected-roster-20261225.json").read_text(encoding="utf-8"))

    targets: dict[str, dict[str, Any]] = {}
    lrl_to_key: dict[int, str] = {}
    for m in cw["members"]:
        lid = int(m["lrlMemberId"])
        tk = f"lrl:{lid}"
        lrl_to_key[lid] = tk
        targets[tk] = {
            "targetKey": tk,
            "lrlMemberId": lid,
            "seatId90R": None,
            "fullName": m["fullName"],
            "party": m.get("party"),
            "is90RMember": False,
            "nameVariants": {m["fullName"]},
        }
    for s in r90["seats"]:
        if s.get("vacant") or not s.get("electedMemberName"):
            continue
        lid = s.get("lrlMemberId")
        if lid is not None and int(lid) in lrl_to_key:
            rec = targets[lrl_to_key[int(lid)]]
            rec["seatId90R"] = s["seatId"]
            rec["is90RMember"] = True
            rec["nameVariants"].add(s["electedMemberName"])
        else:
            tk = f"seat90r:{s['seatId']}"
            targets[tk] = {
                "targetKey": tk,
                "lrlMemberId": None,
                "seatId90R": s["seatId"],
                "fullName": s["electedMemberName"],
                "party": s.get("party"),
                "is90RMember": True,
                "nameVariants": {s["electedMemberName"]},
            }

    # Build strict unambiguous (first_token, last_token) and (first3, last_token) lookup
    exact_pair: dict[tuple[str, str], set[str]] = defaultdict(set)
    prefix_pair: dict[tuple[str, str], set[str]] = defaultdict(set)
    for tk, t in targets.items():
        for nv in t["nameVariants"]:
            toks = norm_tokens(nv)
            if len(toks) >= 2:
                exact_pair[(toks[0], toks[-1])].add(tk)
                prefix_pair[(toks[0][:3], toks[-1])].add(tk)
                if len(toks) >= 3:
                    exact_pair[(toks[0], toks[-2])].add(tk)

    def match_person(first_raw: str, last_raw: str) -> str | None:
        ft = norm_tokens(first_raw)
        lt = norm_tokens(last_raw)
        if not ft or not lt:
            return None
        f0, l0 = ft[0], lt[-1]
        hits = exact_pair.get((f0, l0))
        if hits and len(hits) == 1:
            return next(iter(hits))
        if len(f0) >= 3:
            hits2 = prefix_pair.get((f0[:3], l0))
            if hits2 and len(hits2) == 1:
                return next(iter(hits2))
        return None

    return targets, match_person


def main() -> int:
    t0 = time.time()
    fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    assert ZIP_PATH.exists(), f"Missing {ZIP_PATH}"

    raw_zip = ZIP_PATH.read_bytes()
    zip_sha = hashlib.sha256(raw_zip).hexdigest()
    zip_bytes = len(raw_zip)

    targets, match_person = build_member_matcher()

    by_year: dict[str, dict[str, Any]] = {
        yr: {
            "reports": 0,
            "uniqueLobbyists": set(),
            "totalBenefitStateSen": 0.0,
            "totalBenefitStateRep": 0.0,
            "totalBenefitLegEmpl": 0.0,
            "totalExpendFood": 0.0,
            "totalExpendEvent": 0.0,
            "totalExpendGift": 0.0,
            "totalExpendEntertainment": 0.0,
            "totalExpendTransportation": 0.0,
            "totalExpendAward": 0.0,
            "totalExpendMedia": 0.0,
        }
        for yr in sorted(YEARS)
    }

    report_to_lobbyist: dict[str, str] = {}
    report_to_clients: dict[str, list[str]] = defaultdict(list)
    report_is_gambling: set[str] = set()
    subject_counts: Counter[str] = Counter()
    gambling_subject_reports: set[str] = set()
    gambling_client_counts: Counter[str] = Counter()
    top_clients: Counter[str] = Counter()

    # Per-legislator matched lobby expenditures / interactions (2021-2026)
    member_lobby: dict[str, dict[str, Any]] = {
        tk: {
            "totalEventsAndItems": 0,
            "totalExactAmount": 0.0,
            "byKind": Counter(),
            "byYear": Counter(),
            "lobbyists": Counter(),
            "clients": Counter(),
            "gamblingRelatedItems": 0,
            "gamblingRelatedAmount": 0.0,
            "gamblingClients": Counter(),
        }
        for tk in targets
    }

    with zipfile.ZipFile(ZIP_PATH) as zf:
        # 1. LaCvr.csv — 2021-2026 activity report cover totals
        with zf.open("LaCvr.csv") as f:
            for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8", errors="replace")):
                yr = (row.get("applicableYear") or "").strip()
                if yr not in YEARS:
                    continue
                rid = (row.get("reportInfoIdent") or "").strip()
                fid = (row.get("filerIdent") or "").strip()
                fname = (row.get("filerName") or "").strip()
                if rid:
                    report_to_lobbyist[rid] = fname
                y = by_year[yr]
                y["reports"] += 1
                if fid:
                    y["uniqueLobbyists"].add(fid)
                for col in (
                    "totalBenefitStateSen",
                    "totalBenefitStateRep",
                    "totalBenefitLegEmpl",
                    "totalExpendFood",
                    "totalExpendEvent",
                    "totalExpendGift",
                    "totalExpendEntertainment",
                    "totalExpendTransportation",
                    "totalExpendAward",
                    "totalExpendMedia",
                ):
                    y[col] += parse_money(row.get(col))

        # 2. LaSub.csv — subject matters (2021-2026)
        with zf.open("LaSub.csv") as f:
            for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8", errors="replace")):
                yr = (row.get("applicableYear") or "").strip()
                if yr not in YEARS:
                    continue
                rid = (row.get("reportInfoIdent") or "").strip()
                subj = (row.get("subjectMatterCodeValue") or row.get("subjectMatterDescr") or "").strip()
                descr = (row.get("subjectMatterDescr") or "").strip()
                if subj:
                    subject_counts[subj] += 1
                if GAMBLING_RE.search(f"{subj} {descr}"):
                    if rid:
                        report_is_gambling.add(rid)
                        gambling_subject_reports.add(rid)

        # 3. LaI4E.csv — on-behalf-of clients (2021-2026)
        with zf.open("LaI4E.csv") as f:
            for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8", errors="replace")):
                yr = (row.get("applicableYear") or "").strip()
                if yr not in YEARS:
                    continue
                rid = (row.get("reportInfoIdent") or "").strip()
                client = re.sub(r"\s+", " ", (row.get("onbehalfName") or "").strip()).upper()
                if not client:
                    continue
                top_clients[client] += 1
                if rid:
                    if len(report_to_clients[rid]) < 20 and client not in report_to_clients[rid]:
                        report_to_clients[rid].append(client)
                    if GAMBLING_RE.search(client):
                        report_is_gambling.add(rid)
                        gambling_client_counts[client] += 1

        # 4. Recipient-named lobbyist activity tables (Food, Event, Gift, Entertainment, Transportation, Award)
        detail_tables = [
            ("LaFood.csv", "food"),
            ("LaEvnt.csv", "event"),
            ("LaGift.csv", "gift"),
            ("LaEnt.csv", "entertainment"),
            ("LaTran.csv", "transportation"),
            ("LaAwrd.csv", "award"),
        ]
        total_detail_rows = 0
        matched_detail_rows = 0
        for csv_name, kind in detail_tables:
            with zf.open(csv_name) as f:
                for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8", errors="replace")):
                    yr = (row.get("applicableYear") or "").strip()
                    if yr not in YEARS:
                        continue
                    total_detail_rows += 1
                    fn = (row.get("recipientNameFirst") or row.get("beneficiaryNameFirst") or "").strip()
                    ln = (row.get("recipientNameLast") or row.get("beneficiaryNameLast") or "").strip()
                    tk = match_person(fn, ln)
                    if not tk:
                        continue
                    matched_detail_rows += 1
                    rid = (row.get("reportInfoIdent") or "").strip()
                    amt = parse_money(row.get("activityExactAmount"))
                    if amt == 0.0:
                        lo = parse_money(row.get("activityAmountRangeLow"))
                        hi = parse_money(row.get("activityAmountRangeHigh"))
                        if lo > 0 or hi > 0:
                            amt = round((lo + hi) / 2.0, 2) if hi > 0 else lo
                    lobbyist = (row.get("filerName") or report_to_lobbyist.get(rid) or "").strip()
                    clients = report_to_clients.get(rid) or []
                    is_g = rid in report_is_gambling or any(GAMBLING_RE.search(c) for c in clients) or GAMBLING_RE.search(row.get("activityDescription") or "")

                    ml = member_lobby[tk]
                    ml["totalEventsAndItems"] += 1
                    ml["totalExactAmount"] += amt
                    ml["byKind"][kind] += 1
                    ml["byYear"][yr] += 1
                    if lobbyist:
                        ml["lobbyists"][lobbyist] += 1
                    for c in clients[:5]:
                        ml["clients"][c] += 1
                    if is_g:
                        ml["gamblingRelatedItems"] += 1
                        ml["gamblingRelatedAmount"] += amt
                        for c in clients[:5]:
                            if GAMBLING_RE.search(c):
                                ml["gamblingClients"][c] += 1

    yearly_out = {}
    for yr, y in by_year.items():
        yearly_out[yr] = {
            "reports": y["reports"],
            "uniqueLobbyists": len(y["uniqueLobbyists"]),
            "totalBenefitStateSen": round(y["totalBenefitStateSen"], 2),
            "totalBenefitStateRep": round(y["totalBenefitStateRep"], 2),
            "totalBenefitLegEmpl": round(y["totalBenefitLegEmpl"], 2),
            "totalExpendFood": round(y["totalExpendFood"], 2),
            "totalExpendEvent": round(y["totalExpendEvent"], 2),
            "totalExpendGift": round(y["totalExpendGift"], 2),
            "totalExpendEntertainment": round(y["totalExpendEntertainment"], 2),
            "totalExpendTransportation": round(y["totalExpendTransportation"], 2),
            "totalExpendAward": round(y["totalExpendAward"], 2),
            "totalExpendMedia": round(y["totalExpendMedia"], 2),
        }

    members_out = []
    for tk in sorted(targets.keys()):
        t = targets[tk]
        ml = member_lobby[tk]
        members_out.append(
            {
                "targetKey": tk,
                "lrlMemberId": t["lrlMemberId"],
                "seatId90R": t["seatId90R"],
                "fullName": t["fullName"],
                "party": t["party"],
                "is90RMember": t["is90RMember"],
                "totalLobbyRecipientItems": ml["totalEventsAndItems"],
                "totalLobbyRecipientAmount": round(ml["totalExactAmount"], 2),
                "byKind": dict(sorted(ml["byKind"].items())),
                "byYear": dict(sorted(ml["byYear"].items())),
                "topLobbyists": [{"name": k, "count": v} for k, v in ml["lobbyists"].most_common(8)],
                "topClients": [{"client": k, "count": v} for k, v in ml["clients"].most_common(8)],
                "gamblingRelatedItems": ml["gamblingRelatedItems"],
                "gamblingRelatedAmount": round(ml["gamblingRelatedAmount"], 2),
                "gamblingClients": [{"client": k, "count": v} for k, v in ml["gamblingClients"].most_common(8)],
            }
        )

    members_with_items = sum(1 for m in members_out if m["totalLobbyRecipientItems"] > 0)
    members_90r_with_items = sum(1 for m in members_out if m["is90RMember"] and m["totalLobbyRecipientItems"] > 0)
    members_with_gambling = sum(1 for m in members_out if m["gamblingRelatedItems"] > 0)

    payload = {
        "schemaVersion": "texas-stage1-tec-lobbying-v1",
        "jurisdiction": "us-tx",
        "years": sorted(YEARS),
        "collectedAtUtc": fetched_at,
        "stage": "stage_1_evidence_collection",
        "source": {
            "publisher": "Texas Ethics Commission (Official Public Lobby Activity Bulk CSV Archive)",
            "url": TEC_LA_URL,
            "archiveSha256": zip_sha,
            "archiveBytes": zip_bytes,
        },
        "summary": {
            "totalActivityReports2021To2026": sum(v["reports"] for v in yearly_out.values()),
            "totalBenefitStateSen2021To2026": round(sum(v["totalBenefitStateSen"] for v in yearly_out.values()), 2),
            "totalBenefitStateRep2021To2026": round(sum(v["totalBenefitStateRep"] for v in yearly_out.values()), 2),
            "totalDetailRows2021To2026": total_detail_rows,
            "legislatorMatchedDetailRows": matched_detail_rows,
            "totalTargetMembers": len(members_out),
            "membersWithLobbyRecipientRecords": members_with_items,
            "seats90RWithLobbyRecipientRecords": members_90r_with_items,
            "membersWithGamblingRelatedLobbyItems": members_with_gambling,
            "gamblingSubjectReportsCount": len(gambling_subject_reports),
            "distinctGamblingClientsCount": len(gambling_client_counts),
        },
        "yearlyTotals": yearly_out,
        "topSubjectMatters": [{"subject": k, "count": v} for k, v in subject_counts.most_common(30)],
        "topLobbyClients": [{"client": k, "count": v} for k, v in top_clients.most_common(40)],
        "topGamblingLobbyClients": [{"client": k, "count": v} for k, v in gambling_client_counts.most_common(40)],
        "members": members_out,
    }

    OUT_PATH.write_text(json.dumps(payload, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"DONE in {time.time()-t0:.1f}s! Wrote {OUT_PATH.relative_to(REPO_ROOT)} ({OUT_PATH.stat().st_size:,} B)")
    print("Summary:", json.dumps(payload["summary"], indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
