#!/usr/bin/env python3
"""Replay the exact 86R report artifact, then recover only missing reports."""
import argparse
import collections
import ftplib
import hashlib
import importlib.util
import json
import pathlib
import re
import time
from html.parser import HTMLParser
from urllib.parse import urlsplit, parse_qs

spec = importlib.util.spec_from_file_location("targeted", pathlib.Path(__file__).with_name("collect-texas-86r-targeted.py"))
targeted = importlib.util.module_from_spec(spec)
spec.loader.exec_module(targeted)
foundation = targeted.foundation
ROLES = targeted.ROLES
PRIOR_RUN = 49420171345
PRIOR_ARTIFACT = 16824186757
MANIFEST_PIN = "d2c8162e9d54e144729c79b40ece7de6e3856027610e3604113899a66d70a700"
REVIEW_PIN = "95336d78096cb2717ffc26b4c9a33bf456ee5cde60c308bd85eb3ca21817925a"
INDEX_PIN = "3ade99997c9f5596703bfa488711ededd217002247ad2d479237957b9b61bbb3"
HEADS = {
    "author": "Bills Authored / Joint Authored",
    "coauthor": "Bills Coauthored",
    "sponsor": "Bills Sponsored / Joint Sponsored",
    "cosponsor": "Bills Cosponsored",
}
ZERO = {"author": "authored", "coauthor": "coauthored", "sponsor": "sponsored", "cosponsor": "cosponsored"}
# Explicit source-display aliases reviewed on retained report originals.
ALIASES = {
    "A3735.htm": "Ana-Maria Ramos", "A3015.htm": "C?sar Blanco",
    "A3335.htm": "Jessica Gonz?lez", "A2410.htm": "Mary E. Gonz?lez",
    "A4215.htm": "Richard Pe?a Raymond", "A2060.htm": "Sergio Mu?oz, Jr.",
    "A3060.htm": "Ramon Romero", "A3455.htm": 'Thresa "Terry" Meza',
    "A1110.htm": "Jos? Men?ndez", "A1250.htm": "Juan Hinojosa",
    "A1195.htm": "Peter P. Flores",
}
SECTIONS = {
    "author": {"author": {"Author"}, "jointauthor": {"Joint Author", "Additional Primary Authors"}},
    "sponsor": {"sponsor": {"Sponsor"}, "jointsponsor": {"Joint Sponsor"}},
    "coauthor": {}, "cosponsor": {},
}

def sha(data):
    return hashlib.sha256(data).hexdigest()

def compact(value):
    return targeted.normalize(value).replace(" ", "")

def normalized(parts):
    return " ".join("".join(parts).split())

