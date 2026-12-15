#!/usr/bin/env python3
"""Replay wave six and launch a disjoint bounded next wave, retaining holds."""
import argparse
import collections
import importlib.util
import json
import pathlib
spec=importlib.util.spec_from_file_location('previous',pathlib.Path(__file__).with_name('continue-texas-historical-bills.py'))
p=importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)
SHA='f2faf31bc07b5eead99ba2091e436532d00ebb7a'
PREVIOUS={'regular':{'targetBills':2900,'sourceReceipts':7665,'historiesParsed':2531,'actionRows':41472,'versionPointers':5065,'versionsRetained':5065,'completeTextBills':2531},'86r':{'targetBills':600,'sourceReceipts':2042,'historiesParsed':600,'actionRows':12624,'versionPointers':1442,'versionsRetained':1442,'completeTextBills':600}}
EXPECTED_EMPTY={('86R','SB',1300),('89R','HB',2525),('88R','HB',2725)}
def gate(a):
    by=p.get_plans(a.regular,a.older)
    prior=json.loads((a.previous_plan/'continuation-plan.json').read_text())
    assert prior['planSha256']==p.c.PLAN_SHA and prior['86rPlanSha256']==p.OLD_PLAN and prior['priorRun']==49587491736
    assert prior['priorTotals']==PREVIOUS and prior['cumulativeComplete']=={'regularComplete':12979,'targeted86rComplete':2200}
    assert len(prior['verifiedShards'])==35 and len(prior['repeatedConnectionHolds'])==2
    expected=[p.unit(s,ch,o,100,'connection-recovery') for s,ch,o in [('88R','SB',2125),('88R','HB',2125),('87R','SB',1825)]]
    expected += [p.unit(s,ch,o,min(100,len(by[s,ch])-o),'new') for s,ch in p.c.COUNTS for o in range(2225,min(2825,len(by[s,ch])),100)]
    expected += [p.unit('86R',ch,o,min(100,len(by['86R',ch])-o),'new') for ch in ('HB','SB') for o in range(1200,min(1600,len(by['86R',ch])),100)]
    key=lambda u:(u['session'],u['chamber'],u['offset'],u['limit'],u['kind'])
    assert sorted(map(key,prior['units']))==sorted(map(key,expected))
    assert {x.name for x in a.wave.iterdir() if x.is_dir()}=={f"texas-history-wave-six-{u['session']}-{u['chamber']}-{u['offset']}-{SHA}" for u in expected}
    totals={'regular':collections.Counter(),'86r':collections.Counter()}
    retry=[];deferred=list(prior['repeatedConnectionHolds']);holds=[];verified=[];empty=set();seen=set()
    for u in expected:
        s,ch,o,n,k=key(u);rows=by[s,ch][o:o+n];assert len(rows)==n
        for row in rows:
            b=(s,row['bill']);assert b not in seen;seen.add(b)
        directory=a.wave/f'texas-history-wave-six-{s}-{ch}-{o}-{SHA}'
        counts,missing,zero=p.verify_shard(directory,rows,s,ch,o,p.OLD_PLAN if s=='86R' else p.c.PLAN_SHA)
        totals['86r' if s=='86R' else 'regular'].update(counts)
        holds.extend(missing);verified.append({'unit':u,'totals':dict(counts),'zeroReceiptRetry':zero})
        if zero:
            empty.add((s,ch,o))
            if k=='new':retry.append(p.unit(s,ch,o,n,'connection-recovery'))
            else:deferred.append(u)
    assert len(seen)==3939 and empty==EXPECTED_EMPTY
    # Finish the short Senate cohorts without inventing beyond-denominator
    # rows. All other ranges are new; the exact previous unit set is frozen.
    new=[p.unit(s,ch,o,min(100,len(by[s,ch])-o),'new')
         for s,ch in p.c.COUNTS for o in range(2825,min(3625,len(by[s,ch])),100)]
    new += [p.unit('86R',ch,o,min(100,len(by['86R',ch])-o),'new')
            for ch in ('HB','SB') for o in range(1600,min(2400,len(by['86R',ch])),100)]
    assert sum(u['limit'] for u in new)==3635
    newkeys=set()
    for u in retry+new:
        s,ch,o,n,k=key(u);rows=by[s,ch][o:o+n];assert len(rows)==n
        for row in rows:
            b=(s,row['bill']);assert b not in newkeys and ((b in seen)==(k=='connection-recovery'));newkeys.add(b)
    a.output.mkdir(parents=True,exist_ok=False)
    current={'regularComplete':12979+totals['regular']['completeTextBills'],'targeted86rComplete':2200+totals['86r']['completeTextBills']}
    result={'planSha256':p.c.PLAN_SHA,'86rPlanSha256':p.OLD_PLAN,'priorRun':49612077031,'priorTotals':{k:dict(v) for k,v in totals.items()},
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
