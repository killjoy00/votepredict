#!/usr/bin/env python3
"""Reconcile held Texas candidate identities using retained sources only."""
import argparse
import collections
import importlib.util
import json
import pathlib
import re
spec=importlib.util.spec_from_file_location('hold',pathlib.Path(__file__).with_name('review-texas-identity-holds.py'))
h=importlib.util.module_from_spec(spec);spec.loader.exec_module(h)
q=h.q;p=h.p
GOOD=q.GOOD
def aliases(name):
    # Only aliases explicitly present in the source name, not invented nicknames.
    values={name}
    for m in re.finditer(r'"([^"]+)"',name):
        tail=name[m.end():].strip()
        if tail:values.add(m.group(1)+' '+tail)
    values.add(re.sub(r'"[^"]+"',' ',name))
    return values
def name_match(a,b):
    return any(h.strong(x,y) for x in aliases(a) for y in aliases(b))
def matches_prior(term,row):
    party=term['reportedParty'].strip().lower()
    party_ok=(row['party']=='REP' and party in ('r','rep','republican')) or (row['party']=='DEM' and party in ('d','dem','democrat','democratic'))
    return term['chamber']==row['chamber'] and term['district']==row['district'] and party_ok and bool(re.search(r'\b(?:89th|90th)\b',term['reportedLegislatures']))
