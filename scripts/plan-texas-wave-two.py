#!/usr/bin/env python3
"""Read back wave one, produce exact missing-only recovery plus next 4,800 IDs."""
import argparse
import collections
import importlib.util
import json
import pathlib
import re

spec = importlib.util.spec_from_file_location("collector", pathlib.Path(__file__).with_name("collect-texas-historical-bills.py"))
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)
WAVE_SHA = "21ac97e60901caec8ef6e38b1d398cc932ed4b66"
FAILED = {("87R", "HB", 225), ("88R", "SB", 225), ("89R", "HB", 125)}
PILOT_HOLD = {"session": "89R", "chamber": "SB", "offset": 22, "limit": 1, "kind": "pilot-recovery"}

def verify(plan_dir, first_plan, prior, wave_dir, output):
    raw = (plan_dir / "bill-plan.json").read_bytes()
    if c.sha(raw) != c.PLAN_SHA:
        raise ValueError("wrong exact filed universe")
    output.mkdir(parents=True, exist_ok=False)
    c.reconcile(prior, output / "reconstructed")
    if raw != (output / "reconstructed/bill-plan.json").read_bytes():
        raise ValueError("independently reconstructed universe changed")
    plan = json.loads(raw)
    old = json.loads((first_plan / "remaining-shards.json").read_text())
    pilot = json.loads((first_plan / "pilot-verification.json").read_text())
    if old["billPlanSha256"] != c.PLAN_SHA or pilot["planSha256"] != c.PLAN_SHA or pilot["counts"]["histories"] != 149:
        raise ValueError("wrong pilot checkpoint")
    if pilot["holds"] != [{"session":"89R","bill":"SB23","type":"history","reason":"no explicit filed action"}]:
        raise ValueError("pilot hold changed")
    by = {k:[row for row in plan if (row["session"],row["chamber"]) == k] for k in c.COUNTS}
    expected = {(s,ch,o): min(100,len(rows)-o) for (s,ch),rows in by.items() for o in range(25,len(rows),100)}
    if len(expected) != 239 or sum(expected.values()) != 23542:
        raise ValueError("bad remaining plan")
    old_keys = {(x["session"],x["chamber"],x["offset"]):x["limit"] for x in old["allRemaining"]}
    first_keys = {(s,ch,o) for s,ch,o in expected if o < 425}
    if old_keys != expected or len(old["allRemaining"]) != len(expected) or len(first_keys) != 24:
        raise ValueError("wave-one shard plan mismatch")
    if {(x["session"],x["chamber"],x["offset"]) for x in old["firstWave"]} != first_keys or len(old["firstWave"]) != 24:
        raise ValueError("first wave plan mismatch")
    totals = collections.Counter()
    recovery = [PILOT_HOLD]
    seen = set()
    failures = []
    for session,chamber,offset in sorted(first_keys):
        key=(session,chamber,offset)
        directory=wave_dir / f"texas-bill-batch-{session}-{chamber}-{offset}-{WAVE_SHA}"
        m=json.loads((directory/"manifest.json").read_text())
        summary=m["summary"]
        if m["planSha256"] != c.PLAN_SHA or (summary["session"],summary["chamber"],summary["offset"],summary["targetBills"]) != (session,chamber,offset,100):
            raise ValueError("wrong first wave manifest")
        rows=by[(session,chamber)][offset:offset+100]
        if len(m["bills"])!=100 or [x["bill"] for x in m["bills"]] != [row["bill"] for row in rows]:
            raise ValueError("wrong exact wave bill list")
        receipts={}
        for receipt in m["receipts"]:
            if not re.fullmatch(r"originals/[a-f0-9]{64}\.(xml|html|pdf)",receipt["path"]):
                raise ValueError("unsafe receipt path")
            data=(directory/receipt["path"]).read_bytes()
            if c.sha(data)!=receipt["sha256"] or len(data)!=receipt["bytes"] or receipt["sourceUrl"] in receipts:
                raise ValueError("receipt mismatch")
            receipts[receipt["sourceUrl"]]=receipt
        for bill,row in zip(m["bills"],rows):
            k=(session,bill["bill"])
            if k in seen or bill["session"]!=session or bill["filedReportSha256"]!=row["filedReportSha256"]:
                raise ValueError("duplicate or mismatched wave bill")
            seen.add(k)
            totals["targetBills"]+=1
            if key in FAILED:
                if receipts or bill["status"]!="unresolved" or bill["reason"]!="[Errno 111] Connection refused":
                    raise ValueError("failure cohort differs; refuse broad retry")
                failures.append({"session":session,"bill":bill["bill"],"reason":bill["reason"]})
                continue
            if bill["status"]!="history_parsed_review_only":
                raise ValueError("unexpected additional hold")
            receipt=receipts[row["historySourceUrl"]]
            if receipt["sha256"]!=bill["historySha256"]:
                raise ValueError("wrong history receipt")
            replay=c.history((directory/receipt["path"]).read_bytes(),row)
            if replay["actions"]!=bill["actions"] or len(replay["versions"])!=len(bill["versions"]):
                raise ValueError("history replay mismatch")
            totals["histories"]+=1
            totals["actions"]+=len(bill["actions"])
            for v, expected_version in zip(bill["versions"],replay["versions"]):
                if any(v.get(k)!=value for k,value in expected_version.items()) or not v["status"].endswith("_retained_review_only"):
                    raise ValueError("version pointer/hold mismatch")
                attempts=[a for a in v["attempts"] if a["status"]==v["status"]]
                if len(attempts)!=1 or receipts[attempts[0]["url"]]["sha256"]!=attempts[0]["sha256"]:
                    raise ValueError("missing version receipt")
                totals["versions"]+=1
        if key in FAILED:
            recovery.append({"session":session,"chamber":chamber,"offset":offset,"limit":100,"kind":"connection-recovery"})
    if len(seen)!=2400 or len(failures)!=300 or totals["histories"]!=2100 or totals["versions"]!=4084 or totals["actions"]!=34050:
        raise ValueError("first wave independently replayed totals mismatch")
    wave=[]
    for session,chamber,offset in sorted(expected,key=lambda k:(k[2],k[0],k[1])):
        if 425<=offset<1225:
            wave.append({"session":session,"chamber":chamber,"offset":offset,"limit":expected[(session,chamber,offset)],"kind":"new"})
    if len(wave)!=48 or sum(x["limit"] for x in wave)!=4800 or sum(x["limit"] for x in recovery)!=301:
        raise ValueError("wrong recovery or wave-two total")
    keys=set()
    for unit in recovery+wave:
        for row in by[(unit["session"],unit["chamber"])][unit["offset"]:unit["offset"]+unit["limit"]]:
            k=(row["session"],row["bill"])
            if k in keys:
                raise ValueError("overlapping new and recovery keys")
            keys.add(k)
            if unit["kind"]=="new" and k in seen:
                raise ValueError("new work overlaps prior wave")
    c.dump(output/"wave-two-plan.json",{"planSha256":c.PLAN_SHA,"priorWaveRun":49437235279,
                                       "priorWaveTotals":dict(totals),"priorWaveFailures":failures,
                                       "pilotHold":pilot["holds"][0],"recovery":recovery,"new":wave})
    print(json.dumps({"verifiedWaveOne":dict(totals),"retry":301,"new":4800,"units":52}))
    return json.dumps({"include":recovery+wave},separators=(",",":"))

if __name__=="__main__":
    ap=argparse.ArgumentParser()
    for flag in ("plan","first-plan","prior","wave","output","github-output"):
        ap.add_argument("--"+flag,required=True,type=pathlib.Path)
    args=ap.parse_args()
    matrix=verify(args.plan,args.first_plan,args.prior,args.wave,args.output)
    with args.github_output.open("a",encoding="utf-8") as out:
        out.write("matrix="+matrix+"\n")
