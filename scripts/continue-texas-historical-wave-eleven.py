#!/usr/bin/env python3
"""Wave 11: one bounded first-empty retry group per Texas session, through the existing bounded collectors."""
import argparse
from datetime import datetime, timezone, timedelta
import hashlib
import importlib.util
import json
from pathlib import Path

ARCHIVE = '907237085dc1a7fbc0f65a926bb928b3c9387bb6'
WAVE10 = '080e16095555419c18407585748314eefd2e3003'
MISSING_ARTIFACT = 17054388414
MAX_NEW_START_SECONDS = 45 * 60
BANDS = [('86R',2700,2800),('87R',3825,3925),('88R',3725,3825),('89R',3625,3725)]
PILOT_KEYS = {('86R',2700),('87R',3825),('88R',3725),('89R',3625)}


def need(ok, reason):
    if not ok:
        raise ValueError(reason)


def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()


def read(path):
    return json.loads(path.read_bytes())


def write(path,obj):
    path.write_text(json.dumps(obj,sort_keys=True,indent=2)+'\n')


def previous():
    spec=importlib.util.spec_from_file_location('previous_tx_public',Path(__file__).with_name('continue-texas-historical-bills.py'))
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def select(by, missing):
    """Prove every selected unit against exact official URLs, keys, ordinals and zero-attempt evidence."""
    bykey={}
    identities=set()
    for (session,chamber), rows in by.items():
        for offset,row in enumerate(rows):
            k=(session,chamber,offset)
            b=(session,row['bill'])
            need(b not in identities and row['session']==session and row['chamber']==chamber, 'Duplicate or off-plan public bill')
            identities.add(b)
            bykey[k]=row
    records={}
    seen_bill=set()
    for row in missing['missing']:
        k=(row['session'],row['chamber'],row['offset'])
        b=(row['session'],row['bill'])
        need(k in bykey and k not in records and b not in seen_bill and row['automaticFetch'] is False
             and row['bill']==bykey[k]['bill'] and row['historySourceUrl']==bykey[k]['historySourceUrl'],
             'Missing-only artifact does not bind one exact official bill or URL')
        records[k]=row
        seen_bill.add(b)
    units=[];targets=[]
    for session,lo,hi in BANDS:
        for o in range(lo,hi,100):
            n=min(100,hi-o)
            units.append(dict(session=session,chamber='HB',offset=o,limit=n,kind='connection-recovery'))
            for i in range(o,o+n):
                k=(session,'HB',i)
                hit=records.get(k)
                need(hit is not None and hit['selection']=='first_empty_connection_retry' and hit['status']=='missing_history_only'
                     and hit['attempts']==1 and hit['latestWave']==8 and hit['zeroReceiptUnit'] is True
                     and hit['lastUnit']==dict(session=session,chamber='HB',offset=o,limit=n,kind='new')
                     and len(hit['holds'])==1 and hit['holds'][0]['type']=='history'
                     and hit['holds'][0]['bill']==hit['bill'], 'Selected target is not an exact first-empty wave-nine key')
                targets.append(dict(session=session,chamber='HB',offset=i,bill=hit['bill'],historySourceUrl=hit['historySourceUrl']))
    pilot=[u for u in units if (u['session'],u['offset']) in PILOT_KEYS]
    rest=[u for u in units if u not in pilot]
    need(len(targets)==400 and len(units)==4 and len(pilot)==4 and not rest, 'Approved wave-eleven pilot scope differs')
    return units,pilot,rest,targets


def get(a):
    p=previous()
    by=p.get_plans(a.regular,a.older)
    return p,by


def gate(a):
    p,by=get(a)
    src=a.missing/'missing-only-targets.json'
    m=read(src)
    need(m['sourceWave']==WAVE10 and m['production'] is False and m['missingTotal']==len(m['missing'])==1721
         and m['completeRegular']==22517 and m['completeTargeted2019']==4229
         and m['selectionCounts']=={'first_empty_connection_retry':1200,
             'repeated_connection_hold':300,'individual_receipt_review_required':221}
         and m['officialBillPlans']=={'regular':p.c.PLAN_SHA,'targeted2019':p.OLD_PLAN},
         'Wrong exact missing-only artifact or official plan scope')
    units,pilot,rest,targets=select(by,m)
    at=datetime.now(timezone.utc)
    result={'schema':'texas-wave-eleven-first-empty-pilot-v1','archiveCommit':ARCHIVE,'missingArtifact':MISSING_ARTIFACT,
        'missingPlanSha256':sha(src),'sourceWave':WAVE10,'planSha256':p.c.PLAN_SHA,'86rPlanSha256':p.OLD_PLAN,
        'units':units,'pilotUnits':pilot,'remainingUnits':rest,'targets':targets,
        'sourceStartsClose':(at+timedelta(seconds=MAX_NEW_START_SECONDS)).isoformat(),
        'production':False,'forecastEligible':False,'namedVoteAdmission':False}
    a.output.mkdir(parents=True,exist_ok=False)
    write(a.output/'continuation-plan.json',result)
    with a.github_output.open('a') as f:
        f.write('pilot_matrix='+json.dumps({'include':pilot},separators=(',',':'))+'\n')
    print(json.dumps({'wave':'11','scope':'first_empty_pilot_only','targets':len(targets),'units':len(units),
        'pilotUnits':pilot,'remainingUnits':len(rest),'sourceStartsClose':result['sourceStartsClose'],
        'sourceMaxParallel':1,'readOnlyApplication':True}))


