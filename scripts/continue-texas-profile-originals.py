#!/usr/bin/env python3
"""Review-only continuation of exact Texas profile originals, no private input."""
import argparse
import collections
import importlib.util
import json
import pathlib
import re
import shutil
import time
import urllib.error
spec=importlib.util.spec_from_file_location('previous',pathlib.Path(__file__).with_name('collect-texas-profile-originals.py'))
p=importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)
f=p.f
SHA='28fd4be351228fc9496b09a6b01c6556e5efb99a'
MEMBERS_ELECT='https://www.lrl.texas.gov/legeLeaders/members/memberselect.cfm'
GOOD='original_retained_profile_parsed_review_only'
def dump(path,obj):
    path.write_text(json.dumps(obj,ensure_ascii=False,indent=2)+'\n')
def digest(body):return f.hashlib.sha256(body).hexdigest()
def load(directory,manifest_name):
    manifest=json.loads((directory/manifest_name).read_text())
    receipts={}
    for rec in manifest['receipts']:
        assert rec['label'] not in receipts and re.fullmatch(r'originals/[0-9a-f]{64}\.html',rec['path'])
        body=(directory/rec['path']).read_bytes()
        assert digest(body)==rec['sha256'] and len(body)==rec['bytes'] and rec['path']=='originals/'+rec['sha256']+'.html'
        receipts[rec['label']]=(rec,body)
    return receipts
def replay_profile(row,receipts):
    ident=row['lrlId'];rec,body=receipts['lrl-profile-'+str(ident)]
    assert rec['sourceUrl']==p.PROFILE+str(ident)==row['profileUrl']
    assert (rec['sha256'],rec['bytes'],rec['retrievedAt'])==(row['profileSourceSha256'],row['profileSourceBytes'],row['profileObservedAt'])
    replay=p.parse_profile(body,row['indexNames'])
    assert all(row[k]==v for k,v in replay.items())
    return rec,body
