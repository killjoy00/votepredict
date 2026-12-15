#!/usr/bin/env python3
"""Review-only identity recovery from official LRL index and term receipts.
No inferred qualification or automatic historical/finance admission.
"""
import argparse
import collections
import importlib.util
import json
import pathlib
import re
import time
import urllib.error
from urllib.parse import urljoin,urlsplit,parse_qs
spec=importlib.util.spec_from_file_location('resume',pathlib.Path(__file__).with_name('continue-texas-profile-originals.py'))
q=importlib.util.module_from_spec(spec)
spec.loader.exec_module(q)
p=q.p
f=q.f
LRL='https://www.lrl.texas.gov/legeLeaders/members/'
INDEX=LRL+'partyListSession.cfm?leg=90'
GOOD=q.GOOD
SUFFIX={'jr','sr','ii','iii','iv','v'}
def tokens(name):
    return tuple(x for x in p.t.normalize(name).split() if x not in SUFFIX)
def strong(a,b):
    x,y=tokens(a),tokens(b)
    if len(x)<2 or len(y)<2:return False
    # Middle names, initials, punctuation and suffix variants only; do not
    # equate arbitrary nicknames or use a surname alone.
    if ''.join(x)==''.join(y):return True
    return x[-1]==y[-1] and x[0]==y[0] and (set(x)<=set(y) or set(y)<=set(x) or len(set(x)&set(y))>=2 and
           all(len(z)==1 or any(z==w or len(w)==1 and z.startswith(w) for w in y) for z in x[1:-1]) and
           all(len(z)==1 or any(z==w or len(w)==1 and z.startswith(w) for w in x) for z in y[1:-1]))
def index_links(body):
    result=collections.defaultdict(set)
    for href,label in p.t.links(body):
        u=urlsplit(urljoin(LRL,href.strip()))
        if u.scheme!='https' or u.hostname not in ('www.lrl.texas.gov','lrl.texas.gov') or u.path.lower()!='/legeleaders/members/memberdisplay.cfm':continue
        params=parse_qs(u.query)
        values=[v for k,vs in params.items() if k.lower()=='memberid' for v in vs]
        if len(values)==1 and re.fullmatch(r'\s*\d{1,9}\s*',values[0]) and label.strip():result[int(values[0])].add(label)
    return result
def term_match(term,row):
    party=term['reportedParty'].strip().lower()
    match_party=(row['party']=='REP' and party in ('r','rep','republican')) or (row['party']=='DEM' and party in ('d','dem','democrat','democratic'))
    return term['chamber']==row['chamber'] and term['district']==row['district'] and bool(re.search(r'\b90th\b',term['reportedLegislatures'])) and match_party