def approved(a,p):
    f=a.gate/'continuation-plan.json'
    x=read(f)
    need(x['schema']=='texas-wave-eleven-first-empty-pilot-v1' and x['archiveCommit']==ARCHIVE
         and x['sourceWave']==WAVE10 and x['missingArtifact']==MISSING_ARTIFACT
         and x['planSha256']==p.c.PLAN_SHA and x['86rPlanSha256']==p.OLD_PLAN and x['production'] is False
         and x['forecastEligible'] is False and x['namedVoteAdmission'] is False
         and len(x['targets'])==400 and len(x['units'])==4 and not x['remainingUnits'],
         'Wave authorization is not the verified bounded plan')
    return x,sha(f)


def verify_pilot(a):
    p,by=get(a)
    plan,digest=approved(a,p)
    need(len(plan['pilotUnits'])==4,'Expected four exact pilot shards')
    dirs={d.name:d for d in a.pilots.iterdir() if d.is_dir()}
    need(len(dirs)==4,'Unexpected pilot artifact census')
    counts_by=[]
    for u in plan['pilotUnits']:
        s,ch,o,n=(u[k] for k in ('session','chamber','offset','limit'))
        name=f'texas-history-wave-eleven-pilot-{s}-{ch}-{o}-{a.workflow_head}'
        need(name in dirs and n==100,'Pilot artifact name or unit mismatch')
        counts,holds,zero=p.verify_shard(dirs[name],by[s,ch][o:o+n],s,ch,o,p.OLD_PLAN if s=='86R' else p.c.PLAN_SHA)
        healthy = not zero and counts['sourceReceipts']>0 and counts['historiesParsed']*10>=9*n and counts['completeTextBills']*10>=8*n
        counts_by.append({'unit':u,'counts':dict(counts),'zeroReceiptRetry':zero,'holds':holds,'healthy':healthy})
    a.output.mkdir(parents=True,exist_ok=False)
    write(a.output/'pilot-pass.json',{'planSha256':digest,'workflowHead':a.workflow_head,
         'pilotUnits':counts_by,'sourceHealthPassed':all(row['healthy'] for row in counts_by),'production':False})
    print(json.dumps({'pilotVerified':True,'sourceHealthPassed':all(row['healthy'] for row in counts_by),'units':counts_by,'authorizedRemainder':len(plan['remainingUnits'])}))


def collect(a):
    p,by=get(a)
    plan,digest=approved(a,p)
    now=datetime.now(timezone.utc)
    close=datetime.fromisoformat(plan['sourceStartsClose'])
    need(close.tzinfo is not None,'Source cutoff has no UTC offset')
    u=p.unit(a.session,a.chamber,a.offset,a.limit,a.kind)
    windows=plan['pilotUnits'] if a.phase=='pilot' else plan['remainingUnits']
    need(u['kind']=='connection-recovery' and u['chamber']=='HB' and a.phase=='pilot' and windows.count(u)==1
         and 1<=u['limit']<=100, 'Unit not authorized in this first-empty pilot')
    rows=by[a.session,a.chamber][a.offset:a.offset+a.limit]
    selected=[x for x in plan['targets'] if x['session']==a.session and x['chamber']==a.chamber
              and a.offset<=x['offset']<a.offset+a.limit]
    need([(r['bill'],r['historySourceUrl']) for r in rows]
         ==[(r['bill'],r['historySourceUrl']) for r in selected], 'Collector unit drift against pinned official targets')
    if now>=close:
        a.output.mkdir(parents=True,exist_ok=False)
        write(a.output/'deferred-no-source-attempt.json',{'reason':'No unit started after the exact run cutoff',
              'unit':u,'targets':selected,'sourceAttempts':0,'production':False})
        print(json.dumps({'sourceCutoff':str(close),'unit':u,'sourceAttempts':0}))
        return
    p.collect(a)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode',choices=['gate','verify-pilot','collect'])
    for k in ['regular','older','missing','output','github-output','gate','prior','pilots','pilot-pass']:
        parser.add_argument('--'+k,type=Path)
    parser.add_argument('--phase',choices=['pilot'])
    parser.add_argument('--workflow-head')
    parser.add_argument('--session',choices=['86R','87R','88R','89R'])
    parser.add_argument('--chamber',choices=['HB'])
    parser.add_argument('--offset',type=int)
    parser.add_argument('--limit',type=int)
    parser.add_argument('--kind',choices=['connection-recovery'])
    a=parser.parse_args()
    {'gate':gate,'verify-pilot':verify_pilot,'collect':collect}[a.mode](a)
