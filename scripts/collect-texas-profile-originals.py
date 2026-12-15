#!/usr/bin/env python3
"""Texas provisional 90R identity and official LRL profile receipts.
Public official sources only; no credentials, private ledger, DB, or forecast.
"""
import argparse
import collections
import importlib.util
import json
import pathlib
import re
import subprocess
import time
from html.parser import HTMLParser

def load(name):
    spec=importlib.util.spec_from_file_location(name,pathlib.Path(__file__).with_name(name+'.py'))
    mod=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod
f=load('collect-texas-public-foundation')
t=load('collect-texas-86r-targeted')
complete=load('complete-texas-86r-cohort')
PIN_CANVASS='6d9ff3ababb2ba27d334f885470f85f15ef8f8682c1bb864a8d5c4377f5e51ab'
PROFILE='https://www.lrl.texas.gov/legeLeaders/members/memberDisplay.cfm?memberID='
MAX_PROFILES=160

def read_receipts(directory):
    manifest=json.loads((directory/'manifest.json').read_text())
    receipts={}
    for rec in manifest['receipts']:
        label=rec['label']
        if label in receipts or not re.fullmatch(r'originals/[0-9a-f]{64}\.(html|pdf|xml)',rec['path']):
            raise ValueError('Duplicate or unsafe receipt')
        body=(directory/rec['path']).read_bytes()
        if f.hashlib.sha256(body).hexdigest()!=rec['sha256'] or len(body)!=rec['bytes']:
            raise ValueError('Original receipt changed')
        receipts[label]=(rec,body)
    return receipts

def members(body):
    result=collections.defaultdict(set)
    for href,label in t.links(body):
        match=re.fullmatch(r'memberDisplay\.cfm\?memberID=\s*(\d+)\s*',href,re.I)
        if match and label.strip():
            result[int(match[1])].add(label)
    return result