def gate(a):
    data=json.loads((a.previous/'profile-review.json').read_text())
    assert data['sourceRosterSha256']==p.PIN_CANVASS and data['priorCohortArtifact']==16836982098
    assert data['summary']['seats']==181 and data['summary']['candidateIdentityBindings']==155 and data['summary']['profilesParsed']==29
    roster=json.loads((a.foundation/'opening-roster-review.json').read_text())
    assert not roster['anchorFailures'] and roster['sourceSha256']==p.PIN_CANVASS
    rows=data['seats'];assert len(rows)==181 and len({x['seatKey'] for x in rows})==181
    for x,y in zip(rows,roster['seats']):
        assert all(x.get(k)==y.get(k) for k in ('seatKey','chamber','district','sourceName','party','status','sourceUrl','sourcePdfPage'))
        assert x['modelEligible'] is False and all(x[k] is None for k in ('certifiedOn','qualifiedOn','swornOn'))
    assert next(x for x in rows if x['seatKey']=='us-tx:90r:house:61')['qualificationHold']=='certificate_withheld_pending_recount'
    assert next(x for x in rows if x['seatKey']=='us-tx:90r:house:93')['qualificationHold']=='eligibility_and_sworn_status_hold'
    prior=load(a.previous,'profile-source-manifest.json')
    c=f.Collector(a.output)
    bound={x['lrlId'] for x in rows if 'lrlId' in x};assert len(bound)==155
    # Replay all successful originals before any new acquisition, copy only
    # exact verified original bytes. No successful profile is fetched again.
    for row in rows:
        if row.get('profileStatus')==GOOD:
            replay_profile(row,prior)
    assert sum(x.get('profileStatus')==GOOD for x in rows)==29
    for rec,body in prior.values():
        (a.output/rec['path']).write_bytes(body)
        c.receipts.append(rec);c.total_bytes+=len(body)
    # Official members-elect list can contain earlier-session entries. It is
    # identity discovery only: match a unique full normalized name, never
    # assume that its district or displayed service means 90R qualification.
    try:
        rec,path=c.http('members-elect-index-review',MEMBERS_ELECT)
        idx=p.members(path.read_bytes())
        byname=collections.defaultdict(set)
        for ident,labels in idx.items():
            for label in labels:byname[p.t.normalize(label)].add(ident)
        for row in rows:
            if 'lrlId' in row:continue
            ids=byname.get(p.t.normalize(row['sourceName']),set())
            if len(ids)!=1 or next(iter(ids)) in bound:
                row['membersElectIndexHold']='no_unique_unused_exact_name'
                continue
            ident=next(iter(ids));bound.add(ident)
            row.update(lrlId=ident,identityStatus='candidate_source_binding_review_only',identityMethod='unique_exact_members_elect_index_name_review',
                       indexSessions=[],indexNames=sorted(idx[ident]),profileUrl=p.PROFILE+str(ident),
                       identitySourceSha256=rec['sha256'],identitySourceUrl=MEMBERS_ELECT,profileStatus='not_requested')
    except Exception as exc:
        c.fail('members-elect-index-review',exc)
    pending=[row['seatKey'] for row in rows if 'lrlId' in row and row.get('profileStatus')!=GOOD]
    units=[{'unit':i//25,'seats':pending[i:i+25]} for i in range(0,len(pending),25)]
    assert len(pending)==len(set(pending)) and len(pending)<=152
    plan={'status':'provisional_review_only','sourceRosterSha256':p.PIN_CANVASS,'priorArtifact':16847939717,
          'priorProfilesReplayed':29,'candidateIdentityBindings':len(bound),'identityHolds':181-len(bound),'seats':rows,'units':units}
    dump(a.output/'profile-plan.json',plan)
    dump(a.output/'profile-source-manifest.json',{'receipts':c.receipts,'holds':c.failures})
    print(json.dumps({'priorProfilesReplayed':29,'candidateIdentityBindings':len(bound),'remainingBoundProfiles':len(pending),'identityHolds':181-len(bound),'units':len(units)}))
    with a.github_output.open('a') as out:
        out.write('matrix='+json.dumps({'include':[{'unit':u['unit']} for u in units]},separators=(',',':'))+'\n')
def collect(a):
    plan=json.loads((a.plan/'profile-plan.json').read_text());assert plan['priorArtifact']==16847939717
    assert plan['sourceRosterSha256']==p.PIN_CANVASS and plan['priorProfilesReplayed']==29
    units=[u for u in plan['units'] if u['unit']==a.unit];assert len(units)==1
    keys=units[0]['seats'];assert 1<=len(keys)<=25 and len(keys)==len(set(keys))
    by={r['seatKey']:r for r in plan['seats']}
    c=f.Collector(a.output);results=[];consecutive=0;source_hold=False;attempts=0;deadline=time.monotonic()+480
    for key in keys:
        row=dict(by[key]);assert row.get('profileStatus')!=GOOD and row['profileUrl']==p.PROFILE+str(row['lrlId'])
        # Remove old failure or partial-source state. Never convert it to
        # successful status without an independently verified new original.
        for field in ('profileHold','profileSourceSha256','profileSourceBytes','profileObservedAt','profileName','reportedTerms','termStatus'):
            row.pop(field,None)
        row['profileStatus']='bounded_source_hold'
        if not source_hold and consecutive<3 and time.monotonic()<deadline:
            attempts+=1
            try:
                rec,path=c.http('lrl-profile-'+str(row['lrlId']),row['profileUrl'])
                row.update(profileSourceSha256=rec['sha256'],profileSourceBytes=rec['bytes'],profileObservedAt=rec['retrievedAt'])
                row.update(p.parse_profile(path.read_bytes(),row['indexNames']))
                row['profileStatus']=GOOD;consecutive=0
            except Exception as exc:
                row['profileStatus']='profile_source_or_identity_hold';row['profileHold']=str(exc)[:200]
                c.fail('lrl-profile-'+str(row['lrlId']),exc);consecutive+=1
                if isinstance(exc,urllib.error.HTTPError) and exc.code in (401,403,429):source_hold=True
                time.sleep(3)
            time.sleep(.8)
        results.append(row)
    dump(a.output/'profile-shard.json',{'unit':a.unit,'seats':results,'attempts':attempts,'sourceHold':source_hold})
    dump(a.output/'profile-source-manifest.json',{'receipts':c.receipts,'holds':c.failures})
    print(json.dumps({'unit':a.unit,'target':len(keys),'attempts':attempts,'parsed':sum(x.get('profileStatus')==GOOD for x in results),'sourceHold':source_hold}))
def aggregate(a):
    plan=json.loads((a.plan/'profile-plan.json').read_text());assert plan['priorArtifact']==16847939717
    rows={r['seatKey']:r for r in plan['seats']};assert len(rows)==181
    c=f.Collector(a.output);prior=load(a.plan,'profile-source-manifest.json')
    for rec,body in prior.values():
        (a.output/rec['path']).write_bytes(body);c.receipts.append(rec)
    seen=set();labels=set(prior)
    for u in plan['units']:
        directory=a.shards/f'texas-profile-resume-unit-{u["unit"]}-{a.head}'
        data=json.loads((directory/'profile-shard.json').read_text())
        assert data['unit']==u['unit'] and [r['seatKey'] for r in data['seats']]==u['seats']
        receipts=load(directory,'profile-source-manifest.json')
        for r in data['seats']:
            key=r['seatKey'];assert key not in seen and rows[key].get('profileStatus')!=GOOD
            seen.add(key)
            for k in ('seatKey','sourceName','party','chamber','district','lrlId','identityStatus','identityMethod','indexNames','profileUrl','modelEligible','certifiedOn','qualifiedOn','swornOn','qualificationHold'):
                assert r.get(k)==rows[key].get(k)
            if r['profileStatus']==GOOD:replay_profile(r,receipts)
            rows[key]=r
        for label,(rec,body) in receipts.items():
            assert label not in labels;labels.add(label)
            (a.output/rec['path']).write_bytes(body);c.receipts.append(rec)
        c.failures.extend(json.loads((directory/'profile-source-manifest.json').read_text())['holds'])
    result=list(rows.values());assert len(result)==181
    good=sum(x.get('profileStatus')==GOOD for x in result);assert good>=29
    summary={'seats':181,'candidateIdentityBindings':sum('lrlId' in r for r in result),'profilesParsed':good,
             'profilesRetained':sum('profileSourceSha256' in r for r in result),
             'reportedTermRows':sum(len(x.get('reportedTerms',[])) for x in result),'identityHolds':sum('lrlId' not in r for r in result),
             'qualificationAdmitted':0,'profileStatuses':dict(collections.Counter(x.get('profileStatus','not_requested') for x in result))}
    dump(a.output/'profile-review.json',{'status':'provisional_review_only','sourceRosterSha256':p.PIN_CANVASS,'priorCohortArtifact':16836982098,'summary':summary,'seats':result})
    dump(a.output/'profile-source-manifest.json',{'receipts':c.receipts,'holds':c.failures})
    print(json.dumps(summary))
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('mode',choices=['gate','collect','aggregate'])
    for arg in ('previous','foundation','output','github-output','plan','shards'):
        ap.add_argument('--'+arg,type=pathlib.Path,required=arg=='output')
    ap.add_argument('--unit',type=int);ap.add_argument('--head')
    a=ap.parse_args();{'gate':gate,'collect':collect,'aggregate':aggregate}[a.mode](a)
