#!/usr/bin/env python3
"""Collect only the verified 86R cohort bill union; reuse the regular-session source parser."""
import argparse
import collections
import hashlib
import importlib.util
import json
import pathlib
import posixpath
import re
import time

spec = importlib.util.spec_from_file_location("regular", pathlib.Path(__file__).with_name("collect-texas-historical-bills.py"))
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)

REPORT_RUN = 49448469665
REPORT_ARTIFACT = 16836982098
PINS = {"manifest.json": "f3d8637d6cc9b72827746be521fffe0e48b44a695a2b93267cb05f09d7cba098",
        "86r-targeted-report-review.json": "9aca3d8574d205d723c458745b3f63591b641f06142048dabad13dd7d84c08ff",
        "86r-source-indexes.json": "3ade99997c9f5596703bfa488711ededd217002247ad2d479237957b9b61bbb3"}
UNION_SHA = "58013d9842174a63b7c73b627fb71e9bd4348aacfd58183b1cbbc1b23a2b2707"
FILED = {"HB":4765, "SB":2559}
TARGET = {"HB":2990, "SB":1785}
ROLE_NAMES = {"author", "coauthor", "sponsor", "cosponsor"}
LRL_STATS = "https://www.lrl.texas.gov/sessions/billStatistics.cfm"
c.COUNTS.update({("86R",ch):n for ch,n in FILED.items()})

def union_sha(bills):
    return c.sha(json.dumps(bills,separators=(",",":")).encode())

def validate_union(bills):
    if (len(bills)!=4775 or len(set(bills))!=4775 or union_sha(bills)!=UNION_SHA
            or any(not re.fullmatch(r"(HB|SB)[1-9]\d*",b) for b in bills)):
        raise ValueError("unexpected targeted bill union")
    if collections.Counter(b[:2] for b in bills)!=TARGET:
        raise ValueError("wrong targeted chamber counts")

def read_cohort(prior):
    for name,pin in PINS.items():
        if c.sha((prior/name).read_bytes())!=pin:
            raise ValueError("cohort artifact metadata mismatch: "+name)
    m=json.loads((prior/"manifest.json").read_text())
    review=json.loads((prior/"86r-targeted-report-review.json").read_text())
    receipts={}
    for rec in m["receipts"]:
        if not re.fullmatch(r"originals/[a-f0-9]{64}\.html",rec["path"]) or rec["label"] in receipts:
            raise ValueError("invalid role receipt path/label")
        data=(prior/rec["path"]).read_bytes()
        if c.sha(data)!=rec["sha256"] or len(data)!=rec["bytes"]:
            raise ValueError("role receipt fingerprint mismatch")
        receipts[rec["label"]]=rec
    if len(receipts)!=317 or sum(r["bytes"] for r in receipts.values())!=10019485:
        raise ValueError("wrong source count")
    members={r["lrlId"]:r for r in review["members"]}
    if len(members)!=78 or len({r["seatKey"] for r in members.values()})!=78:
        raise ValueError("wrong member cohort")
    reports={}
    for r in review["reports"]:
        k=(r["lrlId"],r["role"])
        member=members[k[0]]
        receipt=receipts[r["role"]+"-"+member["filename"]]
        if (k in reports or r["role"] not in ROLE_NAMES or r["status"]!="report_parsed_review_only"
                or r["file"]!=member["filename"] or r["sourceSha256"]!=receipt["sha256"]
                or receipt["sourceUrl"]!="ftp://"+c.HOST+"/bills/86r/reports/"+r["role"]+"/"+r["file"]):
            raise ValueError("wrong report/receipt binding")
        reports[k]=r
    if set(reports)!={(i,r) for i in members for r in ROLE_NAMES}:
        raise ValueError("missing role report")
    edges=collections.defaultdict(list)
    keys=set()
    counts=collections.Counter()
    for e in review["edges"]:
        k=(e["lrlId"],e["role"])
        edge_key=(e["bill"],e["lrlId"],e["exactRole"])
        if (edge_key in keys or not re.fullmatch(r"(HB|SB)[1-9]\d*",e["bill"])
                or reports[k]["sourceSha256"]!=e["sourceSha256"]
                or members[k[0]]["seatKey"]!=e["seatKey"]):
            raise ValueError("wrong or duplicate role edge")
        keys.add(edge_key)
        counts[k]+=1
        edges[e["bill"]].append(e)
    if len(keys)!=10749 or any(counts[k]!=r["hbSb"] for k,r in reports.items()):
        raise ValueError("role edge totals do not match report counts")
    bills=sorted(edges,key=lambda b:(b[:2],int(b[2:])))
    validate_union(bills)
    if bills!=review["billUnion"]:
        raise ValueError("deduplicated union changed")
    return bills,edges

