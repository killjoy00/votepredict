#!/usr/bin/env python3
"""Complete the provisional 78-member 86R role inventory without refetching 304 reports."""
import argparse
import collections
import ftplib
import importlib.util
import json
import pathlib
import re
import time

spec = importlib.util.spec_from_file_location("replay", pathlib.Path(__file__).with_name("replay-texas-86r-targeted.py"))
replay = importlib.util.module_from_spec(spec)
spec.loader.exec_module(replay)
targeted = replay.targeted
foundation = replay.foundation

PRIOR_ARTIFACT = 16826119686
PINS = {
    "manifest.json": "144b25b81c117fbf6c4b56154ad52c51f417e7fa92052c7b567033ac16a1e1f5",
    "86r-targeted-report-review.json": "e0de89071054187b944c17a0534045a65c59c65f5822a50e43ee88c6498584ff",
    "86r-source-indexes.json": "3ade99997c9f5596703bfa488711ededd217002247ad2d479237957b9b61bbb3",
}
ADDITIONS = [
    {"seatKey":"us-tx:90r:house:39","lrlId":5601,"historicalName":"Armando Martinez",
     "historicalChamber":"H","filename":"A3780.htm","label":"Martinez (H-A3780)"},
    {"seatKey":"us-tx:90r:house:140","lrlId":5671,"historicalName":"Armando Walle",
     "historicalChamber":"H","filename":"A4930.htm","label":"Walle (H-A4930)"},
]
# These are the signed canvass name variants, not inferred surname matches.
replay.ALIASES.update({"A3780.htm": 'Armando "Mando" Martinez', "A4930.htm": "Armando Lucio Walle"})
DOT_LEDGER_SHA = "50559f1128fd0266f32976b77edda7515124b22fc91b102a82ac92a4a78f1abf"

