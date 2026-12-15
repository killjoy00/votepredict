#!/usr/bin/env python3
"""Reconcile the official filed universe and capture bounded Texas bill originals.

Read-only public source work for #1804. No DB, no inferred vote labels. The
source-pinned plan is complete; each download tranche is explicitly partial.
"""
import argparse
import collections
import datetime as dt
import ftplib
import hashlib
import json
import pathlib
import re
import time
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from urllib.parse import parse_qs, unquote, urlsplit

HOST = "ftp.legis.state.tx.us"
PRIOR_RUN = 49415116106
PRIOR_ARTIFACT = 16819119623
MANIFEST_SHA = "b9871738454f8a8c039aa88a55a94e36cb83387487b0f038b62f99ffa1afb1b3"
INVENTORY_SHA = "608ee5adb8d73d765d89993e725894e42a57b6d1b9e113e897e348eaa1d1d788"
COUNTS = {("87R", "HB"): 4671, ("87R", "SB"): 2256, ("88R", "HB"): 5413,
          ("88R", "SB"): 2633, ("89R", "HB"): 5644, ("89R", "SB"): 3075}
EXTRA = ("88R", "SB", "SB15247")
MIB = 1024 * 1024
MAX_SHARD_BYTES = 384 * MIB
MAX_REQUESTS = 1000
PARSER_VERSION = "texas-filed-history-v3"
PLAN_SHA = "959075949d66bcc3e3e379e2254c8064ca6aa04d78763482ba7a1a862b2e71c3"

def sha(data):
    return hashlib.sha256(data).hexdigest()

def now():
    return dt.datetime.now(dt.timezone.utc).isoformat()