def names(ftp,path):
    return [posixpath.basename(x.rstrip("/")) for x in ftp.nlst(path)]

def plan(prior,output,github_output):
    bills,edges=read_cohort(prior)
    acq=c.Acquisition(output,{},prior)
    rows=[]
    listing={}
    report_receipts={}
    try:
        for ch in ("HB","SB"):
            chamber="house" if ch=="HB" else "senate"
            url="ftp://"+c.HOST+"/bills/86r/reports/"+chamber+"filed.htm"
            rec, data=acq.fetch(url,8*c.MIB,".html")
            official, all_measures=c.parse_filed(data,"86R",ch)
            selected={b for b in bills if b.startswith(ch)}
            if not selected<=set(official):
                raise ValueError("cohort bill absent from official filed report")
            report_receipts[ch]={"sourceUrl":url,"sha256":rec["sha256"],"allMeasures":all_measures,"filedHBorSB":len(official)}
            directory="/bills/86r/billhistory/"+chamber+"_bills"
            if acq.ftp is None:
                raise ValueError("no active FTP connection")
            groups=[]
            for name in names(acq.ftp,directory):
                match=re.fullmatch(ch+r"(\d{5})_"+ch+r"(\d{5})",name)
                if not match:
                    continue
                low,high=map(int,match.groups())
                if not 1<=low<=high<=99999 or high-low>100:
                    raise ValueError("invalid bill directory group")
                if any(low<=int(b[2:])<=high for b in selected):
                    groups.append((name,low,high))
            if not groups or len(groups)>80:
                raise ValueError("unexpected group count")
            found={}
            for group,low,high in groups:
                group_path=directory+"/"+group
                matched=[]
                for filename in names(acq.ftp,group_path):
                    m=re.fullmatch(ch+r"\s*0*([1-9]\d*)\.xml",filename,re.I)
                    if not m:
                        continue
                    number=int(m[1])
                    b=ch+str(number)
                    if b not in selected:
                        continue
                    if not low<=number<=high or b in found or filename!=ch+" "+str(number)+".xml":
                        raise ValueError("ambiguous targeted FTP filename")
                    path=group_path+"/"+filename
                    c.history_path({"bill":ch+" "+str(number),"number":number,"group":group,"path":path},"86R",ch)
                    found[b]=(group,path)
                    matched.append(filename)
                listing[group_path]={"observedAt":c.now(),"targetedFilenames":sorted(matched)}
                time.sleep(0.15)
            if set(found)!=selected:
                raise ValueError("missing targeted FTP identifiers: "+str(sorted(selected-set(found))[:30]))
            for b in bills:
                if b not in selected:
                    continue
                group,path=found[b]
                rows.append(dict(official[b],session="86R",chamber=ch,number=int(b[2:]),group=group,
                                 historyPath=path,historySourceUrl="ftp://"+c.HOST+path,
                                 filedReportSha256=rec["sha256"],filedReportUrl=url,
                                 cohortReportArtifact=REPORT_ARTIFACT,roleEdgeCount=len(edges[b])))
    finally:
        acq.close()
        c.dump(output/"filed-report-receipts.json",{"receipts":list(acq.receipts.values()),"reportCounts":report_receipts})
        c.dump(output/"targeted-directory-observations.json",listing)
    validate_union([r["bill"] for r in rows])
    if sum(r["roleEdgeCount"] for r in rows)!=10749:
        raise ValueError("role edge coverage changed")
    c.dump(output/"bill-plan.json",rows)
    digest=c.sha((output/"bill-plan.json").read_bytes())
    units=[]
    for ch,n in TARGET.items():
        for off in range(0,n,100):
            units.append({"chamber":ch,"offset":off,"limit":min(100,n-off)})
    if sum(x["limit"] for x in units)!=4775:
        raise ValueError("incomplete target partition")
    first=[x for x in units if x["offset"]<300]
    if sum(x["limit"] for x in first)!=600:
        raise ValueError("unexpected first wave")
    c.dump(output/"reconciliation.json",{"session":"86R","scope":"targeted-cohort-only","allBills":4775,
           "roleEdges":10749,"priorReportRun":REPORT_RUN,"priorReportArtifact":REPORT_ARTIFACT,
           "planSha256":digest,"unionSha256":UNION_SHA,"filedDenominators":FILED,"filedStatisticsSource":LRL_STATS,
           "targetedDenominators":TARGET,"allUnits":units,"firstWave":first})
    with github_output.open("a",encoding="utf-8") as out:
        out.write("matrix="+json.dumps({"include":first},separators=(",",":"))+"\n")
    print(json.dumps({"targetedBills":4775,"filedReference":7324,"roleEdges":10749,"firstWave":600,"planSha256":digest}))