def main(a):
    data=json.loads((a.prior/'profile-review.json').read_text())
    previous=json.loads((a.prior/'identity-hold-review.json').read_text())
    assert data['sourceRosterSha256']==p.PIN_CANVASS and data['summary']['profilesParsed']==155 and data['summary']['identityHolds']==26
    assert data['summary']['newCandidateBindings']==0 and len(previous['candidates'])==26
    receipts=q.load(a.prior,'profile-source-manifest.json')
    rows=data['seats'];assert len(rows)==181 and len({r['seatKey'] for r in rows})==181
    roster=json.loads((a.foundation/'opening-roster-review.json').read_text())
    assert roster['sourceSha256']==p.PIN_CANVASS and not roster['anchorFailures']
    base=p.read_receipts(a.foundation);cohort=p.read_receipts(a.cohort)
    idx_bytes=(a.cohort/'86r-source-indexes.json').read_bytes()
    assert q.digest(idx_bytes)==p.complete.PINS['86r-source-indexes.json']
    idx=json.loads(idx_bytes)['membership']['receipt']
    assert cohort[idx['label']][0]==idx
    source_indexes=[(cohort[idx['label']],86)]+[(base[f'{leg}r-lrl-membership'],leg) for leg in (87,88,89)]
    for label,leg in [('90r-lrl-membership-review',90),('90r-lrl-membership-hold-review',90),('members-elect-index-review',None)]:
        if label in receipts:source_indexes.append((receipts[label],leg))
    indexes=collections.defaultdict(lambda:collections.defaultdict(set));evidence=collections.defaultdict(list)
    for (rec,body),leg in source_indexes:
        assert rec['sourceUrl'].startswith(h.LRL)
        for ident,names in h.index_links(body).items():
            indexes[ident][leg].update(names);evidence[ident].append({'sourceUrl':rec['sourceUrl'],'sha256':rec['sha256'],'session':leg,'labels':sorted(names)})
    used=set();initial=[]
    for row,seed in zip(rows,roster['seats']):
        assert all(row.get(k)==seed.get(k) for k in ('seatKey','chamber','district','sourceName','party','status','sourceUrl','sourcePdfPage'))
        assert row['modelEligible'] is False and all(row[k] is None for k in ('certifiedOn','qualifiedOn','swornOn'))
        if row.get('profileStatus')==GOOD:
            q.replay_profile(row,receipts);used.add(row['lrlId']);initial.append(row)
    assert len(initial)==len(used)==155
    # Candidate source capture labels are distinct from prior accepted profiles.
    # No source request or re-fetch is needed for the 20 previously retained pages.
    audit=[];new=0
    for row in rows:
        if row.get('profileStatus')==GOOD:continue
        matching=[]
        for ident,by_leg in indexes.items():
            if ident in used:continue
            labels={x for names in by_leg.values() for x in names}
            if any(name_match(row['sourceName'],label) for label in labels):
                matching.append((ident,labels,by_leg))
        result={'seatKey':row['seatKey'],'sourceName':row['sourceName'],'candidateCount':len(matching),'candidates':[]}
        for ident,labels,by_leg in matching:
            candidate={'lrlId':ident,'indexNames':sorted(labels),'identitySources':evidence[ident]}
            label='lrl-profile-hold-'+str(ident)
            if label not in receipts:
                candidate['status']='exact_candidate_profile_original_not_retained'
            else:
                rec,body=receipts[label]
                assert rec['sourceUrl']==p.PROFILE+str(ident)
                try:parsed=p.parse_profile(body,labels)
                except Exception as exc:
                    candidate.update(status='profile_heading_or_layout_hold',reason=str(exc)[:200])
                else:
                    term=[x for x in parsed['reportedTerms'] if matches_prior(x,row)]
                    candidate.update(profileSourceSha256=rec['sha256'],profileName=parsed['profileName'],matchingPriorOrNewTerm=term,
                                     status='corroborated_same_seat_service' if term and name_match(row['sourceName'],parsed['profileName']) else 'name_only_or_no_matching_service_hold')
                    if len(matching)==1 and candidate['status']=='corroborated_same_seat_service':
                        assert ident not in used
                        # A name variant plus explicit same-seat 89R/90R
                        # service corroborates provisional identity, not a new
                        # term, certification, eligibility or oath.
                        row.update(lrlId=ident,identityStatus='candidate_source_binding_review_only',
                                   identityMethod='signed_canvass_name_variant_and_same_seat_official_service',
                                   indexNames=sorted(labels),indexSessions=sorted(x for x in by_leg if x is not None),
                                   identitySources=evidence[ident],profileUrl=rec['sourceUrl'],profileStatus=GOOD,
                                   profileSourceSha256=rec['sha256'],profileSourceBytes=rec['bytes'],profileObservedAt=rec['retrievedAt'],
                                   profileReceiptLabel=label,**parsed)
                        used.add(ident);new+=1
            result['candidates'].append(candidate)
        result['status']='provisional_identity_corroborated' if row.get('profileStatus')==GOOD else 'hold'
        audit.append(result)
    assert len(audit)==26 and len(used)==155+new
    out=p.f.Collector(a.output)
    for rec,body in receipts.values():
        (a.output/rec['path']).write_bytes(body);out.receipts.append(rec);out.total_bytes+=len(body)
    summary={'seats':181,'profilesParsed':155+new,'candidateIdentityBindings':155+new,'newCandidateBindings':new,
             'identityHolds':26-new,'reportedTermRows':sum(len(r.get('reportedTerms',[])) for r in rows),
             'qualificationAdmitted':0,'sourceRequests':0}
    q.dump(a.output/'profile-review.json',{'status':'provisional_review_only','sourceRosterSha256':p.PIN_CANVASS,'summary':summary,'seats':rows})
    q.dump(a.output/'identity-evidence-review.json',{'scope':'previous 26 unresolved candidate identities','candidates':audit})
    q.dump(a.output/'profile-source-manifest.json',{'receipts':out.receipts,'holds':json.loads((a.prior/'profile-source-manifest.json').read_text())['holds']})
    print(json.dumps(summary))
    print(json.dumps({'holds':[{'seatKey':x['seatKey'],'sourceName':x['sourceName'],'candidateCount':x['candidateCount'],'states':[y['status'] for y in x['candidates']]} for x in audit if x['status']=='hold']},ensure_ascii=False))
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    for flag in ('prior','foundation','cohort','output'):ap.add_argument('--'+flag,type=pathlib.Path,required=True)
    main(ap.parse_args())
