#!/usr/bin/env python3
"""Reproduce strict Senate amendment source bindings from complete official journals."""
import argparse
from datetime import datetime, timezone
import json
from hashlib import sha256
from importlib.util import spec_from_file_location, module_from_spec
from pathlib import Path
import re
import subprocess

spec = spec_from_file_location("journal", Path(__file__).with_name("verify-mn-senate-journal-passage-overlay.py"))
journal = module_from_spec(spec)
spec.loader.exec_module(journal)
LEGACY = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
KEYS = ("identifier","motion_text","yea_count","nay_count","passed")

def extract(path, day, url):
    token = day.replace("-", "")
    hit = re.fullmatch(r"https://www\.mnsenate\.gov/journals/(\d{4}-\d{4})/"+token+r"(\d{2,3})\.pdf", url)
    assert hit and path.read_bytes().startswith(b"%PDF-")
    body = path.read_bytes()
    layout = subprocess.check_output(["pdftotext","-layout","-","-"],input=body).decode()
    printed = journal.parse(layout,day,int(hit[2]),amendment=True)
    return hit[1], dict(url=url,bytes=len(body),sha256=sha256(body).hexdigest()), printed

def build(root, targets):
    records=[]
    journals=[]
    for day,url in targets:
        session, source, paper = extract(root/(day+".pdf"),day,url)
        old=json.loads((root/(day+"-db.json")).read_text())
        accepted=0
        for x in paper:
            pool=[row for row in old if all(row[k]==x[k] for k in KEYS)]
            if len(pool)!=1 or sum(all(candidate[k]==x[k] for k in KEYS) for candidate in paper)!=1: continue
            row=pool[0]
            b=row["ballot"] or []
            if row["source_url"]!=url.replace("www.mnsenate.gov","www.senate.mn") or row["session"]!=session: continue
            if len(b)!=x["yea_count"]+x["nay_count"] or len({i[2] for i in b})!=len(b): continue
            if not all(re.fullmatch(r"lrl:[1-9]\d*",k or "") for _,_,k in b): continue
            if x["digest"]!=journal.digest([[a,c] for a,c,_ in b]): continue
            records.append(dict(day=day,session=session,source=source,legacyUrl=row["source_url"],
                eventId=row["id"],billIdentifier=x["identifier"],question=x["motion_text"],anchor=x["anchor"],
                amendmentPassed=x["passed"],result=x["result"],yeaCount=x["yea_count"],nayCount=x["nay_count"],
                anchorPage=x["anchor_page"],anchorPrinted=x["anchor_printed"],questionPage=x["question_page"],
                pdfPages=list(range(x["question_page"],x["result_page"]+1)),
                printedPages=list(range(x["question_printed"],x["result_printed"]+1)),
                stableBallotSha256=journal.digest([[k,c] for _,c,k in b]),printedBallotSha256=x["digest"]))
            accepted+=1
        journals.append(dict(day=day,source=source,canonicalCandidates=len(old),strictSourceCandidates=len(paper),accepted=accepted))
    assert len({r["eventId"] for r in records})==len(records)
    return dict(schema="mn-senate-journal-amendment-overlay-v1",historicalPublicBy=None,legacySha256=LEGACY,
                verifiedBy=datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00","Z"),records=records,journals=journals)

def verify(root, targets, receipt):
    checked=0
    for day,url in targets:
        _,source,paper=extract(root/(day+".pdf"),day,url)
        for r in (p for p in receipt["records"] if p["day"]==day):
            assert r["source"]==source
            expected={"identifier":r["billIdentifier"],"motion_text":r["question"],"anchor":r["anchor"],
                      "passed":r["amendmentPassed"],"result":r["result"],"yea_count":r["yeaCount"],"nay_count":r["nayCount"],
                      "digest":r["printedBallotSha256"],"anchor_page":r["anchorPage"],"anchor_printed":r["anchorPrinted"],
                      "question_page":r["questionPage"],"question_printed":r["printedPages"][0],
                      "result_page":r["pdfPages"][-1],"result_printed":r["printedPages"][-1]}
            assert len([x for x in paper if x==expected])==1
            checked+=1
    assert checked==len(receipt["records"])
    print(json.dumps({"verifiedEvents":checked}))

if __name__=="__main__":
    ap=argparse.ArgumentParser()
    ap.add_argument("root",type=Path)
    ap.add_argument("--verify",type=Path)
    arg=ap.parse_args()
    targets=[line.split() for line in (arg.root/"targets.txt").read_text().splitlines()]
    if arg.verify: verify(arg.root,targets,json.loads(arg.verify.read_text()))
    else: print(json.dumps(build(arg.root,targets),indent=2))