def dump(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

def clean(parts):
    return " ".join("".join(parts).split())

def read_prior(prior):
    raw = (prior / "manifest.json").read_bytes()
    raw_inv = (prior / "history-inventory.json").read_bytes()
    if sha(raw) != MANIFEST_SHA or sha(raw_inv) != INVENTORY_SHA:
        raise ValueError("pinned artifact metadata mismatch")
    manifest = json.loads(raw)
    receipts = {}
    for item in manifest["receipts"]:
        if not re.fullmatch(r"originals/[a-f0-9]{64}\.(xml|html|pdf)", item["path"]):
            raise ValueError("unexpected artifact path")
        data = (prior / item["path"]).read_bytes()
        if sha(data) != item["sha256"] or len(data) != item["bytes"] or item["label"] in receipts:
            raise ValueError("invalid prior receipt")
        receipts[item["label"]] = item
    if len(receipts) != 34 or sum(r["bytes"] for r in receipts.values()) != 25717225:
        raise ValueError("wrong prior receipt denominator")
    return receipts, json.loads(raw_inv)

class FiledReport(HTMLParser):
    """One explicit three-cell row per source label; preserve original links."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tables = []
        self.table = self.row = self.cell = None
        self.heading = []
        self.link = None

    def handle_starttag(self, tag, attrs):
        if tag == "table":
            if self.table is not None:
                raise ValueError("unexpected nested report table")
            self.table = []
            self.link = None
        elif tag == "tr" and self.table is not None:
            self.row = []
        elif tag == "td" and self.row is not None:
            self.cell = []
        elif tag == "a" and self.table is not None:
            if self.link is not None:
                raise ValueError("duplicate bill link")
            self.link = dict(attrs).get("href")
    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)
    def handle_data(self, data):
        if self.cell is not None:
            self.cell.append(data)
        elif not self.tables and self.table is None:
            self.heading.append(data)
    def handle_endtag(self, tag):
        if tag == "td" and self.cell is not None:
            self.row.append(clean(self.cell))
            self.cell = None
        elif tag == "tr" and self.row is not None:
            self.table.append(self.row)
            self.row = None
        elif tag == "table" and self.table is not None:
            self.tables.append((self.link, self.table))
            self.table = self.link = None

def parse_filed(data, session, chamber):
    parser = FiledReport()
    parser.feed(data.decode("utf-8-sig", errors="replace"))
    heading = " ".join(" ".join(parser.heading).split())
    if f"{session[:2]}th Legislature Regular Session" not in heading:
        raise ValueError("wrong filed report session")
    if ("Filed House Bills" if chamber == "HB" else "Filed Senate Bills") not in heading:
        raise ValueError("wrong filed report chamber")
    count = re.search(r"Number of Bills:\s*([\d,]+)", heading)
    date = re.search(r"Report Date:\s*(\d{1,2}/\d{1,2}/\d{4})", heading)
    if not count or not date or int(count[1].replace(",", "")) != len(parser.tables):
        raise ValueError("filed report measure count mismatch")
    all_ids = set()
    records = {}
    for link, rows in parser.tables:
        u = urlsplit(link or "")
        q = parse_qs(u.query)
        bill = q.get("Bill", [""])[0]
        prefix = chamber[0]
        if (u.hostname != "capitol.texas.gov" or u.path.lower() != "/billlookup/history.aspx"
                or q.get("LegSess") != [session] or len(q.get("Bill", [])) != 1
                or not re.fullmatch(prefix + r"(?:B|R|JR|CR)[1-9]\d*", bill)
                or bill in all_ids or not rows or any(len(row) != 3 for row in rows)
                or rows[0][0].replace(" ", "") != bill
                or any(row[0] for row in rows[1:])):
            raise ValueError("filed report row/link mismatch: " + bill)
        all_ids.add(bill)
        fields = {row[1]: row[2] for row in rows}
        if (len(fields) != len(rows) or not {"Author:", "Last Action:", "Caption:"} <= fields.keys()
                or fields.keys() - {"Author:", "Sponsor:", "Last Action:", "Caption:"}):
            raise ValueError("unexpected filed report labels")
        if bill.startswith(chamber):
            records[bill] = {"bill": bill, "caption": fields["Caption:"],
                             "displayedAuthors": fields["Author:"],
                             "displayedSponsors": fields.get("Sponsor:"),
                             "reportedLastAction": fields["Last Action:"],
                             "reportDate": date[1], "reportBillUrl": link}
    if len(records) != COUNTS[(session, chamber)]:
        raise ValueError("official HB/SB denominator mismatch")
    return records, len(all_ids)

def history_path(record, session, chamber):
    number = record["number"]
    group = record["group"]
    match = re.fullmatch(chamber + r"(\d{5})_" + chamber + r"(\d{5})", group)
    directory = "house_bills" if chamber == "HB" else "senate_bills"
    expected = f"/bills/{session.lower()}/billhistory/{directory}/{group}/{chamber} {number}.xml"
    if (not match or not int(match[1]) <= number <= int(match[2])
            or record["bill"] != f"{chamber} {number}" or record["path"] != expected):
        raise ValueError("untrusted inventory record path")
    return expected

def reconcile(prior, output):
    receipts, inventories = read_prior(prior)
    output.mkdir(parents=True, exist_ok=False)
    plan, results, exceptions = [], [], []
    seen_shards = set()
    for inv in inventories:
        session, chamber = inv["session"], inv["chamber"]
        key = (session, chamber)
        if key not in COUNTS or key in seen_shards or not inv["completeListing"]:
            raise ValueError("unexpected or incomplete inventory")
        seen_shards.add(key)
        report = receipts[session.lower() + "-" + ("house" if chamber == "HB" else "senate") + "filed.htm"]
        data = (prior / report["path"]).read_bytes()
        official, all_measures = parse_filed(data, session, chamber)
        paths = {}
        for rec in inv["records"]:
            path = history_path(rec, session, chamber)
            bill = rec["bill"].replace(" ", "")
            if bill in paths:
                raise ValueError("duplicate inventory bill")
            paths[bill] = rec
        only_ftp = set(paths) - set(official)
        only_report = set(official) - set(paths)
        if only_report or only_ftp != ({"SB15247"} if key == EXTRA[:2] else set()):
            raise ValueError("new filed/inventory mismatch")
        for bill in sorted(only_ftp):
            exceptions.append({"session": session, "bill": bill, "status": "excluded_ftp_only_not_in_filed_report",
                               "inventoryRecord": paths[bill], "filedReportSha256": report["sha256"],
                               "note": "No official filed-report entry. Do not infer the file's purpose or admit as filed."})
        for bill, fields in official.items():
            plan.append(dict(fields, session=session, chamber=chamber, number=paths[bill]["number"],
                             group=paths[bill]["group"], historyPath=paths[bill]["path"],
                             filedReportSha256=report["sha256"], filedReportUrl=report["sourceUrl"],
                             historySourceUrl="ftp://" + HOST + paths[bill]["path"]))
        results.append({"session": session, "chamber": chamber, "officialBills": len(official),
                        "allMeasuresInReport": all_measures, "matched": len(official),
                        "ftpOnly": sorted(only_ftp), "reportOnly": [],
                        "filedReportSha256": report["sha256"]})
        # Retain exact report originals, not just parsed rows.
        dest = output / "filed-originals"
        dest.mkdir(exist_ok=True)
        (dest / (report["sha256"] + ".html")).write_bytes(data)
    if set(COUNTS) != seen_shards or len(plan) != 23692 or len(exceptions) != 1:
        raise ValueError("incomplete official universe")
    plan.sort(key=lambda row: (row["session"], row["chamber"], row["number"]))
    if len({(x["session"], x["bill"]) for x in plan}) != 23692:
        raise ValueError("duplicate final bill key")
    dump(output / "bill-plan.json", plan)
    dump(output / "reconciliation.json", {"parserVersion": PARSER_VERSION, "priorRun": PRIOR_RUN,
                                          "priorArtifact": PRIOR_ARTIFACT, "planSha256": sha((output / "bill-plan.json").read_bytes()),
                                          "allBills": len(plan), "shards": results, "exceptions": exceptions,
                                          "scope": "filed captions/displayed author and sponsor labels/last actions only; not full histories or outcomes"})
    print(json.dumps({"reconciledBills": len(plan), "shards": results, "exceptions": exceptions}))

class Acquisition:
    def __init__(self, output, prior_receipts, prior):
        self.output = output
        self.originals = output / "originals"
        self.originals.mkdir(parents=True, exist_ok=False)
        self.prior = prior
        self.cached = {r["sourceUrl"].lower(): (r, prior) for r in prior_receipts.values()}
        self.connection_failures = 0
        self.connection_hold = None
        self.ftp = None
        self.receipts = {}
        self.total = 0
        self.requests = 0
        self.deadline = time.monotonic() + 950

    def close(self):
        if self.ftp is not None:
            self.ftp.close()
            self.ftp = None

    def fetch(self, url, limit, suffix):
        u = urlsplit(url)
        path = unquote(u.path)
        if (u.scheme != "ftp" or u.netloc != HOST or u.query or u.fragment
                or not path.lower().startswith("/bills/") or "\r" in path or "\n" in path
                or ".." in path.split("/")):
            raise ValueError("unsafe FTP source URL")
        if url in self.receipts:
            r = self.receipts[url]
            return r, (self.output / r["path"]).read_bytes()
        old = self.cached.get(url.lower())
        if old is not None:
            old, directory = old
            data = (directory / old["path"]).read_bytes()
            if sha(data) != old["sha256"] or len(data) != old["bytes"]:
                raise ValueError("cached source fingerprint mismatch")
            retrieved = old["retrievedAt"]
            origin = "prior_artifact"
        else:
            data = None
            error = None
            if self.connection_hold:
                raise ValueError(self.connection_hold)
            for attempt in range(3):
                if self.requests >= MAX_REQUESTS or time.monotonic() > self.deadline:
                    raise ValueError("bounded shard time/request budget reached")
                self.requests += 1
                try:
                    if self.ftp is None:
                        try:
                            self.ftp = ftplib.FTP(HOST, timeout=12)
                            self.ftp.login()
                        except (OSError, ftplib.Error) as exc:
                            self.connection_failures += 1
                            if self.connection_failures >= 4:
                                self.connection_hold = "source connection circuit open after four failed connects/logins: " + str(exc)[:180]
                            raise
                        self.connection_failures = 0
                    chunks = bytearray()
                    def receive(chunk):
                        if len(chunks) + len(chunk) > limit or self.total + len(chunks) + len(chunk) > MAX_SHARD_BYTES:
                            raise ValueError("bounded source byte budget reached")
                        chunks.extend(chunk)
                    self.ftp.retrbinary("RETR " + path, receive)
                    data = bytes(chunks)
                    time.sleep(0.15)
                    break
                except Exception as exc:
                    self.close()
                    error = str(exc)[:250]
                    if self.connection_hold:
                        raise ValueError(self.connection_hold)
                    if attempt < 2:
                        time.sleep((3, 9)[attempt] if self.connection_failures else 1)
            if data is None:
                raise ValueError(error)
            retrieved = now()
            origin = "official_ftp"
        if not data or len(data) > limit or self.total + len(data) > MAX_SHARD_BYTES:
            raise ValueError("empty source or byte budget reached")
        digest = sha(data)
        rel = f"originals/{digest}{suffix}"
        (self.output / rel).write_bytes(data)
        receipt = {"sourceUrl": url, "retrievedAt": retrieved, "sha256": digest,
                   "bytes": len(data), "path": rel, "origin": origin}
        self.receipts[url] = receipt
        self.total += len(data)
        return receipt, data

def validate_version_url(url, row, kind):
    u = urlsplit(url)
    directory = "house_bills" if row["chamber"] == "HB" else "senate_bills"
    pattern = (r"/bills/" + row["session"] + "/billtext/" + kind + "/" + directory
               + "/" + row["group"] + "/" + row["chamber"] + f"{row['number']:05d}"
               + r"[A-Z0-9]{1,12}\." + (r"HTM(?:L)?" if kind == "HTML" else "PDF"))
    if (u.scheme != "ftp" or u.netloc != HOST or u.query or u.fragment
            or not re.fullmatch(pattern, unquote(u.path), re.I)):
        raise ValueError("bill text pointer does not bind to exact session and bill")

def history(data, row):
    if re.search(rb"<!DOCTYPE|<!ENTITY", data, re.I):
        raise ValueError("XML DTD/entity prohibited")
    root = ET.fromstring(data)
    if root.tag != "billhistory" or root.attrib.get("bill") != f"{row['session'][:2]}(R) {row['chamber']} {row['number']}":
        raise ValueError("history document bill/session mismatch")
    actions = [{tag: a.findtext(tag) for tag in ("actionNumber", "date", "description", "comment", "actionTimestamp")}
               for a in root.findall("actions/action")]
    descriptions = {(a["description"] or "").strip() for a in actions}
    explicit_filed = "Filed" in descriptions
    # The reconciled official filed report independently identifies this bill.
    # Late introduction can have permission/read-first-time actions rather than
    # a literal Filed action (verified 89R SB23). Never synthesize a Filed event.
    if not actions or (not explicit_filed and not {"Received by the Secretary of the Senate", "Permission to introduce", "Read first time"} <= descriptions):
        raise ValueError("no explicit filed action or corroborated late introduction")
    version_elements = root.findall("billtext/docTypes/bill/versions/version")
    if not version_elements:
        raise ValueError("no version pointers in history")
    versions = []
    for v in version_elements:
        entry = {tag: v.findtext(tag) for tag in ("versionDescription", "FTPHTMLURL", "FTPPDFURL", "WebHTMLURL", "WebPDFURL")}
        if not entry["versionDescription"]:
            raise ValueError("missing version description")
        for kind in ("HTML", "PDF"):
            if entry["FTP" + kind + "URL"]:
                validate_version_url(entry["FTP" + kind + "URL"], row, kind)
        versions.append(entry)
    return {"explicitFiledAction": explicit_filed,
            "filingEvidence": "history_filed_action" if explicit_filed else "official_filed_report_and_late_introduction_actions",
            "historySourceLastUpdate": root.attrib.get("lastUpdate"),
            "caption": root.findtext("caption"), "captionVersion": root.find("caption").attrib.get("version") if root.find("caption") is not None else None,
            "authors": root.findtext("authors"), "coauthors": root.findtext("coauthors"),
            "sponsors": root.findtext("sponsors"), "cosponsors": root.findtext("cosponsors"),
            "lastAction": root.findtext("lastaction"), "actions": actions, "versions": versions}

def capture_versions(acq, row, versions):
    for version in versions:
        version["status"] = "unresolved"
        version["attempts"] = []
        for kind, suffix, limit in (("HTML", ".html", 8 * MIB), ("PDF", ".pdf", 40 * MIB)):
            url = version.get("FTP" + kind + "URL")
            if not url:
                continue
            attempt = {"kind": kind, "url": url}
            version["attempts"].append(attempt)
            try:
                receipt, data = acq.fetch(url, limit, suffix)
                attempt["sha256"] = receipt["sha256"]
                if kind == "HTML":
                    if not re.search(rb"<(?:html|!doctype)", data[:4096], re.I):
                        raise ValueError("not HTML")
                    # Budget bill placeholders are real source files, not text.
                    plain = re.sub(rb"<[^>]*>", b" ", data)
                    plain = re.sub(rb"\s+", b" ", plain)
                    if re.search(rb"(?:HTML(?: and Word)? versions? of this bill (?:is|are) not available|see the PDF for the content of this bill)", plain, re.I):
                        attempt["status"] = "placeholder_pdf_required"
                        continue
                    if len(plain.strip()) < 120:
                        raise ValueError("HTML content too short")
                    attempt["status"] = "html_original_retained_review_only"
                else:
                    if not data.startswith(b"%PDF-"):
                        raise ValueError("not PDF")
                    attempt["status"] = "pdf_original_retained_review_only"
                version["status"] = attempt["status"]
                break
            except Exception as exc:
                attempt["status"] = "unresolved"
                attempt["reason"] = str(exc)[:250]

def collect(prior, plan_dir, output, session, chamber, offset, limit, reuse_pilot=None):
    receipts, _ = read_prior(prior)
    plan_bytes = (plan_dir / "bill-plan.json").read_bytes()
    report = json.loads((plan_dir / "reconciliation.json").read_text())
    if sha(plan_bytes) != PLAN_SHA or sha(plan_bytes) != report["planSha256"] or report["allBills"] != 23692:
        raise ValueError("invalid reconciliation plan")
    shard = [x for x in json.loads(plan_bytes) if (x["session"], x["chamber"]) == (session, chamber)]
    if len(shard) != COUNTS[(session, chamber)] or not 1 <= limit <= 100 or offset < 0:
        raise ValueError("invalid bounded shard")
    rows = shard[offset:offset + limit]
    acq = Acquisition(output, receipts, prior)
    if reuse_pilot is not None:
        if (session, chamber, offset, limit) != ("89R", "SB", 22, 1) or [r["bill"] for r in rows] != ["SB23"]:
            raise ValueError("pilot reuse restricted to exact SB23 hold")
        old = json.loads((reuse_pilot / "manifest.json").read_text())
        if old["planSha256"] != PLAN_SHA:
            raise ValueError("wrong pilot plan")
        candidates = [r for r in old["receipts"] if r["sourceUrl"] == rows[0]["historySourceUrl"]]
        if len(candidates) != 1:
            raise ValueError("missing exact retained SB23 receipt")
        receipt = candidates[0]
        if receipt["sha256"] != "ec259d2107ddb1e22be410fcce20ced86c90df3268741903f5c0cbfa339773b5" or receipt["path"] != "originals/" + receipt["sha256"] + ".xml" or receipt["bytes"] != 18297:
            raise ValueError("wrong retained SB23 receipt")
        acq.cached[receipt["sourceUrl"].lower()] = (receipt, reuse_pilot)
    results = []
    exception_review = None
    try:
        if (session, chamber) == EXTRA[:2] and offset == 0:
            ex = report["exceptions"][0]
            url = "ftp://" + HOST + history_path(ex["inventoryRecord"], session, chamber)
            exception_review = {"status": ex["status"], "bill": EXTRA[2], "sourceUrl": url}
            try:
                rec, data = acq.fetch(url, 2 * MIB, ".xml")
                exception_review["sha256"] = rec["sha256"]
                if not re.search(rb"<!DOCTYPE|<!ENTITY", data, re.I):
                    root = ET.fromstring(data)
                    exception_review.update(root=root.tag, sourceBill=root.attrib.get("bill"),
                                            caption=root.findtext("caption"), lastAction=root.findtext("lastaction"),
                                            actionDescriptions=[a.findtext("description") for a in root.findall("actions/action")][:20])
            except Exception as exc:
                exception_review["inspectionHold"] = str(exc)[:250]
        for row in rows:
            result = {"session": session, "bill": row["bill"], "status": "unresolved",
                      "filedReportSha256": row["filedReportSha256"]}
            results.append(result)
            try:
                if row["historyPath"] != history_path({"number": row["number"], "group": row["group"],
                                                      "bill": row["chamber"] + " " + str(row["number"]),
                                                      "path": row["historyPath"]}, session, chamber):
                    raise ValueError("invalid plan path")
                receipt, data = acq.fetch("ftp://" + HOST + row["historyPath"], 4 * MIB, ".xml")
                result["historySha256"] = receipt["sha256"]
                result.update(history(data, row))
                result["status"] = "history_parsed_review_only"
                for version in result["versions"]:
                    version["status"] = "unresolved"
                    version["attempts"] = []
            except Exception as exc:
                result["reason"] = str(exc)[:250]
        # Always prioritize complete history coverage before potentially large
        # text transfers. Preserve all version pointers even if a shard exhausts
        # its byte, time or request budget during the second pass.
        for row, result in zip(rows, results):
            if result["status"] != "history_parsed_review_only":
                continue
            if (acq.requests >= MAX_REQUESTS or acq.total >= MAX_SHARD_BYTES
                    or time.monotonic() > acq.deadline):
                result["textCollectionHold"] = "bounded shard budget reached; retry missing versions only"
                continue
            try:
                capture_versions(acq, row, result["versions"])
            except Exception as exc:
                result["textCollectionHold"] = str(exc)[:250]
    finally:
        acq.close()
        versions = [v for item in results for v in item.get("versions", [])]
        summary = {"session": session, "chamber": chamber, "offset": offset,
                   "targetBills": len(rows), "historiesParsed": sum(x["status"] == "history_parsed_review_only" for x in results),
                   "actionRows": sum(len(x.get("actions", [])) for x in results),
                   "versionPointers": len(versions),
                   "versionsRetained": sum(v["status"].endswith("_retained_review_only") for v in versions),
                   "versionHolds": sum(v["status"] == "unresolved" for v in versions),
                   "completeTextBills": sum(bool(x.get("versions")) and all(v["status"].endswith("_retained_review_only") for v in x["versions"]) for x in results),
                   "bytes": acq.total, "ftpAttempts": acq.requests, "sourceReceipts": len(acq.receipts),
                   "exceptionInspection": exception_review}
        dump(output / "manifest.json", {"parserVersion": PARSER_VERSION, "scope": "review only; raw version originals, not extracted PDF text or named vote admissions",
                                        "planSha256": report["planSha256"], "summary": summary,
                                        "receipts": list(acq.receipts.values()), "bills": results})
        print(json.dumps(summary, ensure_ascii=False))

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["reconcile", "collect"])
    ap.add_argument("--prior", type=pathlib.Path, required=True)
    ap.add_argument("--output", type=pathlib.Path, required=True)
    ap.add_argument("--plan", type=pathlib.Path)
    ap.add_argument("--session", choices=["87R", "88R", "89R"])
    ap.add_argument("--chamber", choices=["HB", "SB"])
    ap.add_argument("--offset", type=int, default=0)
    ap.add_argument("--limit", type=int, default=25)
    ap.add_argument("--reuse-pilot", type=pathlib.Path)
    args = ap.parse_args()
    if args.mode == "reconcile":
        reconcile(args.prior, args.output)
    else:
        collect(args.prior, args.plan, args.output, args.session, args.chamber, args.offset, args.limit, args.reuse_pilot)