def main(a):
    old=json.loads((a.previous/'profile-review.json').read_text())
    assert old['sourceRosterSha256']==p.PIN_CANVASS and old['summary']['profilesParsed']==155 and old['summary']['reportedTermRows']==720
    rows=old['seats'];assert len(rows)==181 and len({r['seatKey'] for r in rows})==181
    prior=q.load(a.previous,'profile-source-manifest.json')
    for row in rows:
        if row.get('profileStatus')==GOOD:q.replay_profile(row,prior)
    known={r['lrlId'] for r in rows if r.get('profileStatus')==GOOD};assert len(known)==155
    foundation=p.read_receipts(a.foundation);cohort=p.read_receipts(a.cohort)
    roster=json.loads((a.foundation/'opening-roster-review.json').read_text())
    for row,seed in zip(rows,roster['seats']):
        assert all(row.get(k)==seed.get(k) for k in ('seatKey','chamber','district','sourceName','party','status','sourceUrl','sourcePdfPage'))
        assert not row['modelEligible'] and all(row[k] is None for k in ('certifiedOn','qualifiedOn','swornOn'))
    index_bytes=(a.cohort/'86r-source-indexes.json').read_bytes()
    assert q.digest(index_bytes)==p.complete.PINS['86r-source-indexes.json']
    idx=json.loads(index_bytes)['membership']['receipt']
    assert cohort[idx['label']][0]==idx
    source_indexes=[(cohort[idx['label']],86)]
    for leg in (87,88,89):source_indexes.append((foundation[f'{leg}r-lrl-membership'],leg))
    c=f.Collector(a.output)
    for rec,body in prior.values():
        (a.output/rec['path']).write_bytes(body);c.receipts.append(rec);c.total_bytes+=len(body)
    if '90r-lrl-membership-review' in prior:
        source_indexes.append((prior['90r-lrl-membership-review'],90))
    else:
        try:
            rec,path=c.http('90r-lrl-membership-hold-review',INDEX)
            source_indexes.append(((rec,path.read_bytes()),90))
        except Exception as exc:c.fail('90r-lrl-membership-hold-review',exc)
    if 'members-elect-index-review' in prior:source_indexes.append((prior['members-elect-index-review'],None))
    indexes=collections.defaultdict(lambda:collections.defaultdict(set))
    evidence=collections.defaultdict(list)
    for (rec,body),leg in source_indexes:
        assert rec['sourceUrl'].startswith(LRL)
        for ident,labels in index_links(body).items():
            indexes[ident][leg].update(labels)
            evidence[ident].append({'sourceUrl':rec['sourceUrl'],'sha256':rec['sha256'],'session':leg,'labels':sorted(labels)})
    candidates=[];attempts=0;consecutive=0;source_hold=False;cache={}
    for row in rows:
        if row.get('profileStatus')==GOOD:continue
        assert 'lrlId' not in row
        source=row['sourceName'];match=[]
        for ident,by_leg in indexes.items():
            if ident in known:continue
            labels={n for names in by_leg.values() for n in names}
            if any(strong(source,n) for n in labels):
                match.append((ident,labels,by_leg))
        record={'seatKey':row['seatKey'],'sourceName':source,'candidateCount':len(match),'candidates':[]}
        # Never pick one ambiguous match merely because an arbitrary
        # source request cap was reached.
        if len(match)>3:
            record['status']='too_many_candidate_matches_hold';candidates.append(record);continue
        qualifying=[]
        for ident,labels,by_leg in match:
            info={'lrlId':ident,'indexNames':sorted(labels),'identitySources':evidence[ident],
                  'profileUrl':p.PROFILE+str(ident)}
            if ident in cache:
                data=cache[ident]
            elif attempts>=60 or source_hold or consecutive>=3:
                info['status']='bounded_source_hold';record['candidates'].append(info);continue
            else:
                attempts+=1
                try:
                    rec,path=c.http('lrl-profile-hold-'+str(ident),info['profileUrl'])
                    parsed=p.parse_profile(path.read_bytes(),labels)
                    data={**parsed,'profileSourceSha256':rec['sha256'],'profileSourceBytes':rec['bytes'],'profileObservedAt':rec['retrievedAt']}
                    cache[ident]=data;consecutive=0
                except Exception as exc:
                    c.fail('lrl-profile-hold-'+str(ident),exc);data=None;cache[ident]=None;consecutive+=1
                    if isinstance(exc,urllib.error.HTTPError) and exc.code in (401,403,429):source_hold=True
                    time.sleep(2)
                time.sleep(.8)
            if data is None:
                info['status']='profile_source_or_heading_hold';record['candidates'].append(info);continue
            terms=[term for term in data['reportedTerms'] if term_match(term,row)]
            info.update(status='candidate_profile_review_only',profileSourceSha256=data['profileSourceSha256'],matching90RTerms=terms)
            record['candidates'].append(info)
            if terms and strong(source,data['profileName']) and (90 in by_leg or any(term_match(term,row) for term in data['reportedTerms'])):
                qualifying.append((ident,labels,by_leg,data))
        if len(qualifying)==1 and len(match)==1:
            ident,labels,by_leg,data=qualifying[0]
            # This remains provisional identity review; an explicit 90R
            # source term does NOT establish a sworn or certified roster.
            known.add(ident);row.update(lrlId=ident,identityStatus='candidate_source_binding_review_only',
                identityMethod='strong_full_name_variant_and_explicit_90r_chamber_district_party_term',
                indexNames=sorted(labels),indexSessions=sorted(k for k in by_leg if k is not None),profileUrl=p.PROFILE+str(ident),
                identitySources=evidence[ident],profileStatus=GOOD,**data)
            record['status']='candidate_binding_with_explicit_term_review_only'
        else:record['status']='identity_evidence_hold'
        candidates.append(record)
    assert len(candidates)==26 and len(rows)==181
    good=sum(r.get('profileStatus')==GOOD for r in rows)
    assert len(known)==good and good>=155
    summary={'seats':181,'candidateIdentityBindings':good,'profilesParsed':good,'newCandidateBindings':good-155,
             'reportedTermRows':sum(len(r.get('reportedTerms',[])) for r in rows),'identityHolds':181-good,'qualificationAdmitted':0,
             'newProfileAttempts':attempts,'sourceHold':source_hold}
    q.dump(a.output/'profile-review.json',{'status':'provisional_review_only','sourceRosterSha256':p.PIN_CANVASS,'priorCohortArtifact':16836982098,
           'summary':summary,'seats':rows})
    q.dump(a.output/'identity-hold-review.json',{'scope':'26 previous identity holds; candidate evidence not final membership','candidates':candidates})
    q.dump(a.output/'profile-source-manifest.json',{'receipts':c.receipts,'holds':c.failures})
    print(json.dumps(summary))
    # Candidate seat keys and names are public official candidate information.
    # Do not output finance IDs or any private ledger records.
    print(json.dumps({'remainingIdentityHolds':[{'seatKey':x['seatKey'],'sourceName':x['sourceName'],'candidateCount':x['candidateCount'],'candidateNames':[y['indexNames'] for y in x['candidates']]} for x in candidates if x['status']!='candidate_binding_with_explicit_term_review_only']},ensure_ascii=False))
if __name__=='__main__':
    a=argparse.ArgumentParser()
    for k in ('previous','foundation','cohort','output'):a.add_argument('--'+k,type=pathlib.Path,required=True)
    main(a.parse_args())
