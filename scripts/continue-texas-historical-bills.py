#!/usr/bin/env python3
"""Replay every exact previous shard and collect a bounded nonoverlapping next wave.
No database, Vercel, forecast, or credentials. Retained source bytes are authoritative.
"""
import argparse
import collections
import importlib.util
import json
import pathlib
import re
import shutil

def load(name):
    spec=importlib.util.spec_from_file_location(name,pathlib.Path(__file__).with_name(name+'.py'))
    mod=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod
c=load('collect-texas-historical-bills')
old=load('collect-texas-86r-bill-histories')
REG_SHA='3b3ec85599facfa0ba3364a2f839b192eae45eea'
OLD_SHA='efdab27af7991308ee8b780d72c2363c5122bf55'
OLD_PLAN='67cc5a831ab10b1286d447b451db996b6be9abceb2f82035849e5ac7ff1c65a3'
RECOVERY=[('89R','SB',22,1,'pilot-recovery'),('87R','HB',225,100,'connection-recovery'),('88R','SB',225,100,'connection-recovery'),('89R','HB',125,100,'connection-recovery')]
REG_UNITS=RECOVERY+[(s,ch,o,100,'new') for (s,ch) in c.COUNTS for o in range(425,1225,100)]
OLD_UNITS=[('86R',ch,o,100,'new') for ch in ('HB','SB') for o in range(0,300,100)]

def verify_shard(directory,rows,session,chamber,offset,plan_sha):
    m=json.loads((directory/'manifest.json').read_text())
    summary=m['summary']
    assert m['planSha256']==plan_sha and (summary['session'],summary['chamber'],summary['offset'],summary['targetBills'])==(session,chamber,offset,len(rows))
    assert [b['bill'] for b in m['bills']]==[b['bill'] for b in rows]
    receipts={}
    for receipt in m['receipts']:
        path=receipt['path']
        if not re.fullmatch(r'originals/[a-f0-9]{64}\.(xml|html|pdf)',path):
            raise ValueError('Unsafe receipt path')
        body=(directory/path).read_bytes()
        if len(body)!=receipt['bytes'] or c.sha(body)!=receipt['sha256'] or receipt['sourceUrl'] in receipts:
            raise ValueError('Receipt hash or URL mismatch')
        if path.split('/')[1].split('.')[0]!=receipt['sha256']:
            raise ValueError('Non-content-addressed receipt')
        receipts[receipt['sourceUrl']]=receipt
    totals=collections.Counter(targetBills=len(rows),sourceReceipts=len(receipts))
    holds=[]
    for bill,row in zip(m['bills'],rows):
        assert bill['session']==session and bill['filedReportSha256']==row['filedReportSha256']
        if session=='86R':
            assert bill['roleEdgeCount']==row['roleEdgeCount']
        if bill['status']!='history_parsed_review_only':
            assert bill['status']=='unresolved' and bill.get('reason')
            holds.append({'session':session,'bill':bill['bill'],'type':'history','reason':bill['reason']})
            continue
        rec=receipts[row['historySourceUrl']]
        assert rec['sha256']==bill['historySha256']
        replay=c.history((directory/rec['path']).read_bytes(),row)
        assert replay['actions']==bill['actions'] and len(replay['versions'])==len(bill['versions'])
        totals['historiesParsed']+=1
        totals['actionRows']+=len(bill['actions'])
        versions=bill['versions']
        for v,p in zip(versions,replay['versions']):
            assert all(v.get(k)==value for k,value in p.items())
            totals['versionPointers']+=1
            if v['status'].endswith('_retained_review_only'):
                attempts=[a for a in v['attempts'] if a['status']==v['status']]
                assert len(attempts)==1 and receipts[attempts[0]['url']]['sha256']==attempts[0]['sha256']
                totals['versionsRetained']+=1
            else:
                assert v['status']=='unresolved'
                totals['versionHolds']+=1
                holds.append({'session':session,'bill':bill['bill'],'type':'version','pointer':p})
        if versions and all(v['status'].endswith('_retained_review_only') for v in versions):
            totals['completeTextBills']+=1
    for key in ('historiesParsed','actionRows','versionPointers','versionsRetained','versionHolds','completeTextBills','sourceReceipts','targetBills'):
        assert totals[key]==summary[key], 'Summary mismatch '+key
    # Do not re-request any shard with even one retained original. The next
    # missing-version-only recovery must use those receipts instead.
    retry=(len(receipts)==0 and totals['historiesParsed']==0 and len(holds)==len(rows)
           and all(re.search(r'connection|circuit|timed out|timeout|ftp|login',h['reason'],re.I) for h in holds))
    return totals,holds,retry

def unit(s,ch,o,n,kind):
    return {'session':s,'chamber':ch,'offset':o,'limit':n,'kind':kind}