def dump(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

def run(prior, output, offline):
    collector = foundation.Collector(output)
    for name, pin in PINS.items():
        if replay.sha((prior / name).read_bytes()) != pin:
            raise ValueError("prior artifact metadata fingerprint mismatch: " + name)
    manifest = json.loads((prior / "manifest.json").read_text())
    old = json.loads((prior / "86r-targeted-report-review.json").read_text())
    indexes = json.loads((prior / "86r-source-indexes.json").read_text())
    members = targeted.cohort() + ADDITIONS
    if old["members"] != targeted.cohort() or len(old["reports"]) != 304:
        raise ValueError("prior member/report scope changed")
    if len({m["lrlId"] for m in members}) != 78 or len({m["filename"] for m in members}) != 78 or len({m["seatKey"] for m in members}) != 78:
        raise ValueError("duplicate provisional member binding")
    receipts = {}
    for receipt in manifest["receipts"]:
        if not re.fullmatch(r"originals/[a-f0-9]{64}\.html", receipt["path"]) or receipt["label"] in receipts:
            raise ValueError("bad prior receipt path or duplicate label")
        body = (prior / receipt["path"]).read_bytes()
        if replay.sha(body) != receipt["sha256"] or len(body) != receipt["bytes"]:
            raise ValueError("prior raw body hash/length mismatch")
        (output / receipt["path"]).write_bytes(body)
        collector.receipts.append(receipt)
        collector.total_bytes += len(body)
        receipts[receipt["label"]] = receipt
    if len(receipts) != 309 or collector.total_bytes != 9835074:
        raise ValueError("prior source denominator changed")

    # Rebuild index bindings from retained original bytes, not solely JSON claims.
    index_links = {}
    for name, index in indexes.items():
        r = index["receipt"]
        if receipts.get(r["label"]) != r:
            raise ValueError("index receipt mismatch")
        entries = targeted.links((prior / r["path"]).read_bytes())
        if name == "membership":
            entries = [(url, label) for url, label in entries if re.fullmatch(r"memberDisplay\.cfm\?memberID=\s*\d+", url, re.I)]
        if [list(p) for p in entries] != index["links"]:
            raise ValueError("index parse replay mismatch")
        index_links[name] = entries
    for m in members:
        # The original LRL index pads older numeric IDs with spaces. Compare the
        # numeric identity, not the raw URL spelling; require one exact name.
        matches = [(url, label) for url, label in index_links["membership"]
                   if int(url.split("=")[1]) == m["lrlId"]]
        if len(matches) != 1 or matches[0][1] != m["historicalName"]:
            raise ValueError("historical LRL identity not unique")
        for role in targeted.ROLES:
            if index_links[role].count((m["filename"], m["label"])) != 1:
                raise ValueError("historical role report binding not unique")

    reports, edges = [], []
    old_reports = {(r["lrlId"],r["role"]):r for r in old["reports"]}
    if len(old_reports) != 304:
        raise ValueError("duplicate prior report status")

    def parse_one(m, role, receipt, origin):
        record = {"lrlId":m["lrlId"],"role":role,"file":m["filename"],
                  "sourceSha256":receipt["sha256"],"origin":origin,"status":"unresolved"}
        reports.append(record)
        if receipt["sourceUrl"] != "ftp://" + foundation.FTP_HOST + targeted.BASE + role + "/" + m["filename"]:
            raise ValueError("wrong report source URL")
        try:
            n, date, rows = replay.parse_report((output / receipt["path"]).read_bytes(), m, role)
            record.update(status="report_parsed_review_only", allMeasures=n, hbSb=len(rows), reportDate=date)
            edges.extend(dict(row,sourceSha256=receipt["sha256"]) for row in rows)
        except Exception as exc:
            record["reason"] = str(exc)[:300]
            collector.fail(role + "-" + m["filename"], exc)
        return record

    for role in targeted.ROLES:
        for m in targeted.cohort():
            rec = parse_one(m, role, receipts[role + "-" + m["filename"]], "retained_prior")
            old_rec = old_reports[(m["lrlId"],role)]
            for field in ("status","file","sourceSha256","allMeasures","hbSb","reportDate"):
                if rec.get(field) != old_rec.get(field):
                    raise ValueError("prior report replay differs")
            if rec["status"] != "report_parsed_review_only":
                raise ValueError("prior report no longer parses")
    edge_key = lambda e: (e["lrlId"],e["seatKey"],e["bill"],e["role"],e["exactRole"],e["sourceSha256"])
    if len(edges) != 10538 or len({e["bill"] for e in edges}) != 4709 or {edge_key(e) for e in edges} != {edge_key(e) for e in old["edges"]}:
        raise ValueError("prior exact edge replay mismatch")
    print(json.dumps({"verifiedPriorReports":304,"verifiedPriorEdges":10538,"priorUniqueBills":4709,"missingOnly":8}))
    ftp = None
    try:
        for role in targeted.ROLES:
            for m in ADDITIONS:
                label = role + "-" + m["filename"]
                if label in receipts:
                    raise ValueError("unexpected prior receipt for new member")
                receipt, reason = None, "offline hold"
                if not offline:
                    for attempt in range(2):
                        try:
                            if ftp is None:
                                ftp = ftplib.FTP(foundation.FTP_HOST, timeout=12)
                                ftp.login()
                            receipt, _ = collector.ftp_file(ftp,label,targeted.BASE+role+"/"+m["filename"],2*foundation.MIB,".html")
                            time.sleep(0.3)
                            break
                        except Exception as exc:
                            reason = str(exc)[:300]
                            if ftp is not None:
                                ftp.close()
                                ftp = None
                            time.sleep(3)
                if receipt:
                    parse_one(m, role, receipt, "new_dot_cohort_binding")
                else:
                    reports.append({"lrlId":m["lrlId"],"role":role,"file":m["filename"],
                                    "status":"unresolved","reason":reason})
                    collector.fail(label,reason)
    finally:
        if ftp is not None:
            ftp.close()
    if len(reports) != 312 or len({(r["lrlId"],r["role"]) for r in reports}) != 312 or len({edge_key(e) for e in edges}) != len(edges):
        raise ValueError("duplicate edge or report scope")
    union = sorted({e["bill"] for e in edges},key=lambda x:(x[:2],int(x[2:])))
    parsed = sum(r["status"] == "report_parsed_review_only" for r in reports)
    summary = {"members":78,"reportsParsed":parsed,"reportsUnresolved":312-parsed,
               "uniqueBills":len(union),"houseBills":sum(b.startswith("HB") for b in union),
               "senateBills":sum(b.startswith("SB") for b in union),"edges":len(edges),
               "newDistinctBills":len(set(union)-set(old["billUnion"])),
               "newEdges":len(edges)-10538,"exactRoles":dict(collections.Counter(e["exactRole"] for e in edges))}
    dump(output/"86r-targeted-report-review.json",
         {"status":"provisional_review_only","scope":"78 source-bound provisional 2027 legislators; 86R HB/SB only",
          "dotLedgerSha256":DOT_LEDGER_SHA,"priorReportArtifact":PRIOR_ARTIFACT,
          "remainingSeatsReportedNoRegularService":103,
          "note":"No-service/eligibility and final 90R roster require independent confirmation; no production admission.",
          "members":members,"reports":reports,"edges":edges,"billUnion":union,"summary":summary})
    (output/"86r-source-indexes.json").write_bytes((prior/"86r-source-indexes.json").read_bytes())
    collector.write_manifest()
    print(json.dumps(summary))

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--prior",type=pathlib.Path,required=True)
    p.add_argument("--output",type=pathlib.Path,required=True)
    p.add_argument("--offline",action="store_true")
    a=p.parse_args()
    run(a.prior,a.output,a.offline)