class Profile(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.h1=None
        self.headings=[]
        self.row=None
        self.cell=None
        self.rows=[]
    def handle_starttag(self,tag,attrs):
        if tag=='h1':
            self.h1=[]
        elif tag=='tr':
            self.row=[]
        elif tag=='td' and self.row is not None:
            self.cell=[]
    def handle_data(self,data):
        if self.h1 is not None:
            self.h1.append(data)
        if self.cell is not None:
            self.cell.append(data)
    def handle_endtag(self,tag):
        if tag=='h1' and self.h1 is not None:
            self.headings.append(' '.join(''.join(self.h1).split()))
            self.h1=None
        elif tag=='td' and self.cell is not None:
            self.row.append(' '.join(''.join(self.cell).split()))
            self.cell=None
        elif tag=='tr' and self.row is not None:
            self.rows.append(self.row)
            self.row=None
            self.cell=None

def parse_profile(body,expected):
    p=Profile()
    p.feed(body.decode('utf-8-sig',errors='replace'))
    names={t.normalize(x) for x in expected}
    matching=[h for h in p.headings if t.normalize(h) in names]
    if len(matching)!=1:
        raise ValueError('Profile heading does not uniquely bind the indexed person')
    terms=[]
    for row in p.rows:
        if len(row)<5 or row[0] not in ('H','S') or not re.fullmatch(r'\d{1,3}',row[1]):
            continue
        if not re.search(r'\b\d{1,3}(?:st|nd|rd|th)\b',row[3]) or not row[2]:
            continue
        item={'chamber':'house' if row[0]=='H' else 'senate','district':int(row[1]),'reportedServiceDates':row[2],
              'reportedLegislatures':row[3],'reportedParty':row[4],
              'reportedNote':row[6] if len(row)>6 else None}
        if not 1<=item['district']<=(150 if item['chamber']=='house' else 31):
            raise ValueError('Invalid service district')
        if item in terms:
            raise ValueError('Duplicate service term')
        terms.append(item)
    return {'profileName':matching[0],'reportedTerms':terms,'termStatus':'source_reported_terms' if terms else 'term_layout_or_no_service_hold'}

def main(a):
    base=read_receipts(a.foundation)
    prior=read_receipts(a.cohort)
    can,can_body=base['canvass']
    if can['sha256']!=PIN_CANVASS or can['sourceUrl']!=f.CANVASS:
        raise ValueError('Wrong canvass receipt')
    layout=subprocess.run(['pdftotext','-layout',str(a.foundation/can['path']),'-'],check=True,capture_output=True,timeout=60).stdout.decode('utf-8')
    regenerated=f.reconcile_seed(json.loads(f.SEED.read_text()),f.parse_canvass(layout),can['sha256'])
    roster=json.loads((a.foundation/'opening-roster-review.json').read_text())
    assert regenerated['seats']==roster['seats'] and not regenerated['anchorFailures']
    seats=roster['seats']
    assert len(seats)==181 and len({s['seatKey'] for s in seats})==181 and all(s.get('sourceName') for s in seats)
    cohort=json.loads((a.cohort/'86r-targeted-report-review.json').read_text())
    assert cohort['members']==t.cohort()+complete.ADDITIONS and cohort['summary']['reportsParsed']==312
    cohort_map={m['seatKey']:m for m in cohort['members']}
    assert len(cohort_map)==78
    index_bytes=(a.cohort/'86r-source-indexes.json').read_bytes()
    # The completed 78-member artifact retains the later exact verified
    # index snapshot, not the earlier discovery run's membership hash.
    assert f.hashlib.sha256(index_bytes).hexdigest()==complete.PINS['86r-source-indexes.json']
    index_receipt=json.loads(index_bytes)['membership']['receipt']
    assert prior[index_receipt['label']][0]==index_receipt
    assert [list(pair) for pair in t.links(prior[index_receipt['label']][1]) if re.fullmatch(r'memberDisplay\.cfm\?memberID=\s*\d+',pair[0],re.I)]==json.loads(index_bytes)['membership']['links']
    by_id=collections.defaultdict(lambda:collections.defaultdict(set))
    by_name=collections.defaultdict(set)
    for leg in (86,87,88,89):
        rec,body=prior[index_receipt['label']] if leg==86 else base[f'{leg}r-lrl-membership']
        expected_url=f'https://www.lrl.texas.gov/legeLeaders/members/partyListSession.cfm?leg={leg}'
        assert rec['sourceUrl']==expected_url
        index=members(body)
        assert len(index)>=170
        for ident,labels in index.items():
            by_id[ident][leg].update(labels)
            for label in labels:
                by_name[t.normalize(label)].add(ident)
    # Optional 90R index is a source observation, not opening-day qualification.
    c=f.Collector(a.output)
    try:
        rec,path=c.http('90r-lrl-membership-review','https://www.lrl.texas.gov/legeLeaders/members/partyListSession.cfm?leg=90')
        for ident,labels in members(path.read_bytes()).items():
            by_id[ident][90].update(labels)
            for label in labels:
                by_name[t.normalize(label)].add(ident)
    except Exception as exc:
        c.fail('90r-lrl-membership-review',exc)
    result=[]
    used=set()
    attempts=consecutive=0
    for seat in seats:
        key=seat['seatKey']
        row={k:seat.get(k) for k in ('seatKey','chamber','district','sourceName','party','status','sourceUrl','sourcePdfPage')}
        row.update(qualifiedOn=None,swornOn=None,certifiedOn=None,modelEligible=False)
        if key=='us-tx:90r:house:61':
            row['qualificationHold']='certificate_withheld_pending_recount'
        if key=='us-tx:90r:house:93':
            row['qualificationHold']='eligibility_and_sworn_status_hold'
        known=cohort_map.get(key)
        if known:
            ident=known['lrlId']
            labels={n for names in by_id.get(ident,{}).values() for n in names}
            assert 86 in by_id[ident] and t.normalize(known['historicalName']) in {t.normalize(x) for x in labels}
            method='prior_78_member_cohort_source_binding'
        else:
            candidates=by_name.get(t.normalize(seat['sourceName']),set())
            if len(candidates)!=1:
                row.update(identityStatus='no_unique_exact_index_match_hold',candidateCount=len(candidates))
                result.append(row);continue
            ident=next(iter(candidates))
            labels={n for names in by_id[ident].values() for n in names}
            method='unique_exact_normalized_index_name_review'
        if ident in used:
            row.update(identityStatus='duplicate_person_candidate_hold')
            result.append(row);continue
        used.add(ident)
        row.update(lrlId=ident,identityStatus='candidate_source_binding_review_only',identityMethod=method,
                   indexSessions=sorted(by_id[ident]),indexNames=sorted(labels),profileUrl=PROFILE+str(ident))
        if attempts>=MAX_PROFILES or consecutive>=3:
            row['profileStatus']='bounded_source_hold'
        else:
            attempts+=1
            try:
                rec,path=c.http('lrl-profile-'+str(ident),row['profileUrl'])
                row.update(profileSourceSha256=rec['sha256'],profileSourceBytes=rec['bytes'],profileObservedAt=rec['retrievedAt'])
                row.update(parse_profile(path.read_bytes(),labels))
                row['profileStatus']='original_retained_profile_parsed_review_only'
                consecutive=0
            except Exception as exc:
                row['profileStatus']='profile_source_or_identity_hold'
                row['profileHold']=str(exc)[:200]
                consecutive+=1
                c.fail('lrl-profile-'+str(ident),exc)
                time.sleep(2)
            time.sleep(0.35)
        result.append(row)
    assert len(result)==181 and len({row['seatKey'] for row in result})==181
    summary={'seats':181,'candidateIdentityBindings':sum('lrlId' in row for row in result),
             'profilesRetained':sum('profileSourceSha256' in row for row in result),
             'profilesParsed':sum(row.get('profileStatus')=='original_retained_profile_parsed_review_only' for row in result),
             'reportedTermRows':sum(len(row.get('reportedTerms',[])) for row in result),'attempts':attempts,
             'identityHolds':sum('lrlId' not in row for row in result),'qualificationAdmitted':0,
             'profileStatuses':dict(collections.Counter(row.get('profileStatus','not_requested') for row in result))}
    (a.output/'profile-review.json').write_text(json.dumps({'status':'provisional_review_only','sourceRosterSha256':PIN_CANVASS,
        'priorCohortArtifact':16836982098,'summary':summary,'seats':result},indent=2,ensure_ascii=False)+'\n')
    (a.output/'profile-source-manifest.json').write_text(json.dumps({'receipts':c.receipts,'holds':c.failures},indent=2)+'\n')
    print(json.dumps(summary))
if __name__=='__main__':
    p=argparse.ArgumentParser()
    for arg in ('foundation','cohort','output'):
        p.add_argument('--'+arg,type=pathlib.Path,required=True)
    main(p.parse_args())
