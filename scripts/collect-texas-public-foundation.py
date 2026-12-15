#!/usr/bin/env python3
"""Bounded, keyless Texas public-source discovery. Never writes a database.

The first run collects originals, a provisional canvass extraction and schema
samples. It is not a production importer or a historical vote labeler.
"""
import argparse
import collections
import datetime as dt
import ftplib
import hashlib
import json
import pathlib
import re
import subprocess
import urllib.request
import xml.etree.ElementTree as ET

CANVASS = "https://www.sos.texas.gov/sites/default/files/form-library/documents/governor-statement-of-canvass-nov-3-2026-general-elec.pdf"
FTP_HOST = "ftp.legis.state.tx.us"
SESSIONS = ("87r", "88r", "89r")
MIB = 1024 * 1024
MAX_TOTAL = 128 * MIB
SEED = pathlib.Path("data/texas/2027-opening-roster-seed-20261214.json")
DENOMINATORS = pathlib.Path("data/texas/historical-regular-session-denominators.json")
RACE = re.compile(r"^\s*STATE\s+(SENATOR|REPRESENTATIVE),?\s+DISTRICT\s+(\d+)\b", re.I)
CANDIDATE = re.compile(r"^\s*(.+?)\s{2,}(REP|DEM|LIB|GRE|IND|WRI|OTH|UNA)\s+([\d,]+)\s+[\d.]+\s*%\s*$", re.I)
TOTAL = re.compile(r"^\s*Total\s+([\d,]+)\s*$", re.I)
OTHER_OFFICE = re.compile(r"^\s*(?:U\.\s*S\.|JUSTICE,|JUDGE,|DISTRICT JUDGE|CHIEF JUSTICE|MEMBER,|COUNTY|RAILROAD|GOVERNOR|ATTORNEY GENERAL|LIEUTENANT GOVERNOR)\b", re.I)
BILL_XML = re.compile(r"^(HB|SB)\s*0*(\d+)\.xml$", re.I)
BILL_GROUP = re.compile(r"^(HB|SB)(\d{5})_\1(\d{5})$", re.I)
NAME_CONTINUATION = re.compile(r"^[A-Z][A-Z .\-\'()\"]{0,47}$")
HTTP_SOURCES = {
    "canvass": CANVASS,
    "senate-directory": "https://senate.texas.gov/members.php?lang=en",
    "lrl-bill-statistics": "https://www.lrl.texas.gov/sessions/billStatistics.cfm",
    "lrl-journal-index": "https://www.lrl.texas.gov/Collections/journals.cfm",
    "89r-house-journal-index": "https://journals.house.texas.gov/home",
    "89r-senate-journal-index": "https://journals.senate.texas.gov/home",
}
for legislature in (87, 88, 89):
    HTTP_SOURCES[f"{legislature}r-lrl-membership"] = (
        "https://www.lrl.texas.gov/legeLeaders/members/partyListSession.cfm"
        f"?leg={legislature}"
    )
for legislature in (87, 88):
    for chamber in ("H", "S"):
        HTTP_SOURCES[f"{legislature}r-{chamber}-journal-index"] = (
            "https://www.lrl.texas.gov/Collections/journaldetail.cfm"
            f"?chamber={chamber}&legSession={legislature}-0"
        )


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat()


def normalized_name(name):
    return re.sub(r"\s+", " ", re.sub(r"\s*\(I\)\s*$", "", name, flags=re.I)).strip().upper()