class Report(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.text = []
        self.titles = []
        self.subtitles = []
        self.section = None
        self.anchors = []
        self.section_titles = {}
        self.link_rows = []
        self.span = self.strong = self.link = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "span" and a.get("class") in ("TitleItem", "TitleSubItem"):
            self.span = (a["class"], [])
        elif tag == "a":
            if a.get("name"):
                self.section = a["name"]
                self.anchors.append(self.section)
            if a.get("href"):
                self.link = (a["href"], self.section, [])
        elif tag == "strong" and self.section and self.section not in self.section_titles:
            self.strong = (self.section, [])

    def handle_data(self, data):
        self.text.append(data)
        if self.span:
            self.span[1].append(data)
        if self.strong:
            self.strong[1].append(data)
        if self.link:
            self.link[2].append(data)

    def handle_endtag(self, tag):
        if tag == "span" and self.span:
            (self.titles if self.span[0] == "TitleItem" else self.subtitles).append(normalized(self.span[1]))
            self.span = None
        elif tag == "strong" and self.strong:
            self.section_titles[self.strong[0]] = normalized(self.strong[1])
            self.strong = None
        elif tag == "a" and self.link:
            self.link_rows.append((self.link[0], self.link[1], normalized(self.link[2])))
            self.link = None

def parse_report(data, member, role):
    p = Report()
    p.feed(data.decode("utf-8-sig", errors="replace"))
    if len(p.titles) != 2 or p.titles[0] != HEADS[role]:
        raise ValueError("wrong exact report heading")
    prefix = "Representative " if member["historicalChamber"] == "H" else "Senator "
    allowed = {compact(prefix + member["historicalName"]),
               compact(prefix + ALIASES.get(member["filename"], member["historicalName"]))}
    if compact(p.titles[1]) not in allowed:
        raise ValueError("wrong historical member heading")
    if p.subtitles.count("86th Legislature Regular Session") != 1:
        raise ValueError("wrong session heading")
    plain = " ".join(" ".join(p.text).split())
    count = re.findall(r"Number of Bills:\s*([\d,]+)", plain)
    zero = "No bills have been " + ZERO[role] + "."
    if len(count) == 1:
        declared = int(count[0].replace(",", ""))
    elif not count and zero in plain:
        declared = 0
    else:
        raise ValueError("no unambiguous report count")
    date = [x for x in p.subtitles if re.fullmatch(r"Report Date: \d{1,2}/\d{1,2}/\d{4}", x)]
    if len(date) != 1:
        raise ValueError("missing report date")
    if len(p.anchors) != len(set(p.anchors)) or set(p.anchors) != set(p.section_titles):
        raise ValueError("duplicate or missing section header")
    expected = {}
    for key, title in p.section_titles.items():
        match = re.fullmatch(r"(Author|Joint Author|Additional Primary Authors|Sponsor|Joint Sponsor)\s*\(([\d,]+)\)", title)
        if not match or match[1] not in SECTIONS[role].get(key, set()):
            raise ValueError("wrong role section")
        if match[1] == "Additional Primary Authors" and member["historicalChamber"] != "S":
            raise ValueError("unexpected additional primary authors chamber")
        expected[key] = (match[1], int(match[2].replace(",", "")))
    seen = collections.Counter()
    ids = set()
    edges = []
    for href, section, label in p.link_rows:
        u = urlsplit(href)
        if not u.netloc:
            if not href.startswith("#"):
                raise ValueError("unexpected relative link")
            continue
        if (u.scheme not in ("http", "https") or
                u.hostname not in ("capitol.texas.gov", "www.capitol.texas.gov", "www.capitol.state.tx.us", "capitol.state.tx.us")
                or u.path.lower() != "/billlookup/history.aspx"):
            raise ValueError("unexpected report link")
        q = parse_qs(u.query)
        bill = q.get("Bill", [""])[0]
        if q.get("LegSess") != ["86R"] or len(q.get("Bill", [])) != 1:
            raise ValueError("wrong bill session or identifier")
        if not re.fullmatch(r"(HB|SB|HJR|SJR|HCR|SCR|HR|SR)[1-9]\d*", bill) or compact(label) != compact(bill):
            raise ValueError("bill link-label mismatch")
        if bill in ids:
            raise ValueError("duplicate bill in report")
        ids.add(bill)
        exact_role = role
        if role in ("author", "sponsor"):
            if section not in expected:
                raise ValueError("missing role section")
            seen[section] += 1
            exact_role = expected[section][0]
        if re.fullmatch(r"(HB|SB)\d+", bill):
            chamber = member["historicalChamber"]
            if role in ("sponsor", "cosponsor"):
                chamber = "H" if chamber == "S" else "S"
            if not bill.startswith(chamber):
                raise ValueError("bill/role chamber mismatch")
            edges.append({"bill": bill, "role": role, "exactRole": exact_role,
                          "lrlId": member["lrlId"], "seatKey": member["seatKey"]})
    if len(ids) != declared or any(seen[k] != v[1] for k, v in expected.items()):
        raise ValueError("report total or role section total mismatch")
    return declared, date[0].split(": ", 1)[1], edges

def load_prior(prior, collector):
    for name, pin in (("manifest.json", MANIFEST_PIN), ("86r-targeted-report-review.json", REVIEW_PIN),
                      ("86r-source-indexes.json", INDEX_PIN)):
        if sha((prior / name).read_bytes()) != pin:
            raise ValueError("prior artifact metadata hash changed: " + name)
    manifest = json.loads((prior / "manifest.json").read_text())
    review = json.loads((prior / "86r-targeted-report-review.json").read_text())
    if review["members"] != targeted.cohort() or len(review["reports"]) != 304:
        raise ValueError("prior cohort binding changed")
    receipts = {}
    for receipt in manifest["receipts"]:
        if not re.fullmatch(r"originals/[a-f0-9]{64}\.html", receipt["path"]) or receipt["label"] in receipts:
            raise ValueError("unexpected or duplicate artifact path")
        data = (prior / receipt["path"]).read_bytes()
        if sha(data) != receipt["sha256"] or len(data) != receipt["bytes"]:
            raise ValueError("prior raw body fingerprint mismatch")
        dest = collector.output / receipt["path"]
        dest.write_bytes(data)
        collector.receipts.append(receipt)
        collector.total_bytes += len(data)
        receipts[receipt["label"]] = receipt
    if len(receipts) != 248 or collector.total_bytes != 8171978:
        raise ValueError("prior receipt denominator changed")
    return receipts, review

def run(prior, output, offline):
    collector = foundation.Collector(output)
    receipts, review = load_prior(prior, collector)
    members = targeted.cohort()
    statuses = []
    edges = []
    missing = []
    def replay(member, role, receipt, origin):
        label = role + "-" + member["filename"]
        record = {"lrlId": member["lrlId"], "role": role, "file": member["filename"],
                  "sourceSha256": receipt["sha256"], "origin": origin, "status": "unresolved"}
        statuses.append(record)
        try:
            if receipt["sourceUrl"] != "ftp://" + foundation.FTP_HOST + targeted.BASE + role + "/" + member["filename"]:
                raise ValueError("wrong report source URL")
            n, report_date, rows = parse_report((output / receipt["path"]).read_bytes(), member, role)
            record.update(status="report_parsed_review_only", allMeasures=n, hbSb=len(rows), reportDate=report_date)
            edges.extend(dict(row, sourceSha256=receipt["sha256"]) for row in rows)
        except Exception as exc:
            record["reason"] = str(exc)
            collector.fail(label, exc)
    for role in ROLES:
        for member in members:
            label = role + "-" + member["filename"]
            if label in receipts:
                replay(member, role, receipts[label], "retained_prior")
            else:
                missing.append((member, role))
    if len(missing) != 61 or len(statuses) != 243 or any(s["status"] != "report_parsed_review_only" for s in statuses):
        raise ValueError("prior replay did not validate all 243 retained reports")
    if len(edges) != 8748 or len({row["bill"] for row in edges}) != 4317:
        raise ValueError("independent replay count mismatch")
    # Exercise fail-closed session, member and role controls on a real original.
    first = next(r for r in statuses if r["file"] == "A3695.htm" and r["role"] == "author")
    rec = receipts["author-A3695.htm"]
    body = (output / rec["path"]).read_bytes()
    member = next(m for m in members if m["filename"] == first["file"])
    for bad in (body.replace(b"86th Legislature Regular Session", b"87th Legislature Regular Session", 1),
                body.replace(b"Bills Authored / Joint Authored", b"Bills Sponsored / Joint Sponsored", 1),
                body.replace(b"Keith  Bell", b"Cecil  Bell", 1)):
        if bad == body:
            raise ValueError("negative control did not mutate original")
        try:
            parse_report(bad, member, "author")
        except ValueError:
            continue
        raise ValueError("negative control accepted")
    print(json.dumps({"retainedReportsParsed": 243, "priorBillUnion": 4317, "priorEdges": 8748,
                      "missingOnly": 61, "negativeControlsPassed": 3}))
    if not offline:
        ftp = None
        try:
            for member, role in missing:
                label = role + "-" + member["filename"]
                receipt = None
                error = None
                # Two attempts maximum. Keep the session open after successful retrieval.
                for attempt in range(2):
                    try:
                        if ftp is None:
                            ftp = ftplib.FTP(foundation.FTP_HOST, timeout=10)
                            ftp.login()
                        receipt, _ = collector.ftp_file(ftp, label, targeted.BASE + role + "/" + member["filename"],
                                                       2 * foundation.MIB, ".html")
                        time.sleep(0.15)
                        break
                    except Exception as exc:
                        error = str(exc)[:300]
                        if ftp is not None:
                            ftp.close()
                            ftp = None
                        time.sleep(1)
                if receipt:
                    replay(member, role, receipt, "missing_only_recovery")
                else:
                    statuses.append({"lrlId": member["lrlId"], "role": role, "file": member["filename"],
                                     "status": "unresolved", "reason": error})
                    collector.fail(label, error)
        finally:
            if ftp is not None:
                ftp.close()
    else:
        for member, role in missing:
            statuses.append({"lrlId": member["lrlId"], "role": role, "file": member["filename"],
                             "status": "unresolved", "reason": "offline missing-only hold"})
    keys = [(e["bill"], e["lrlId"], e["exactRole"]) for e in edges]
    if len(set(keys)) != len(keys) or len(statuses) != 304:
        raise ValueError("edge or report duplicate/coverage failure")
    union = sorted({e["bill"] for e in edges}, key=lambda x: (x[:2], int(x[2:])))
    parsed = sum(s["status"] == "report_parsed_review_only" for s in statuses)
    review.update(status="provisional_review_only", parserVersion="86r-report-replay-v2",
                  priorReportArtifact=PRIOR_ARTIFACT, priorReportRun=PRIOR_RUN,
                  reports=statuses, edges=edges, billUnion=union)
    (output / "86r-targeted-report-review.json").write_text(json.dumps(review, ensure_ascii=False, indent=2) + "\n")
    (output / "86r-source-indexes.json").write_bytes((prior / "86r-source-indexes.json").read_bytes())
    collector.write_manifest()
    print(json.dumps({"members": 76, "parsed": parsed, "unresolved": 304 - parsed,
                      "uniqueBills": len(union), "edges": len(edges),
                      "houseBills": sum(b.startswith("HB") for b in union),
                      "senateBills": sum(b.startswith("SB") for b in union),
                      "exactRoles": dict(collections.Counter(e["exactRole"] for e in edges))}))

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--prior", type=pathlib.Path, required=True)
    parser.add_argument("--output", type=pathlib.Path, required=True)
    parser.add_argument("--offline", action="store_true")
    args = parser.parse_args()
    run(args.prior, args.output, args.offline)
