#!/usr/bin/env python3
"""Replay wave five and launch a disjoint bounded next wave, retaining holds."""
import argparse
import collections
import importlib.util
import json
import pathlib
spec=importlib.util.spec_from_file_location('previous',pathlib.Path(__file__).with_name('continue-texas-historical-bills.py'))
p=importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)
SHA='ceb3f52e081cb5afbba4a8a623eab0d0f19c7b0e'
PREVIOUS={'regular':{'targetBills':2500,'sourceReceipts':6124,'historiesParsed':2000,'actionRows':34258,'versionPointers':4124,'versionsRetained':4124,'completeTextBills':2000},'86r':{'targetBills':800,'sourceReceipts':2724,'historiesParsed':800,'actionRows':16733,'versionPointers':1924,'versionsRetained':1924,'completeTextBills':800}}
EXPECTED_EMPTY={('88R','SB',2125),('88R','HB',2125),('87R','SB',1825)}
def gate(a):
    by=p.get_plans(a.regular,a.older)
    prior=json.loads((a.previous_plan/'continuation-plan.json').read_text())
    assert prior['planSha256']==p.c.PLAN_SHA and prior['86rPlanSha256']==p.OLD_PLAN and prior['priorRun']==49562907690
    assert prior['priorTotals']==PREVIOUS and prior['cumulativeComplete']=={'regularComplete':10448,'targeted86rComplete':1600}
    assert len(prior['verifiedShards'])==33 and len(prior['repeatedConnectionHolds'])==2
    expected=[p.unit(s,ch,o,100,'connection-recovery') for s,ch,o in [('89R','SB',1625),('88R','HB',1425),('88R','HB',1725),('87R','SB',1725),('87R','HB',1625)]]
    expected += [p.unit(s,ch,o,100,'new') for s,ch in p.c.COUNTS for o in (1825,1925,2025,2125)]
    expected += [p.unit('86R',ch,o,100,'new') for ch in ('HB','SB') for o in (900,1000,1100)]
    key=lambda u:(u['session'],u['chamber'],u['offset'],u['limit'],u['kind'])
    assert sorted(map(key,prior['units']))==sorted(map(key,expected))
    assert {x.name for x in a.wave.iterdir() if x.is_dir()}=={f"texas-history-wave-five-{u['session']}-{u['chamber']}-{u['offset']}-{SHA}" for u in expected}
    totals={'regular':collections.Counter(),'86r':collections.Counter()}
    retry=[];deferred=list(prior['repeatedConnectionHolds']);holds=[];verified=[];empty=set();seen=set()
    for u in expected:
        s,ch,o,n,k=key(u);rows=by[s,ch][o:o+n];assert len(rows)==n
        for row in rows:
            b=(s,row['bill']);assert b not in seen;seen.add(b)
        directory=a.wave/f'texas-history-wave-five-{s}-{ch}-{o}-{SHA}'
        counts,missing,zero=p.verify_shard(directory,rows,s,ch,o,p.OLD_PLAN if s=='86R' else p.c.PLAN_SHA)
        totals['86r' if s=='86R' else 'regular'].update(counts)
        holds.extend(missing);verified.append({'unit':u,'totals':dict(counts),'zeroReceiptRetry':zero})
        if zero:
            empty.add((s,ch,o))
            if k=='new':retry.append(p.unit(s,ch,o,n,'connection-recovery'))
            else:deferred.append(u)
    assert len(seen)==3500 and empty==EXPECTED_EMPTY
    # Finish the short Senate cohorts without inventing beyond-denominator
    # rows. All other ranges are new; the exact previous unit set is frozen.
    new=[p.unit(s,ch,o,min(100,len(by[s,ch])-o),'new')
         for s,ch in p.c.COUNTS for o in range(2225,min(2825,len(by[s,ch])),100)]
    new += [p.unit('86R',ch,o,min(100,len(by['86R',ch])-o),'new')
            for ch in ('HB','SB') for o in range(1200,min(1600,len(by['86R',ch])),100)]
    assert sum(u['limit'] for u in new)==3639
    newkeys=set()
    for u in retry+new:
        s,ch,o,n,k=key(u);rows=by[s,ch][o:o+n];assert len(rows)==n
        for row in rows:
            b=(s,row['bill']);assert b not in newkeys and ((b in seen)==(k=='connection-recovery'));newkeys.add(b)
    a.output.mkdir(parents=True,exist_ok=False)
    current={'regularComplete':10448+totals['regular']['completeTextBills'],'targeted86rComplete':1600+totals['86r']['completeTextBills']}
    result={'planSha256':p.c.PLAN_SHA,'86rPlanSha256':p.OLD_PLAN,'priorRun':49587491736,'priorTotals':{k:dict(v) for k,v in totals.items()},
            'cumulativeComplete':current,'verifiedShards':verified,'holds':holds,'repeatedConnectionHolds':deferred,'units':retry+new}
    p.c.dump(a.output/'continuation-plan.json',result)
    print(json.dumps({'priorTotals':result['priorTotals'],'cumulativeComplete':current,'newBills':sum(u['limit'] for u in new),'retryBills':sum(u['limit'] for u in retry),'repeatedConnectionHolds':sum(u['limit'] for u in deferred),'units':len(retry+new)}))
    with a.github_output.open('a') as f:f.write('matrix='+json.dumps({'include':retry+new},separators=(',',':'))+'\n')
if __name__=='__main__':
    a=argparse.ArgumentParser()
    a.add_argument('mode',choices=['gate','collect'])
    for flag in ('regular','older','previous-plan','wave','output','github-output','gate','prior'):
        a.add_argument('--'+flag,type=pathlib.Path,required=flag in ('regular','older','output'))
    a.add_argument('--session',choices=['86R','87R','88R','89R'])
    a.add_argument('--chamber',choices=['HB','SB'])
    a.add_argument('--offset',type=int)
    a.add_argument('--limit',type=int)
    a.add_argument('--kind',choices=['new','connection-recovery'])
    args=a.parse_args()
    (gate if args.mode=='gate' else p.collect)(args)