def parse_canvass(layout):
    """Parse only explicit district headers, complete rows and reconciled totals.
    Do not fill seats by elimination. Page numbers are one-based PDF locators.
    """
    races = {}
    current = None
    for page, body in enumerate(layout.split("\f"), 1):
        lines = body.splitlines()
        for i, line in enumerate(lines):
            header = RACE.match(line)
            if header:
                chamber = "senate" if header[1].upper() == "SENATOR" else "house"
                district = int(header[2])
                if not 1 <= district <= (31 if chamber == "senate" else 150):
                    raise ValueError("out-of-range legislative district")
                key = f"{chamber}:{district}"
                if key in races:
                    raise ValueError(f"duplicate district header: {key}")
                current = {"chamber": chamber, "district": district, "headerPage": page,
                           "candidates": [], "total": None, "sourceUrl": CANVASS}
                races[key] = current
                continue
            if current is None:
                continue
            total = TOTAL.match(line)
            if total:
                current["total"] = int(total[1].replace(",", ""))
                current = None
                continue
            if OTHER_OFFICE.match(line):
                current = None
                continue
            candidate = CANDIDATE.match(line)
            if candidate:
                raw_name = candidate[1]
                # PDF continuation is flush-left, immediately after the vote row.
                # A column-aligned total or new district header cannot match.
                if i + 1 < len(lines) and NAME_CONTINUATION.fullmatch(lines[i + 1]):
                    continuation = lines[i + 1]
                    if not RACE.match(continuation) and not OTHER_OFFICE.match(continuation) and continuation not in ("TOTAL", "PAGE"):
                        raw_name += " " + continuation
                current["candidates"].append({
                    "sourceName": normalized_name(raw_name),
                    "party": candidate[2].upper(),
                    "votes": int(candidate[3].replace(",", "")),
                    "pdfPage": page,
                })
    for race in races.values():
        cs = sorted(race["candidates"], key=lambda c: c["votes"], reverse=True)
        unique = len({(c["sourceName"], c["party"]) for c in cs}) == len(cs)
        valid = (bool(cs) and unique and race["total"] is not None
                 and sum(c["votes"] for c in cs) == race["total"]
                 and cs[0]["votes"] > 0
                 and (len(cs) == 1 or cs[0]["votes"] > cs[1]["votes"]))
        race["extractionStatus"] = "reconciled_unreviewed" if valid else "unresolved_layout_or_total"
        race["leader"] = cs[0] if valid else None
    return races