def collect(plan_dir,output,chamber,offset,limit):
    raw=(plan_dir/"bill-plan.json").read_bytes()
    report=json.loads((plan_dir/"reconciliation.json").read_text())
    if (c.sha(raw)!=report["planSha256"] or report["allBills"]!=4775 or report["unionSha256"]!=UNION_SHA
            or report["priorReportArtifact"]!=REPORT_ARTIFACT):
        raise ValueError("wrong targeted plan")
    all_rows=json.loads(raw)
    validate_union([x["bill"] for x in all_rows])
    if not 1<=limit<=100 or {"chamber":chamber,"offset":offset,"limit":limit} not in report["firstWave"]:
        raise ValueError("unapproved work unit")
    rows=[x for x in all_rows if x["chamber"]==chamber][offset:offset+limit]
    if len(rows)!=limit:
        raise ValueError("incorrect work unit size")
    acq=c.Acquisition(output,{},plan_dir)
    results=[]
    try:
        for row in rows:
            result={"session":"86R","bill":row["bill"],"status":"unresolved","filedReportSha256":row["filedReportSha256"],
                    "cohortReportArtifact":REPORT_ARTIFACT,"roleEdgeCount":row["roleEdgeCount"]}
            results.append(result)
            try:
                if row["session"]!="86R" or row["bill"]!=chamber+str(row["number"]):
                    raise ValueError("wrong scoped bill")
                path=c.history_path({"number":row["number"],"group":row["group"],"bill":chamber+" "+str(row["number"]),"path":row["historyPath"]},"86R",chamber)
                if row["historySourceUrl"]!="ftp://"+c.HOST+path:
                    raise ValueError("wrong history URL")
                receipt,data=acq.fetch(row["historySourceUrl"],4*c.MIB,".xml")
                result["historySha256"]=receipt["sha256"]
                result.update(c.history(data,row))
                result["status"]="history_parsed_review_only"
                for version in result["versions"]:
                    version["status"]="unresolved"
                    version["attempts"]=[]
            except Exception as exc:
                result["reason"]=str(exc)[:250]
        for row,result in zip(rows,results):
            if result["status"]!="history_parsed_review_only":
                continue
            if acq.connection_hold or acq.requests>=c.MAX_REQUESTS or acq.total>=c.MAX_SHARD_BYTES or time.monotonic()>acq.deadline:
                result["textCollectionHold"]="bounded source hold"
                continue
            c.capture_versions(acq,row,result["versions"])
    finally:
        acq.close()
        versions=[v for x in results for v in x.get("versions",[])]
        summary={"session":"86R","chamber":chamber,"offset":offset,"targetBills":limit,
                 "historiesParsed":sum(x["status"]=="history_parsed_review_only" for x in results),
                 "completeTextBills":sum(bool(x.get("versions")) and all(v["status"].endswith("_retained_review_only") for v in x["versions"]) for x in results),
                 "actionRows":sum(len(x.get("actions",[])) for x in results),"versionPointers":len(versions),
                 "versionsRetained":sum(v["status"].endswith("_retained_review_only") for v in versions),
                 "versionHolds":sum(v["status"]=="unresolved" for v in versions),
                 "sourceReceipts":len(acq.receipts),"bytes":acq.total,"ftpAttempts":acq.requests}
        c.dump(output/"manifest.json",{"parserVersion":c.PARSER_VERSION,"scope":"86R cohort only; review stage",
                                       "planSha256":report["planSha256"],"summary":summary,"receipts":list(acq.receipts.values()),"bills":results})
        print(json.dumps(summary))

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("mode",choices=["plan","collect"])
    for flag in ("prior","plan","output","github-output"):
        p.add_argument("--"+flag,type=pathlib.Path,required=flag=="output")
    p.add_argument("--chamber",choices=["HB","SB"])
    p.add_argument("--offset",type=int,default=0)
    p.add_argument("--limit",type=int,default=100)
    a=p.parse_args()
    if a.mode=="plan":
        plan(a.prior,a.output,a.github_output)
    else:
        collect(a.plan,a.output,a.chamber,a.offset,a.limit)
