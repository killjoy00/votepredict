#!/usr/bin/env python3
"""Exact replay of the completed 2,300-bill continuation; bounded next wave."""
import argparse
import collections
import importlib.util
import json
import pathlib
spec=importlib.util.spec_from_file_location('previous',pathlib.Path(__file__).with_name('continue-texas-historical-bills.py'))
p=importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)
SHA='b805eef36186a390c41d9d9cb061adec52aa65d4'
# This prior gate independently replayed 58 shards. Pin all its denominators
# and revalidate every new/recovery unit against the same exact plans.
PREVIOUS={'87r-89r-wave-two-including-recovery':{'targetBills':5101,'sourceReceipts':14356,'historiesParsed':4801,'actionRows':77155,'versionPointers':9555,'versionsRetained':9555,'completeTextBills':4801},'86r':{'targetBills':600,'sourceReceipts':1381,'historiesParsed':400,'actionRows':9712,'versionPointers':981,'versionsRetained':981,'completeTextBills':400}}
EXPECTED_EMPTY={('88R','SB',1225),('86R','HB',400),('86R','SB',300),('86R','HB',100),('86R','HB',200)}
def gate(a):
    by=p.get_plans(a.regular,a.older)
    prior=json.loads((a.previous_plan/'continuation-plan.json').read_text())
    assert prior['planSha256']==p.c.PLAN_SHA and prior['86rPlanSha256']==p.OLD_PLAN
    assert prior['priorTotals']==PREVIOUS and len(prior['verifiedShards'])==58 and len(prior['holds'])==500
    expected=[p.unit('87R','SB',625,100,'connection-recovery'),p.unit('88R','SB',525,100,'connection-recovery'),p.unit('89R','HB',1125,100,'connection-recovery'),p.unit('86R','HB',100,100,'connection-recovery'),p.unit('86R','HB',200,100,'connection-recovery')]
    expected += [p.unit(s,ch,o,100,'new') for s,ch in p.c.COUNTS for o in (1225,1325)]
    expected += [p.unit('86R',ch,o,100,'new') for ch in ('HB','SB') for o in (300,400,500)]
    key=lambda u:(u['session'],u['chamber'],u['offset'],u['limit'],u['kind'])
    assert sorted(map(key,prior['units']))==sorted(map(key,expected))
    actual_dirs={x.name for x in a.wave.iterdir() if x.is_dir()}
    expected_dirs={f"texas-history-continuation-{u['session']}-{u['chamber']}-{u['offset']}-{SHA}" for u in expected}
    assert actual_dirs==expected_dirs
    totals={'regular':collections.Counter(),'86r':collections.Counter()}
    retry=[]; deferred=[]; holds=[]; verified=[]; empty=set(); seen=set()
    for u in expected:
        s,ch,o,n,k=key(u)
        rows=by[s,ch][o:o+n]
        assert len(rows)==n
        for row in rows:
            b=(s,row['bill']);assert b not in seen;seen.add(b)
        directory=a.wave/f'texas-history-continuation-{s}-{ch}-{o}-{SHA}'
        counts,missing,zero=p.verify_shard(directory,rows,s,ch,o,p.OLD_PLAN if s=='86R' else p.c.PLAN_SHA)
        totals['86r' if s=='86R' else 'regular'].update(counts)
        holds.extend(missing)
        verified.append({'unit':u,'totals':dict(counts),'zeroReceiptRetry':zero})
        if zero:
            empty.add((s,ch,o))
            # One next retry for genuinely new empty shards. Repeated
            # connection failures are deferred rather than hammered again.
            if k=='new':retry.append(p.unit(s,ch,o,n,'connection-recovery'))
            else:deferred.append(u)
    assert len(seen)==2300 and empty==EXPECTED_EMPTY
    new=[p.unit(s,ch,o,100,'new') for s,ch in p.c.COUNTS for o in (1425,1525,1625,1725)]
    # The targeted 86R scope never expands to non-cohort bills.
    new += [p.unit('86R',ch,o,100,'new') for ch in ('HB','SB') for o in (600,700,800)]
    newkeys=set()
    for u in retry+new:
        s,ch,o,n,k=key(u);rows=by[s,ch][o:o+n];assert len(rows)==n
        for row in rows:
            b=(s,row['bill']);assert b not in newkeys and ((b in seen)==(k=='connection-recovery'));newkeys.add(b)
    a.output.mkdir(parents=True,exist_ok=False)
    current={'regularComplete':2249+PREVIOUS['87r-89r-wave-two-including-recovery']['completeTextBills']+totals['regular']['completeTextBills'],
             'targeted86rComplete':PREVIOUS['86r']['completeTextBills']+totals['86r']['completeTextBills']}
    result={'planSha256':p.c.PLAN_SHA,'86rPlanSha256':p.OLD_PLAN,'priorRun':49474280578,'priorTotals':{k:dict(v) for k,v in totals.items()},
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