def reconcile_seed(seed, races, source_sha):
    result = []
    anchor_failures = []
    for original in seed["seats"]:
        seat = dict(original)
        key = f"{seat['chamber']}:{seat['district']}"
        race = races.get(key)
        leader = race["leader"] if race else None
        if seat["status"] == "canvass_leader" or (seat["status"] == "recount_hold" and seat.get("sourceName")):
            if (not leader or normalized_name(seat["sourceName"]) != leader["sourceName"]
                    or seat["votes"] != leader["votes"] or seat["raceTotal"] != race["total"]
                    or seat["party"] != leader["party"]):
                anchor_failures.append(key)
        if race:
            seat["canvassExtraction"] = {"sourceSha256": source_sha, "race": race}
        # Never overwrite independently transcribed anchors, carryover candidates
        # or the explicit recount hold. Extracted names are review candidates.
        if seat["status"] == "unresolved" and leader:
            seat["status"] = "extracted_candidate_unreviewed"
            seat["sourceName"] = leader["sourceName"]
            seat["party"] = leader["party"]
            seat["sourceUrl"] = CANVASS
            seat["sourcePdfPage"] = leader["pdfPage"]
            seat["votes"] = leader["votes"]
            seat["raceTotal"] = race["total"]
            seat["note"] = "Machine-extracted candidate; independent layout, identity and qualification review pending."
        result.append(seat)
    # A failed anchor prevents publishing a machine-generated roster as usable.
    return {"schemaVersion": 1, "jurisdiction": "us-tx", "session": "90R",
            "retrievedAt": now(), "sourceSha256": source_sha, "anchorFailures": anchor_failures,
            "status": "review_only_anchor_mismatch" if anchor_failures else "review_only",
            "counts": dict(collections.Counter(x["status"] for x in result)),
            "seats": result}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Collector:
    def __init__(self, output):
        self.output = output
        self.originals = output / "originals"
        self.originals.mkdir(parents=True, exist_ok=False)
        self.receipts = []
        self.failures = []
        self.total_bytes = 0
        self.inventories = []

    def retain(self, label, source, data, suffix, details=None):
        if not data or self.total_bytes + len(data) > MAX_TOTAL:
            raise ValueError("empty body or total byte budget exceeded")
        sha = hashlib.sha256(data).hexdigest()
        p = self.originals / (sha + suffix)
        if not p.exists():
            p.write_bytes(data)
        elif p.read_bytes() != data:
            raise ValueError("content-address collision")
        self.total_bytes += len(data)
        receipt = {"label": label, "sourceUrl": source, "retrievedAt": now(),
                   "sha256": sha, "bytes": len(data), "path": str(p.relative_to(self.output)),
                   "details": details or {}}
        self.receipts.append(receipt)
        return receipt, p

    def fail(self, label, exc):
        # Source failures are unresolved work, not evidence of nonexistence.
        self.failures.append({"label": label, "error": str(exc)[:500]})

    def http(self, label, url):
        limit = 24 * MIB if label == "canvass" else 2 * MIB
        opener = urllib.request.build_opener(NoRedirect)
        req = urllib.request.Request(url, headers={"User-Agent": "VotePredict bounded public research"})
        with opener.open(req, timeout=20) as res:
            data = res.read(limit + 1)
            if len(data) > limit:
                raise ValueError("HTTP byte cap exceeded")
            if res.status != 200:
                raise ValueError(f"HTTP {res.status}")
            media = res.headers.get("Content-Type", "")
        if label == "canvass":
            if not data.startswith(b"%PDF-"):
                raise ValueError("not PDF bytes")
            return self.retain(label, url, data, ".pdf", {"mediaType": media})
        if not re.search(rb"<(?:html|!doctype)", data[:4096], re.I):
            raise ValueError("not an HTML document")
        return self.retain(label, url, data, ".html", {"mediaType": media})

    def ftp_file(self, ftp, label, path, limit, suffix):
        if not path.startswith("/bills/") or "\r" in path or "\n" in path or ".." in path.split("/"):
            raise ValueError("unexpected FTP path")
        data = bytearray()
        def receive(chunk):
            if len(data) + len(chunk) > limit or self.total_bytes + len(data) + len(chunk) > MAX_TOTAL:
                raise ValueError("FTP byte cap exceeded")
            data.extend(chunk)
        ftp.retrbinary("RETR " + path, receive)
        receipt, p = self.retain(label, "ftp://" + FTP_HOST + path, bytes(data), suffix)
        if suffix == ".xml":
            try:
                if re.search(rb"<!DOCTYPE|<!ENTITY", data, re.I):
                    raise ValueError("DTD/entity prohibited")
                root = ET.fromstring(data)
                receipt["details"]["xmlRoot"] = root.tag
                receipt["details"]["sampleTags"] = sorted({el.tag for el in root.iter()})[:80]
                receipt["details"]["xmlElements"] = sum(1 for _ in root.iter())
            except (ET.ParseError, ValueError) as exc:
                receipt["details"]["xmlReviewHold"] = str(exc)[:250]
        return receipt, p

    def names(self, ftp, path):
        entries = ftp.nlst(path)
        if len(entries) > 20000:
            raise ValueError("FTP listing count cap")
        return sorted({pathlib.PurePosixPath(item).name for item in entries if item.rstrip("/").split("/")[-1] not in ("", ".", "..")})

    def history(self, session):
        base = f"/bills/{session}"
        with ftplib.FTP(FTP_HOST, timeout=15) as ftp:
            ftp.login()
            try:
                self.ftp_file(ftp, f"{session}-history-index", base + "/billhistory/history.xml", 24 * MIB, ".xml")
            except Exception as exc:
                self.fail(f"{session}-history-index", exc)
        # history.xml is a change index, not the full filed-bill denominator.
        # Enumerate the officially published FTP directories, not public web pages.
        for chamber, prefix in (("house_bills", "HB"), ("senate_bills", "SB")):
            label = f"{session}-{prefix}"
            directory = base + "/billhistory/" + chamber
            records = {}
            groups = []
            expected = next(x[prefix] for x in json.loads(DENOMINATORS.read_text())["sessions"]
                            if x["session"].lower() == session)
            inventory = {"session": session.upper(), "chamber": prefix, "directory": "ftp://" + FTP_HOST + directory,
                         "expectedFiledBills": expected, "observedAt": now(), "groups": groups,
                         "records": [], "completeListing": False}
            self.inventories.append(inventory)
            try:
                with ftplib.FTP(FTP_HOST, timeout=15) as ftp:
                    ftp.login()
                    names = self.names(ftp, directory)
                    groups.extend(g for g in names if (m := BILL_GROUP.fullmatch(g)) and m[1].upper() == prefix)
                    if not groups or len(groups) > 80:
                        raise ValueError("unexpected group inventory: " + str(names[:12]))
                    for group in groups:
                        match = BILL_GROUP.fullmatch(group)
                        low, high = int(match[2]), int(match[3])
                        if not 1 <= low <= high <= 99999 or high - low > 100:
                            raise ValueError("invalid bill group " + group)
                        group_path = directory + "/" + group
                        for filename in self.names(ftp, group_path):
                            m = BILL_XML.fullmatch(filename)
                            if not m or m[1].upper() != prefix:
                                continue
                            number = int(m[2])
                            if not low <= number <= high or number in records:
                                raise ValueError("out-of-range or duplicate bill " + filename)
                            records[number] = {"bill": f"{prefix} {number}", "number": number,
                                               "group": group, "path": group_path + "/" + filename}
                        if len(records) > 10000:
                            raise ValueError("bill inventory cap exceeded")
                    inventory["completeListing"] = True
            except Exception as exc:
                self.fail(label + "-inventory", exc)
            finally:
                inventory["records"] = [records[n] for n in sorted(records)]
                inventory["listedCount"] = len(records)
                inventory["countDifference"] = len(records) - expected
            if not records:
                continue
            first = records[min(records)]
            try:
                with ftplib.FTP(FTP_HOST, timeout=15) as ftp:
                    ftp.login()
                    self.ftp_file(ftp, label + "-history-sample", first["path"], 2 * MIB, ".xml")
            except Exception as exc:
                self.fail(label + "-history-sample", exc)
            try:
                with ftplib.FTP(FTP_HOST, timeout=15) as ftp:
                    ftp.login()
                    text_dir = base + "/billtext/html/" + chamber + "/" + first["group"]
                    expected_name = f"{prefix}{first['number']:05d}I"
                    texts = self.names(ftp, text_dir)
                    found = next((f for f in texts if f.upper() in (expected_name + ".HTM", expected_name + ".HTML")), None)
                    if not found:
                        raise ValueError("introduced HTML not found; sample names " + str(texts[:8]))
                    self.ftp_file(ftp, label + "-introduced-text-sample", text_dir + "/" + found, 2 * MIB, ".html")
            except Exception as exc:
                self.fail(label + "-introduced-text-sample", exc)
        for name in ("housefiled.htm", "senatefiled.htm"):
            try:
                with ftplib.FTP(FTP_HOST, timeout=15) as ftp:
                    ftp.login()
                    self.ftp_file(ftp, f"{session}-{name}", base + "/reports/" + name, 8 * MIB, ".html")
            except Exception as exc:
                self.fail(f"{session}-{name}", exc)

    def write_manifest(self):
        (self.output / "history-inventory.json").write_text(json.dumps(self.inventories, indent=2) + "\n")
        summary = [{k: v for k, v in i.items() if k not in ("groups", "records")} for i in self.inventories]
        manifest = {"schemaVersion": 1, "scope": "bounded keyless discovery; no DB or model admission",
                    "completedAt": now(), "totalBytes": self.total_bytes,
                    "receipts": self.receipts, "unresolved": self.failures, "historyInventory": summary,
                    "historicalCoverageTargets": json.loads(DENOMINATORS.read_text())}
        (self.output / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
        print(json.dumps({"retained": len(self.receipts), "bytes": self.total_bytes,
                          "unresolved": self.failures, "inventory": summary}, ensure_ascii=False))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--output", type=pathlib.Path, required=True)
    args = ap.parse_args()
    collector = Collector(args.output)
    try:
        for label, url in HTTP_SOURCES.items():
            try:
                receipt, path = collector.http(label, url)
                if label == "canvass":
                    layout = subprocess.run(["pdftotext", "-layout", str(path), "-"],
                                            check=True, capture_output=True, timeout=60).stdout.decode("utf-8")
                    races = parse_canvass(layout)
                    roster = reconcile_seed(json.loads(SEED.read_text()), races, receipt["sha256"])
                    (args.output / "opening-roster-review.json").write_text(json.dumps(roster, indent=2, ensure_ascii=False) + "\n")
                    print(json.dumps({"rosterCounts": roster["counts"], "anchorFailures": roster["anchorFailures"],
                                      "districtHeaders": len(races)}))
            except Exception as exc:
                collector.fail(label, exc)
        for session in SESSIONS:
            try:
                collector.history(session)
            except Exception as exc:
                collector.fail(session, exc)
    finally:
        collector.write_manifest()


if __name__ == "__main__":
    main()
