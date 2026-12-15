#!/usr/bin/env python3
"""Replay wave four and launch a disjoint bounded next wave, retaining holds."""
import argparse
import collections
import importlib.util
import json
import pathlib
spec=importlib.util.spec_from_file_location('previous',pathlib.Path(__file__).with_name('continue-texas-historical-bills.py'))
p=importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)
SHA='0cc65463179ebd06061a2bd309efac3ed38933bd'
PREVIOUS={'regular':{'targetBills':1500,'sourceReceipts':4378,'historiesParsed':1398,'actionRows':24896,'versionPointers':2978,'versionsRetained':2978,'completeTextBills':1398},'86r':{'targetBills':800,'sourceReceipts':1438,'historiesParsed':400,'actionRows':9670,'versionPointers':1038,'versionsRetained':1038,'completeTextBills':400}}
EXPECTED_EMPTY={('89R','SB',1625),('88R','HB',1425),('88R','HB',1725),('87R','SB',1725),('87R','HB',1625)}
def gate(a):
    by=p.get_plans(a.regular,a.older)
    prior=json.loads((a.previous_plan/'continuation-plan.json').read_text())
    assert prior['planSha256']==p.c.PLAN_SHA and prior['86rPlanSha256']==p.OLD_PLAN and prior['priorRun']==49474280578
    assert prior['priorTotals']==PREVIOUS and prior['cumulativeComplete']=={'regularComplete':8448,'targeted86rComplete':800}
    assert len(prior['verifiedShards'])==23 and len(prior['repeatedConnectionHolds'])==2
    expected=[p.unit('88R','SB',1225,100,'connection-recovery'),p.unit('86R','HB',400,100,'connection-recovery'),p.unit('86R','SB',300,100,'connection-recovery')]
    expected += [p.unit(s,ch,o,100,'new') for s,ch in p.c.COUNTS for o in (1425,1525,1625,1725)]
    expected += [p.unit('86R',ch,o,100,'new') for ch in ('HB','SB') for o in (600,700,800)]
    key=lambda u:(u['session'],u['chamber'],u['offset'],u['limit'],u['kind'])
    assert sorted(map(key,prior['units']))==sorted(map(key,expected))
    assert {x.name for x in a.wave.iterdir() if x.is_dir()}=={f"texas-history-wave-four-{u['session']}-{u['chamber']}-{u['offset']}-{SHA}" for u in expected}
    totals={'regular':collections.Counter(),'86r':collections.Counter()}
    retry=[];deferred=list(prior['repeatedConnectionHolds']);holds=[];verified=[];empty=set();seen=set()
    for u in expected:
        s,ch,o,n,k=key(u);rows=by[s,ch][o:o+n];assert len(rows)==n
        for row in rows:
            b=(s,row['bill']);assert b not in seen;seen.add(b)
        directory=a.wave/f'texas-history-wave-four-{s}-{ch}-{o}-{SHA}'
        counts,missing,zero=p.verify_shard(directory,rows,s,ch,o,p.OLD_PLAN if s=='86R' else p.c.PLAN_SHA)
        totals['86r' if s=='86R' else 'regular'].update(counts)
        holds.extend(missing);verified.append({'unit':u,'totals':dict(counts),'zeroReceiptRetry':zero})
        if zero:
            empty.add((s,ch,o))
            if k=='new':retry.append(p.unit(s,ch,o,n,'connection-recovery'))
            else:deferred.append(u)
    assert len(seen)==3300 and empty==EXPECTED_EMPTY
    new=[p.unit(s,ch,o,100,'new') for s,ch in p.c.COUNTS for o in (1825,1925,2025,2125)]
    new += [p.unit('86R',ch,o,100,'new') for ch in ('HB','SB') for o in (900,1000,1100)]
    newkeys=set()
    for u in retry+new:
        s,ch,o,n,k=key(u);rows=by[s,ch][o:o+n];assert len(rows)==n
        for row in rows:
            b=(s,row['bill']);assert b not in newkeys and ((b in seen)==(k=='connection-recovery'));newkeys.add(b)
    a.output.mkdir(parents=True,exist_ok=False)
    current={'regularComplete':8448+totals['regular']['completeTextBills'],'targeted86rComplete':800+totals['86r']['completeTextBills']}
    result={'planSha256':p.c.PLAN_SHA,'86rPlanSha256':p.OLD_PLAN,'priorRun':49562907690,'priorTotals':{k:dict(v) for k,v in totals.items()},
            'cumulativeComplete':current,'verifiedShards':verified,'holds':holds,'repeatedConnectionHolds':deferred,'units':retry+new}
    p.c.dump(a.output/'continuation-plan.json',result)
    print(json.dumps({'priorTotals':result['priorTotals'],'cumulativeComplete':current,'newBills':3000,'retryBills':sum(u['limit'] for u in retry),'repeatedConnectionHolds':sum(u['limit'] for u in deferred),'units':len(retry+new)}))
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
