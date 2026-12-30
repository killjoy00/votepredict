#!/usr/bin/env python3
"""Collect verified 2021-2026 Texas outside spending for/against state legislators.

Reads the official Texas Ethics Commission (TEC) bulk campaign-finance archive
(TEC_CF_CSV.zip) with SHA-256 verification and extracts four strictly separated,
non-double-counted outside-spending / independent-activity datasets tied to exact
Texas legislator identities (LRL member ID, 90R seat ID, TEC filer ID):

  1. Specific-Purpose PACs (spacs.csv + cover.csv + expend_*.csv):
     Every SPAC linked in spacs.csv to a target Texas legislator with explicit
     spacPositionCd (SUPPORT, OPPOSE, ASSIST), keeping single-candidate SPAC
     dollar totals distinct from multi-candidate SPACs and flagging any SPAC
     already aggregated in tec-campaign-finance-2021-2026-20261225.json so
     downstream Stage 2 wiring never double-counts.
  2. Candidate-Received Outside Spending Notices (notices.csv, active reports):
     Cover Sheet 2 notices filed by target legislators' own TEC filer IDs
     documenting outside GPAC/SPAC/DCE support/oppose notifications.
  3. Committee-Purpose Support/Oppose/Assist Declarations (purpose.csv, active):
     Cover Sheet 3 declarations by GPAC/MPAC/SPAC/CEC committees naming Texas
     STATEREP/STATESEN legislators, matched strictly by office + district +
     unambiguous member name (ambiguous matches explicitly held).
  4. Direct Campaign Expenditures (DCE filers in cover.csv/expend_*.csv and
     daily pre-election independent expenditures in expn_t.csv, active):
     Itemized outside expenditures unambiguously naming a single target Texas
     legislator (never splitting or guessing multi-candidate expenditures).

All outputs are factual campaign-finance context, never an inferred legislator
vote or issue stance. Superseded reports (infoOnlyFlag == 'Y') are strictly
excluded. Every record retains reportInfoIdent, receivedDt, and archive SHA-256.
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import gzip
import hashlib
import io
import json
import re
import unicodedata
import urllib.request
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
DATA_TX = ROOT / "data/texas"
TEC_ZIP_URL = "https://prd.tecprd.ethicsefile.com/public/cf/public/TEC_CF_CSV.zip"
OUT_GZ = DATA_TX / "tec-outside-spending-2021-2026-20261230.json.gz"
OUT_MANIFEST = DATA_TX / "tec-outside-spending-manifest-20261230.json"
USER_AGENT = "VotePredict-Texas-Stage1-Collector/1.0 (+https://github.com/killjoy00/votepredict)"


def norm_text(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = re.sub(r"[^a-z0-9\s]", " ", s.lower())
    return re.sub(r"\s+", " ", s).strip()


def parse_ymd(raw: str | None) -> str | None:
    s = (raw or "").strip()
    if len(s) == 8 and s.isdigit():
        return f"{s[:4]}-{s[4:6]}-{s[6:8]}"
    return None


def parse_amount(raw: str | None) -> float:
    try:
        return round(float((raw or "").strip() or 0.0), 2)
    except ValueError:
        return 0.0


def load_target_legislators() -> tuple[dict[str, dict[str, Any]], dict[str, str], dict[tuple[str, int], list[dict[str, Any]]], list[dict[str, Any]]]:
    fin = json.loads((DATA_TX / "tec-campaign-finance-2021-2026-20261225.json").read_text(encoding="utf-8"))
    cw = json.loads((DATA_TX / "identity-crosswalk-20261225.json").read_text(encoding="utf-8"))
    cw_by_lrl = {m["lrlMemberId"]: m for m in cw["members"]}

    members_by_key: dict[str, dict[str, Any]] = {}
    filer_to_key: dict[str, str] = {}
    by_office_dist: dict[tuple[str, int], list[dict[str, Any]]] = defaultdict(list)
    all_targets: list[dict[str, Any]] = []

    for m in fin["members"]:
        lrl_id = m.get("lrlMemberId")
        seat_id = m.get("seatId90R")
        key = seat_id or f"tx-lrl:{lrl_id}"
        name = m.get("name") or (cw_by_lrl[lrl_id]["fullName"] if lrl_id in cw_by_lrl else "")
        parts = norm_text(name).split()
        # Strip suffixes jr/sr/ii/iii/iv
        clean_parts = [p for p in parts if p not in ("jr", "sr", "ii", "iii", "iv", "md", "dr")]
        first = clean_parts[0] if clean_parts else ""
        last = clean_parts[-1] if clean_parts else ""

        chamber = m.get("chamber")
        district = m.get("district")
        if not chamber and seat_id:
            chamber = "house" if seat_id.startswith("TX-H-") else "senate"
        if not district and seat_id:
            district = int(seat_id.split("-")[-1])

        existing_spacs = sorted(
            str(f["filerIdent"]).zfill(8)
            for f in (m.get("tecFilers") or [])
            if f.get("filerTypeCd") in ("SPAC", "SCPC", "JSPC")
        )
        coh_filers = sorted(
            str(f["filerIdent"]).zfill(8)
            for f in (m.get("tecFilers") or [])
            if f.get("filerTypeCd") not in ("SPAC", "SCPC", "JSPC")
        )

        rec = {
            "memberKey": key,
            "seatId90R": seat_id,
            "lrlMemberId": lrl_id,
            "name": name,
            "chamber": chamber,
            "district": district,
            "party": m.get("party"),
            "firstNorm": first,
            "lastNorm": last,
            "fullNorm": norm_text(name),
            "cohFilers": coh_filers,
            "existingSupportingSpacs": existing_spacs,
        }
        members_by_key[key] = rec
        all_targets.append(rec)

        for f in (m.get("tecFilers") or []):
            fid = str(f["filerIdent"]).strip().zfill(8)
            if fid:
                filer_to_key[fid] = key

        # Register both 90R seat and any historical 87R-89R chamber/district from crosswalk
        dist_pairs = set()
        if chamber and district:
            oc = "STATEREP" if str(chamber).lower().startswith("h") else "STATESEN"
            dist_pairs.add((oc, int(district)))
        if lrl_id in cw_by_lrl:
            for sinfo in (cw_by_lrl[lrl_id].get("sessionSeats") or {}).values():
                if sinfo.get("chamber") and sinfo.get("district"):
                    oc = "STATEREP" if sinfo["chamber"] == "house" else "STATESEN"
                    dist_pairs.add((oc, int(sinfo["district"])))
        for pair in dist_pairs:
            by_office_dist[pair].append(rec)

    return members_by_key, filer_to_key, by_office_dist, all_targets


def match_purpose_member(
    row: dict[str, str],
    by_office_dist: dict[tuple[str, int], list[dict[str, Any]]],
    by_last_office: dict[tuple[str, str], list[dict[str, Any]]],
) -> dict[str, Any] | None:
    """Strictly match a purpose.csv STATEREP/STATESEN row to one target legislator or return None."""
    oc = (row.get("activitySeekOfficeCd") or row.get("activityHoldOfficeCd") or "").strip().upper()
    if oc not in ("STATEREP", "STATESEN"):
        return None
    dist_raw = (row.get("activitySeekOfficeDistrict") or row.get("activityHoldOfficeDistrict") or "").strip()
    dist_m = re.search(r"\d+", dist_raw)
    dist = int(dist_m.group(0)) if dist_m else None
    raw_name = (row.get("commActivityName") or row.get("subjectDescr") or "").strip()
    n = norm_text(raw_name)
    if not n or len(n) < 3:
        return None
    toks = set(n.split())

    # 1. Preferred: exact office + district + surname (plus first-name disambiguation if >1 share surname)
    if dist is not None and (oc, dist) in by_office_dist:
        cands = [m for m in by_office_dist[(oc, dist)] if m["lastNorm"] and m["lastNorm"] in toks]
        if len(cands) == 1:
            # Verify first name does not actively contradict if multiple words present
            c = cands[0]
            if len(toks) == 1 or c["firstNorm"] in toks or c["firstNorm"][:3] in n:
                return c
        elif len(cands) > 1:
            narrowed = [m for m in cands if m["firstNorm"] and m["firstNorm"] in toks]
            if len(narrowed) == 1:
                return narrowed[0]
        return None

    # 2. Fallback when district omitted on purpose row: require BOTH full first + last name uniquely matching one member in that office
    matched = []
    for tok in toks:
        for m in by_last_office.get((oc, tok), []):
            if m["firstNorm"] and len(m["firstNorm"]) >= 3 and m["firstNorm"] in toks:
                if m not in matched:
                    matched.append(m)
    if len(matched) == 1:
        return matched[0]
    return None


def infer_position_for_member(descr: str, member: dict[str, Any]) -> str:
    d = norm_text(descr)
    last = re.escape(member["lastNorm"])
    first = re.escape(member["firstNorm"])
    name_pat = rf"(?:{first}\s+(?:[a-z]+\s+)?)?{last}"
    # Check phrase immediately preceding the matched legislator's name first (handles "opposing X and supporting Y")
    if re.search(rf"\b(?:oppos(?:e|ing|ition)|against|anti|defeat)\s+(?:to\s+)?(?:rep\s+|sen\s+|representative\s+|senator\s+)?{name_pat}\b", d):
        return "OPPOSE"
    if re.search(rf"\b(?:support(?:ing|s)?|pro|elect|re\s*elect|endorse)\s+(?:of\s+)?(?:rep\s+|sen\s+|representative\s+|senator\s+)?{name_pat}\b", d):
        return "SUPPORT"
    has_opp = bool(re.search(r"\b(?:oppos(?:e|ing|ition)|against|anti|defeat)\b", d))
    has_sup = bool(re.search(r"\b(?:support(?:ing|s)?|pro|elect|re\s*elect|endorse)\b", d))
    if has_opp and not has_sup:
        return "OPPOSE"
    if has_sup and not has_opp:
        return "SUPPORT"
    return "UNSPECIFIED"


def is_direct_contribution_descr(descr: str, form_cd: str) -> bool:
    if form_cd == "DCE":
        return False
    d = (descr or "").lower()
    if re.search(r"\b(?:direct\s+mail|radio|tv|television|media|digital|social\s+media|texting|voter\s+calls|canvass|yard\s+sign|billboard|advertising|mailer|ie-|dce:)\b", d):
        return False
    return bool(re.search(r"\b(?:contribution|donation|campaign\s+contrib)\b", d))


def match_single_legislator_in_text(
    text: str,
    full_name_patterns: list[tuple[re.Pattern[str], dict[str, Any]]],
) -> dict[str, Any] | None:
    """Match an expenditure description ONLY if it names exactly ONE target legislator by full name."""
    norm = " " + norm_text(text) + " "
    if len(norm) < 8:
        return None
    hits = []
    seen_keys = set()
    for pat, m in full_name_patterns:
        if pat.search(norm) and m["memberKey"] not in seen_keys:
            seen_keys.add(m["memberKey"])
            hits.append(m)
            if len(hits) > 1:
                return None  # Multi-candidate expenditure -> hold rather than split/guess
    return hits[0] if len(hits) == 1 else None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--zip-path", type=Path, help="Path to cached TEC_CF_CSV.zip (downloads if omitted)")
    ap.add_argument("--output-gz", type=Path, default=OUT_GZ)
    ap.add_argument("--output-manifest", type=Path, default=OUT_MANIFEST)
    args = ap.parse_args()

    zip_path = args.zip_path or Path("/tmp/TEC_CF_CSV.zip")
    if not zip_path.exists():
        print(f"Downloading {TEC_ZIP_URL} to {zip_path}...", flush=True)
        req = urllib.request.Request(TEC_ZIP_URL, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=240) as resp, zip_path.open("wb") as f:
            while chunk := resp.read(1024 * 1024):
                f.write(chunk)

    print("Computing archive SHA-256...", flush=True)
    h = hashlib.sha256()
    with zip_path.open("rb") as f:
        while chunk := f.read(4 * 1024 * 1024):
            h.update(chunk)
    archive_sha256 = h.hexdigest()
    archive_bytes = zip_path.stat().st_size
    collected_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    members_by_key, filer_to_key, by_office_dist, all_targets = load_target_legislators()
    by_last_office: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for (oc, _dist), ms in by_office_dist.items():
        for m in ms:
            if m["lastNorm"] and m not in by_last_office[(oc, m["lastNorm"])]:
                by_last_office[(oc, m["lastNorm"])].append(m)

    # Full-name regexes for strict single-candidate matching in DCE/expn_t descriptions
    full_name_patterns: list[tuple[re.Pattern[str], dict[str, Any]]] = []
    for m in all_targets:
        if len(m["firstNorm"]) >= 3 and len(m["lastNorm"]) >= 3:
            pat = re.compile(rf"\b{re.escape(m['firstNorm'])}\s+(?:[a-z]+\s+)?{re.escape(m['lastNorm'])}\b")
            full_name_patterns.append((pat, m))

    with zipfile.ZipFile(zip_path) as zf:
        # 1. Parse spacs.csv
        spac_all_cands: dict[str, set[str]] = defaultdict(set)
        spac_links_by_spac: dict[str, list[dict[str, Any]]] = defaultdict(list)
        with zf.open("spacs.csv") as f:
            for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8", errors="replace")):
                sfid = str(row.get("spacFilerIdent", "")).strip().zfill(8)
                cfid = str(row.get("candidateFilerIdent", "")).strip().zfill(8)
                if sfid and cfid:
                    spac_all_cands[sfid].add(cfid)
                if cfid in filer_to_key:
                    m = members_by_key[filer_to_key[cfid]]
                    spac_links_by_spac[sfid].append({
                        "spacFilerIdent": sfid,
                        "spacFilerName": (row.get("spacFilerName") or "").strip(),
                        "spacFilerTypeCd": (row.get("spacFilerTypeCd") or "").strip(),
                        "spacCommitteeStatusCd": (row.get("spacCommitteeStatusCd") or "").strip(),
                        "position": (row.get("spacPositionCd") or "UNKNOWN").strip().upper(),
                        "candidateFilerIdent": cfid,
                        "memberKey": m["memberKey"],
                        "seatId90R": m["seatId90R"],
                        "lrlMemberId": m["lrlMemberId"],
                        "memberName": m["name"],
                        "alreadyCountedInCandidateFinance": sfid in m["existingSupportingSpacs"],
                    })

        # 2. Parse cover.csv for active 2021-2026 reports (excluding infoOnlyFlag == 'Y')
        # Track: (a) DCE reports, (b) target-linked SPAC reports, (c) report metadata for purpose.csv
        active_reports: dict[str, dict[str, Any]] = {}
        dce_rids: set[str] = set()
        spac_rids: set[str] = set()
        spac_report_totals: dict[str, dict[str, Any]] = defaultdict(lambda: {
            "activeReportCount": 0, "totalExpenditures": 0.0, "totalContributions": 0.0,
            "earliestReceivedOn": None, "latestReceivedOn": None, "reportIds": [],
        })
        with zf.open("cover.csv") as f:
            for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8", errors="replace")):
                if row.get("infoOnlyFlag") == "Y":
                    continue
                rec_dt = (row.get("receivedDt") or "").strip()
                if not ("2021" <= rec_dt[:4] <= "2026"):
                    continue
                rid = (row.get("reportInfoIdent") or "").strip()
                fid = str(row.get("filerIdent", "")).strip().zfill(8)
                ft = (row.get("filerTypeCd") or "").strip()
                form_cd = (row.get("formTypeCd") or "").strip()
                rec_iso = parse_ymd(rec_dt)
                tot_exp = parse_amount(row.get("totalExpendAmount"))
                tot_con = parse_amount(row.get("totalContribAmount"))

                if ft in ("GPAC", "MPAC", "SPAC", "CEC", "JSPC", "DCE") or form_cd == "DCE":
                    active_reports[rid] = {
                        "reportInfoIdent": rid,
                        "filerIdent": fid,
                        "filerTypeCd": ft,
                        "formTypeCd": form_cd,
                        "filerName": (row.get("filerName") or "").strip(),
                        "receivedOn": rec_iso,
                        "periodStartOn": parse_ymd(row.get("periodStartDt")),
                        "periodEndOn": parse_ymd(row.get("periodEndDt")),
                        "totalExpendAmount": tot_exp,
                    }
                if ft == "DCE" or form_cd == "DCE":
                    dce_rids.add(rid)
                if fid in spac_links_by_spac:
                    spac_rids.add(rid)
                    agg = spac_report_totals[fid]
                    agg["activeReportCount"] += 1
                    agg["totalExpenditures"] = round(agg["totalExpenditures"] + tot_exp, 2)
                    agg["totalContributions"] = round(agg["totalContributions"] + tot_con, 2)
                    agg["reportIds"].append(rid)
                    if rec_iso:
                        if agg["earliestReceivedOn"] is None or rec_iso < agg["earliestReceivedOn"]:
                            agg["earliestReceivedOn"] = rec_iso
                        if agg["latestReceivedOn"] is None or rec_iso > agg["latestReceivedOn"]:
                            agg["latestReceivedOn"] = rec_iso

        # 3. Parse notices.csv (Cover Sheet 2 active 2021-26 notices filed by target legislators)
        notices_records: list[dict[str, Any]] = []
        with zf.open("notices.csv") as f:
            for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8", errors="replace")):
                if row.get("infoOnlyFlag") == "Y":
                    continue
                rec_dt = (row.get("receivedDt") or "").strip()
                if not ("2021" <= rec_dt[:4] <= "2026"):
                    continue
                fid = str(row.get("filerIdent", "")).strip().zfill(8)
                if fid not in filer_to_key:
                    continue
                m = members_by_key[filer_to_key[fid]]
                kind = (row.get("notifierCommactPersentKindCd") or "").strip().upper()
                pos = "OPPOSE" if "OPPOSE" in kind else ("SUPPORT" if "SUPPORT" in kind else ("ASSIST" if "ASSIST" in kind else "UNSPECIFIED"))
                notifier = (
                    (row.get("notifierNameOrganization") or "").strip()
                    or " ".join(x for x in ((row.get("notifierNameFirst") or "").strip(), (row.get("notifierNameLast") or "").strip()) if x)
                )
                notices_records.append({
                    "recordKey": f"tx:tec-notice:{row.get('reportInfoIdent','').strip()}:{row.get('committeeActivityId','').strip()}",
                    "reportInfoIdent": (row.get("reportInfoIdent") or "").strip(),
                    "committeeActivityId": (row.get("committeeActivityId") or "").strip(),
                    "receivedOn": parse_ymd(rec_dt),
                    "candidateFilerIdent": fid,
                    "memberKey": m["memberKey"],
                    "seatId90R": m["seatId90R"],
                    "lrlMemberId": m["lrlMemberId"],
                    "memberName": m["name"],
                    "noticeKind": kind,
                    "position": pos,
                    "notifierName": notifier,
                })

        # 4. Parse purpose.csv (Cover Sheet 3 active 2021-26 PAC support/oppose/assist declarations)
        purpose_records: list[dict[str, Any]] = []
        purpose_unmatched_leg = 0
        # Also count how many distinct candidates appear per reportInfoIdent so we know single-candidate PAC reports
        purpose_report_cand_count: Counter[str] = Counter()
        temp_purpose: list[tuple[dict[str, Any], dict[str, str]]] = []
        with zf.open("purpose.csv") as f:
            for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8", errors="replace")):
                if row.get("infoOnlyFlag") == "Y":
                    continue
                rec_dt = (row.get("receivedDt") or "").strip()
                if not ("2021" <= rec_dt[:4] <= "2026"):
                    continue
                rid = (row.get("reportInfoIdent") or "").strip()
                purpose_report_cand_count[rid] += 1
                oc = (row.get("activitySeekOfficeCd") or row.get("activityHoldOfficeCd") or "").strip().upper()
                if oc not in ("STATEREP", "STATESEN"):
                    continue
                matched = match_purpose_member(row, by_office_dist, by_last_office)
                if not matched:
                    purpose_unmatched_leg += 1
                    continue
                temp_purpose.append((matched, row))

        for m, row in temp_purpose:
            rid = (row.get("reportInfoIdent") or "").strip()
            rep = active_reports.get(rid)
            single_cand = purpose_report_cand_count[rid] == 1
            purpose_records.append({
                "recordKey": f"tx:tec-purpose:{rid}:{row.get('committeeActivityId','').strip()}",
                "reportInfoIdent": rid,
                "committeeActivityId": (row.get("committeeActivityId") or "").strip(),
                "receivedOn": parse_ymd(row.get("receivedDt")),
                "pacFilerIdent": str(row.get("filerIdent", "")).strip().zfill(8),
                "pacFilerTypeCd": (row.get("filerTypeCd") or "").strip(),
                "pacFilerName": (row.get("filerName") or "").strip(),
                "position": (row.get("subjectPositionCd") or "UNSPECIFIED").strip().upper(),
                "officeCd": (row.get("activitySeekOfficeCd") or row.get("activityHoldOfficeCd") or "").strip().upper(),
                "district": (row.get("activitySeekOfficeDistrict") or row.get("activityHoldOfficeDistrict") or "").strip() or None,
                "reportedTargetName": (row.get("commActivityName") or "").strip(),
                "memberKey": m["memberKey"],
                "seatId90R": m["seatId90R"],
                "lrlMemberId": m["lrlMemberId"],
                "memberName": m["name"],
                "singleCandidateReport": single_cand,
                "reportTotalExpendAmount": rep["totalExpendAmount"] if rep else None,
            })

        # 5. Scan expend_*.csv + expn_t.csv for:
        #    (a) target-linked SPAC itemized totals
        #    (b) active 2021-26 DCE itemized expenditures matching a single target legislator
        #    (c) active 2021-26 expn_t.csv daily pre-election expenditures matching a single target legislator
        spac_itemized: dict[str, float] = defaultdict(float)
        spac_itemized_cnt: Counter[str] = Counter()
        direct_expenditures: list[dict[str, Any]] = []
        dce_total_active_rows = 0
        dce_total_active_dollars = 0.0
        dce_unmatched_or_nonleg = 0
        expnt_total_active_rows = 0
        expnt_total_active_dollars = 0.0

        exp_files = sorted(n for n in zf.namelist() if (n.startswith("expend_") and n.endswith(".csv")) or n == "expn_t.csv")
        for fn in exp_files:
            is_expnt = fn == "expn_t.csv"
            with zf.open(fn) as f:
                for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8", errors="replace")):
                    if row.get("infoOnlyFlag") == "Y":
                        continue
                    rec_dt = (row.get("receivedDt") or "").strip()
                    if not ("2021" <= rec_dt[:4] <= "2026"):
                        continue
                    rid = (row.get("reportInfoIdent") or "").strip()
                    fid = str(row.get("filerIdent", "")).strip().zfill(8)
                    amt = parse_amount(row.get("expendAmount"))

                    if rid in spac_rids:
                        spac_itemized[fid] = round(spac_itemized[fid] + amt, 2)
                        spac_itemized_cnt[fid] += 1

                    is_dce = rid in dce_rids or row.get("filerTypeCd") == "DCE" or row.get("formTypeCd") == "DCE"
                    if is_dce:
                        dce_total_active_rows += 1
                        dce_total_active_dollars = round(dce_total_active_dollars + amt, 2)
                    if is_expnt:
                        expnt_total_active_rows += 1
                        expnt_total_active_dollars = round(expnt_total_active_dollars + amt, 2)

                    if is_dce or is_expnt:
                        descr = (row.get("expendDescr") or "").strip()
                        payee_org = (row.get("payeeNameOrganization") or "").strip()
                        combined_text = f"{descr} {payee_org}"
                        matched_m = match_single_legislator_in_text(combined_text, full_name_patterns)
                        if matched_m:
                            direct_expenditures.append({
                                "recordKey": f"tx:tec-direct-exp:{fn[:-4]}:{row.get('expendInfoId','').strip()}",
                                "sourceTable": fn,
                                "reportInfoIdent": rid,
                                "expendInfoId": (row.get("expendInfoId") or "").strip(),
                                "receivedOn": parse_ymd(rec_dt),
                                "expendOn": parse_ymd(row.get("expendDt")),
                                "filerIdent": fid,
                                "filerTypeCd": (row.get("filerTypeCd") or "").strip(),
                                "formTypeCd": (row.get("formTypeCd") or "").strip(),
                                "filerName": (row.get("filerName") or "").strip(),
                                "amount": amt,
                                "position": infer_position_for_member(descr, matched_m),
                                "isDirectContribution": is_direct_contribution_descr(descr, (row.get("formTypeCd") or "").strip()),
                                "expendDescr": descr[:300],
                                "payeeName": payee_org or " ".join(x for x in ((row.get("payeeNameFirst") or "").strip(), (row.get("payeeNameLast") or "").strip()) if x),
                                "memberKey": matched_m["memberKey"],
                                "seatId90R": matched_m["seatId90R"],
                                "lrlMemberId": matched_m["lrlMemberId"],
                                "memberName": matched_m["name"],
                            })
                        elif is_dce:
                            dce_unmatched_or_nonleg += 1

    # Assemble SPAC records with single-candidate vs multi-candidate flag and exact dollar reconciliation
    spac_records: list[dict[str, Any]] = []
    for sfid, links in sorted(spac_links_by_spac.items()):
        single_cand = len(spac_all_cands[sfid]) == 1
        agg = spac_report_totals[sfid]
        for link in links:
            spac_records.append({
                **link,
                "singleCandidateSpac": single_cand,
                "totalLinkedCandidatesInTec": len(spac_all_cands[sfid]),
                "activeReportCount2021To2026": agg["activeReportCount"],
                "coverTotalExpenditures2021To2026": agg["totalExpenditures"],
                "itemizedExpenditures2021To2026": round(spac_itemized.get(sfid, 0.0), 2),
                "itemizedExpenditureCount2021To2026": spac_itemized_cnt.get(sfid, 0),
                "coverTotalContributions2021To2026": agg["totalContributions"],
                "earliestReceivedOn": agg["earliestReceivedOn"],
                "latestReceivedOn": agg["latestReceivedOn"],
            })

    # Build per-member rollup (strictly separating single-candidate SPAC dollars, direct expenditure dollars, notices, and PAC purpose declarations)
    by_member: dict[str, dict[str, Any]] = {}
    for key, m in sorted(members_by_key.items()):
        by_member[key] = {
            "memberKey": key,
            "seatId90R": m["seatId90R"],
            "lrlMemberId": m["lrlMemberId"],
            "name": m["name"],
            "chamber": m["chamber"],
            "district": m["district"],
            "party": m["party"],
            "evidenceSemantics": "campaign_finance_context_not_legislator_stance",
            "supportingSpacCount": 0,
            "opposingSpacCount": 0,
            "singleCandidateSpacSupportExpenditures": 0.0,
            "singleCandidateSpacOpposeExpenditures": 0.0,
            "directExpenditureSupportCount": 0,
            "directExpenditureSupportDollars": 0.0,
            "directExpenditureOpposeCount": 0,
            "directExpenditureOpposeDollars": 0.0,
            "directExpenditureUnspecifiedCount": 0,
            "directExpenditureUnspecifiedDollars": 0.0,
            "candidateNoticesCount": 0,
            "pacPurposeSupportDeclarations": 0,
            "pacPurposeOpposeDeclarations": 0,
            "pacPurposeAssistDeclarations": 0,
            "distinctSupportingPacs": set(),
            "distinctOpposingPacs": set(),
        }

    for s in spac_records:
        bm = by_member[s["memberKey"]]
        if s["position"] == "SUPPORT":
            bm["supportingSpacCount"] += 1
            bm["distinctSupportingPacs"].add(s["spacFilerIdent"])
            if s["singleCandidateSpac"]:
                bm["singleCandidateSpacSupportExpenditures"] = round(
                    bm["singleCandidateSpacSupportExpenditures"] + s["itemizedExpenditures2021To2026"], 2
                )
        elif s["position"] == "OPPOSE":
            bm["opposingSpacCount"] += 1
            bm["distinctOpposingPacs"].add(s["spacFilerIdent"])
            if s["singleCandidateSpac"]:
                bm["singleCandidateSpacOpposeExpenditures"] = round(
                    bm["singleCandidateSpacOpposeExpenditures"] + s["itemizedExpenditures2021To2026"], 2
                )

    for n in notices_records:
        by_member[n["memberKey"]]["candidateNoticesCount"] += 1

    for p in purpose_records:
        bm = by_member[p["memberKey"]]
        if p["position"] == "SUPPORT":
            bm["pacPurposeSupportDeclarations"] += 1
            bm["distinctSupportingPacs"].add(p["pacFilerIdent"])
        elif p["position"] == "OPPOSE":
            bm["pacPurposeOpposeDeclarations"] += 1
            bm["distinctOpposingPacs"].add(p["pacFilerIdent"])
        elif p["position"] == "ASSIST":
            bm["pacPurposeAssistDeclarations"] += 1

    for d in direct_expenditures:
        bm = by_member[d["memberKey"]]
        if d["position"] == "SUPPORT":
            bm["directExpenditureSupportCount"] += 1
            bm["directExpenditureSupportDollars"] = round(bm["directExpenditureSupportDollars"] + d["amount"], 2)
        elif d["position"] == "OPPOSE":
            bm["directExpenditureOpposeCount"] += 1
            bm["directExpenditureOpposeDollars"] = round(bm["directExpenditureOpposeDollars"] + d["amount"], 2)
        else:
            bm["directExpenditureUnspecifiedCount"] += 1
            bm["directExpenditureUnspecifiedDollars"] = round(bm["directExpenditureUnspecifiedDollars"] + d["amount"], 2)

    member_summaries = []
    for key, bm in sorted(by_member.items()):
        bm["distinctSupportingPacCount"] = len(bm.pop("distinctSupportingPacs"))
        bm["distinctOpposingPacCount"] = len(bm.pop("distinctOpposingPacs"))
        member_summaries.append(bm)

    # Sort detail lists deterministically
    notices_records.sort(key=lambda r: (r["receivedOn"] or "", r["recordKey"]))
    purpose_records.sort(key=lambda r: (r["receivedOn"] or "", r["recordKey"]))
    direct_expenditures.sort(key=lambda r: (r["receivedOn"] or "", r["recordKey"]))

    members_with_any = sum(
        1 for m in member_summaries
        if (m["supportingSpacCount"] + m["opposingSpacCount"] + m["candidateNoticesCount"]
            + m["pacPurposeSupportDeclarations"] + m["pacPurposeOpposeDeclarations"]
            + m["directExpenditureSupportCount"] + m["directExpenditureOpposeCount"]
            + m["directExpenditureUnspecifiedCount"]) > 0
    )
    seats90r_with_any = sum(
        1 for m in member_summaries
        if m["seatId90R"] and (
            m["supportingSpacCount"] + m["opposingSpacCount"] + m["candidateNoticesCount"]
            + m["pacPurposeSupportDeclarations"] + m["pacPurposeOpposeDeclarations"]
            + m["directExpenditureSupportCount"] + m["directExpenditureOpposeCount"]
            + m["directExpenditureUnspecifiedCount"]
        ) > 0
    )

    summary = {
        "targetLegislatorsChecked": len(member_summaries),
        "targetLegislatorsWithAnyOutsideActivity": members_with_any,
        "seats90RWithAnyOutsideActivity": seats90r_with_any,
        "spacLinksMatched": len(spac_records),
        "singleCandidateSpacLinks": sum(1 for s in spac_records if s["singleCandidateSpac"]),
        "opposingSpacLinks": sum(1 for s in spac_records if s["position"] == "OPPOSE"),
        "singleCandidateSpacSupportItemizedDollars": round(
            sum(s["itemizedExpenditures2021To2026"] for s in spac_records if s["singleCandidateSpac"] and s["position"] == "SUPPORT"), 2
        ),
        "singleCandidateSpacOpposeItemizedDollars": round(
            sum(s["itemizedExpenditures2021To2026"] for s in spac_records if s["singleCandidateSpac"] and s["position"] == "OPPOSE"), 2
        ),
        "candidateNoticesMatched": len(notices_records),
        "distinctLegislatorsWithNotices": len({n["memberKey"] for n in notices_records}),
        "pacPurposeDeclarationsMatched": len(purpose_records),
        "pacPurposeSupportMatched": sum(1 for p in purpose_records if p["position"] == "SUPPORT"),
        "pacPurposeOpposeMatched": sum(1 for p in purpose_records if p["position"] == "OPPOSE"),
        "pacPurposeAssistMatched": sum(1 for p in purpose_records if p["position"] == "ASSIST"),
        "pacPurposeUnmatchedLegislativeHeld": purpose_unmatched_leg,
        "directExpendituresMatched": len(direct_expenditures),
        "directExpendituresMatchedDollars": round(sum(d["amount"] for d in direct_expenditures), 2),
        "directExpendituresSupportDollars": round(sum(d["amount"] for d in direct_expenditures if d["position"] == "SUPPORT"), 2),
        "directExpendituresOpposeDollars": round(sum(d["amount"] for d in direct_expenditures if d["position"] == "OPPOSE"), 2),
        "archiveTotalActiveDceRows2021To2026": dce_total_active_rows,
        "archiveTotalActiveDceDollars2021To2026": dce_total_active_dollars,
        "archiveDceUnmatchedOrNonLegislativeHeld": dce_unmatched_or_nonleg,
        "archiveTotalActiveDailyExpnRows2021To2026": expnt_total_active_rows,
        "archiveTotalActiveDailyExpnDollars2021To2026": expnt_total_active_dollars,
    }

    payload = {
        "schemaVersion": "texas-stage1-tec-outside-spending-v1",
        "jurisdiction": "us-tx",
        "cycles": ["2021-2022", "2023-2024", "2025-2026"],
        "collectedAtUtc": collected_at,
        "stage": "stage_1_evidence_collection",
        "evidenceSemantics": "campaign_finance_context_never_legislator_stance",
        "source": {
            "url": TEC_ZIP_URL,
            "archiveSha256": archive_sha256,
            "archiveBytes": archive_bytes,
            "tables": ["spacs.csv", "cover.csv", "notices.csv", "purpose.csv", "expn_t.csv", "expend_01..14.csv"],
            "supersededReportsExcluded": True,
        },
        "summary": summary,
        "memberSummaries": member_summaries,
        "spacLinks": spac_records,
        "candidateNotices": notices_records,
        "pacPurposeDeclarations": purpose_records,
        "directExpenditures": direct_expenditures,
    }

    raw_gz = gzip.compress(json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), mtime=0)
    args.output_gz.write_bytes(raw_gz)
    manifest = {
        "schemaVersion": "texas-stage1-tec-outside-spending-manifest-v1",
        "jurisdiction": "us-tx",
        "cycles": ["2021-2022", "2023-2024", "2025-2026"],
        "collectedAtUtc": collected_at,
        "stage": "stage_1_evidence_collection",
        "source": payload["source"],
        "shard": {
            "file": str(args.output_gz.relative_to(ROOT)),
            "sha256": hashlib.sha256(raw_gz).hexdigest(),
            "bytes": len(raw_gz),
        },
        "summary": summary,
    }
    args.output_manifest.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print("DONE TX outside spending:", json.dumps(summary, indent=2))
    print(f"Shard size: {len(raw_gz):,} bytes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