def get_plans(reg,older):
    rb=(reg/'bill-plan.json').read_bytes()
    ob=(older/'bill-plan.json').read_bytes()
    if c.sha(rb)!=c.PLAN_SHA or c.sha(ob)!=OLD_PLAN:
        raise ValueError('Wrong pinned bill plan')
    plans=json.loads(rb)+json.loads(ob)
    by={(s,ch):[x for x in plans if x['session']==s and x['chamber']==ch] for s,ch in list(c.COUNTS)+[('86R','HB'),('86R','SB')]}
    assert {k:len(v) for k,v in by.items()}==c.COUNTS | {('86R','HB'):2990,('86R','SB'):1785}
    old.validate_union([x['bill'] for x in json.loads(ob)])
    assert sum(x['roleEdgeCount'] for x in json.loads(ob))==10749
    return by

def gate(a):
    by=get_plans(a.regular,a.older)
    total={}
    all_holds=[]
    next_units=[]
    seen=set()
    verified=[]
    for s,ch,o,n,k in REG_UNITS+OLD_UNITS:
        rows=by[s,ch][o:o+n]
        assert len(rows)==n
        sha=OLD_PLAN if s=='86R' else c.PLAN_SHA
        name=f'texas-86r-bills-{ch}-{o}-{OLD_SHA}' if s=='86R' else f'texas-bill-wave2-{k}-{s}-{ch}-{o}-{REG_SHA}'
        directory=(a.old_wave if s=='86R' else a.reg_wave)/name
        totals,holds,retry=verify_shard(directory,rows,s,ch,o,sha)
        for row in rows:
            key=(s,row['bill'])
            assert key not in seen
            seen.add(key)
        scope='86r' if s=='86R' else '87r-89r-wave-two-including-recovery'
        total.setdefault(scope,collections.Counter()).update(totals)
        all_holds.extend(holds)
        verified.append({'unit':unit(s,ch,o,n,k),'totals':dict(totals),'zeroReceiptRetry':retry})
        if retry:
            next_units.append(unit(s,ch,o,n,'connection-recovery'))
    assert len(seen)==5701 and len(verified)==58
    # Conservative next wave: 1,200 never-requested regular-session histories
    # plus 600 never-requested cohort-only 86R histories; all retries are empty.
    for s,ch in c.COUNTS:
        for o in (1225,1325):
            next_units.append(unit(s,ch,o,100,'new'))
    for ch in ('HB','SB'):
        for o in (300,400,500):
            next_units.append(unit('86R',ch,o,100,'new'))
    next_keys=set()
    for u in next_units:
        rows=by[u['session'],u['chamber']][u['offset']:u['offset']+u['limit']]
        assert len(rows)==u['limit']
        for row in rows:
            key=(row['session'],row['bill'])
            assert key not in next_keys and ((key in seen)==(u['kind']=='connection-recovery'))
            next_keys.add(key)
    a.output.mkdir(parents=True,exist_ok=False)
    result={'planSha256':c.PLAN_SHA,'86rPlanSha256':OLD_PLAN,'verifiedShards':verified,'priorTotals':{k:dict(v) for k,v in total.items()},'holds':all_holds,'units':next_units}
    c.dump(a.output/'continuation-plan.json',result)
    print(json.dumps({'priorTotals':result['priorTotals'],'holdCount':len(all_holds),'retryBills':sum(u['limit'] for u in next_units if u['kind']!='new'),'newBills':1800,'units':len(next_units)}))
    with a.github_output.open('a') as f:
        f.write('matrix='+json.dumps({'include':next_units},separators=(',',':'))+'\n')

def collect(a):
    by=get_plans(a.regular,a.older)
    approved=json.loads((a.gate/'continuation-plan.json').read_text())
    u=unit(a.session,a.chamber,a.offset,a.limit,a.kind)
    assert approved['planSha256']==c.PLAN_SHA and approved['86rPlanSha256']==OLD_PLAN and approved['units'].count(u)==1
    assert 1<=a.limit<=100 and len(by[a.session,a.chamber][a.offset:a.offset+a.limit])==a.limit
    if a.session=='86R':
        # Reuse the exact retained plan; change only the scratch work-unit
        # authorization, never the original cohort inventory or plan bytes.
        scratch=a.output.parent/'86r-authorized-plan'
        scratch.mkdir(parents=True,exist_ok=False)
        shutil.copyfile(a.older/'bill-plan.json',scratch/'bill-plan.json')
        manifest=json.loads((a.older/'reconciliation.json').read_text())
        manifest['firstWave']=[{'chamber':a.chamber,'offset':a.offset,'limit':a.limit}]
        c.dump(scratch/'reconciliation.json',manifest)
        old.collect(scratch,a.output,a.chamber,a.offset,a.limit)
    else:
        c.collect(a.prior,a.regular,a.output,a.session,a.chamber,a.offset,a.limit)

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('mode',choices=['gate','collect'])
    for flag in ('regular','older','reg-wave','old-wave','output','github-output','gate','prior'):
        p.add_argument('--'+flag,type=pathlib.Path,required=flag in ('regular','older','output'))
    p.add_argument('--session',choices=['86R','87R','88R','89R'])
    p.add_argument('--chamber',choices=['HB','SB'])
    p.add_argument('--offset',type=int)
    p.add_argument('--limit',type=int)
    p.add_argument('--kind',choices=['new','connection-recovery'])
    a=p.parse_args()
    (gate if a.mode=='gate' else collect)(a)
