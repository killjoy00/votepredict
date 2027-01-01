"""Review public captures from collect-closeout.py. Run from the repo root with Python 3.
The capture directory is an input. New fetches create a different snapshot and need review.
"""
import base64, collections, gzip, hashlib, io, json, re, sys
from pathlib import Path
from urllib.parse import parse_qs, urlparse

dest = Path('data/evidence/closeout')
raw = Path(sys.argv[1] if len(sys.argv)>1 else 'collected')
def load(file):
    return json.loads(Path(file).read_text())
def capture(*names):
    data={}
    for name in names:
        for u,doc in load(raw/(name+'.json'))['data'].items():
            if u in data and data[u]['sha']==doc['sha']: continue
            data[u]=doc
    return data
def sha(s):
    return hashlib.sha256(s.encode()).hexdigest()
def proof(d):
    return dict(sourceUrl=d['url'],sourceSha256=d['sha'],fetchedAtUtc=d['at'])
def save(name,rows):
    items=sorted(rows,key=lambda r:(r['subject'],r['key']))
    assert len(set(r['key'] for r in rows))==len(items)
    body=json.dumps(items,ensure_ascii=False,separators=(',',':'),sort_keys=True)
    print(name,len(items),collections.Counter(r['family'] for r in items),len(set(r['subject'] for r in items)))
    return body

data = capture('tx','campaign','ligon')
members=[]
# Reproduce the 46-seat review scope. Three already have questionnaires, not another new receipt.
journal_seats = [2,4,5,6,22,26,29,32,42,43,46,48,56,57,58,59,62,70,75,78,90,102,103,105,
                 107,109,111,113,114,115,120,123,134,139,140,146]
seats = {s['seatId']:s for s in load('data/texas/90r-elected-roster-20261225.json')['seats']}
crosswalk = {m['lrlMemberId']:m for m in load('data/texas/identity-crosswalk-20261225.json')['members']}
names=collections.defaultdict(set)
for k,r in crosswalk.items():
    for name in r['journalPrintedNames'].get('89R:house',[]):
        names[re.sub(r'(.*), ([A-Z])$',r'\2. \1',name)].add(k)
with gzip.open('data/texas/votes/89r-house-votes.json.gz') as f:
    votes={(v['sourceUrl'],v['recordNumber']):v for v in json.load(f)['votes']}
statements=collections.defaultdict(list)
for url,d in data.items():
    if 'journals.house.texas.gov/' not in url: continue
    previous=None
    for i,group in d['groups']:
        if len(group)<3: continue
        before,line,signer=group[:3]
        match=re.fullmatch(r'When Record No\. (\d+) was taken, (?:I |my vote ).{2,150} (?:yes|no)\.',line)
        if not match: continue
        n=int(match[1])
        # A contiguous series of signed paragraphs must start under the printed heading.
        if before.upper() not in ('STATEMENT OF VOTE','STATEMENTS OF VOTE') and previous!=(i-2,n,before):continue
        if len(names[signer])!=1:continue
        previous=(i,n,signer)
        vote=votes.get((url,n))
        if not vote or vote['sourceSha256']!=d['sha']:continue
        statements[next(iter(names[signer]))].append((vote['occurredOn'],n,i,signer,url,line))

def texas(seat,source,locator,excerpt,kind,session=None):
    row=seats[seat]
    assert not row['vacant'] and row['electedMemberName']
    lrl=row['lrlMemberId']
    subject='tx-lrl:'+str(lrl) if lrl else 'tx-90r:'+seat
    members.append(dict(subject=subject,key='tx:followup:'+seat+':'+source['sha'],family=kind,
        owner=row['electedMemberName'],rosterSeat=seat,sessionSlug=session,locator=locator,
        label=locator+' · '+row['electedMemberName'],excerpt=excerpt,**proof(source)))
# One targeted example per previously uncovered member. Never substitute an intended vote for a ballot.
for district in journal_seats:
    seat='TX-H-%03d'%district
    lrl=seats[seat]['lrlMemberId']
    assert crosswalk[lrl]['sessionSeats']['89R']==dict(chamber='house',district=district)
    date,n,i,signer,url,line=max(statements[lrl])
    texas(seat,data[url],f'89R House journal · signed statement of vote · record {n} · {signer}',line,'statement','89r')

# Exact page and locator reviewed for each elected owner. Hold the row if the original changes.
for seat,url,i,prefix,topic in [
    ('TX-H-080','https://cecilia4texas.com/',5,'Cecilia Castellano firmly','Public education'),
    ('TX-H-128','https://tombutler.org/',5,'Property taxes are crushing','Property taxes'),
    ('TX-H-129','https://www.houstonvotersguide.org/candidates/scott-bowen',8,'The best approach','Health care'),
    ('TX-H-132','https://mcgeefortx.com/',14,'Every Texan deserves','Health care'),
    ('TX-S-04','https://www.ligonfortexas.com/priorities/',5,'Public safety requires','Public safety'),
    ('TX-S-10','https://www.philking.com/issues/',5,'Washington must stay','Federal powers'),
    ('TX-S-30','https://www.hagenbuchtx.com/',6,'Brent knows','State priorities')]:
    d=data[url]
    assert d['url']==url and d['lines'][i].startswith(prefix)
    guide=seat=='TX-H-129'
    text=d['lines'][i].split('. ')[1 if seat=='TX-S-30' else 0].rstrip('.')+'.'
    texas(seat,d,('Houston Voters Guide questionnaire' if guide else 'Campaign statement')+' · '+topic,
          text,'scorecard_questionnaire' if guide else 'statement')
assert len(members)==43

# The Legislative Reference Library links the House service to the 2022 Senate run.
# Confirm the exact district and name independently in the Secretary of State candidate roster.
roster=capture('districts')['https://electionresultsfiles.sos.mn.gov/20221108/cand.txt']
cards=load('data/evidence/mn-cross-spectrum-scorecards-endorsements-2021-2026-20261230.json')['records']
for name,lrl,sd,office,proof_line in [
    ('Tama Theis','15424',14,'House 2013-2022 (District 14A)','She ran in the Senate District 14 election in 2022, but lost to Sen. Putnam.'),
    ('Kari Rehrauer','15640',35,'House 2025-Present (District 35B)','She was an unsuccessful candidate for the Minnesota Senate in the 2022 election.'),
    ('Tom Dippel','15628',41,'House 2025-2026 (District 41B)','He was an unsuccessful candidate for the Minnesota Senate in the 2022 election.')]:
    lrl_doc=data['https://www.lrl.mn.gov/legdb/fulldetail?ID='+lrl]
    assert office in lrl_doc['lines'] and proof_line in lrl_doc['lines']
    candidate,=[l for l in roster['lines'] if l.split(';')[1]==name and l.split(';')[3]=='State Senator District '+str(sd)]
    card,=[c for c in cards if c['sourceId']=='mngoc_2022' and c['chamber']=='senate' and
           c['printedName']==name and c['district']==str(sd) and c['lrlId'] is None]
    members.append(dict(subject='lrl:'+lrl,key='receipt:mn-followup:'+card['key'],family='questionnaire_scorecard',
        owner=name,sessionSlug=None,locator=card['key'],label=f"2022 Senate candidate · District {sd} · {card['organization']}",
        excerpt=f"Printed grade {card['grade']} · Survey returned {card['returnedSurvey']}"+(' · Endorsed' if card['endorsed'] else ''),
        sourceUrl=card['sourceUrl'],sourceSha256=card['sourceSha256'],fetchedAtUtc=card['fetchedAtUtc'],
        identity=[dict(**proof(lrl_doc),service=office,election=proof_line),dict(**proof(roster),candidate=candidate)]))
(dest/'members.json').write_text(json.dumps(json.loads(save('members',members)),ensure_ascii=False,indent=2)+'\n')

sessions={str(n):f'{2021+2*(n-92)}-{2022+2*(n-92)}' for n in range(92,95)}
scope={ls:set(b) for ls,b in load(dest/'mn-voted-bills.json').items()}
for f in Path('data/evidence').glob('mn-house-committee-votes-*-20261230.json.gz'):
    with gzip.open(f) as stream: payload=json.load(stream)
    for k in ['verifiedRolls','htmlMinutesVerifiedRolls','pdfEngineRecoveredRolls']:
        for row in payload.get(k,[]):
            scope[str(row.get('lsYear',94))].update(b for b in row['billIdentifiers'] if re.fullmatch(r'[HS]F\d+',b))
for row in load('data/evidence/mn-house-committee-rollcalls-2025-2026-20261225.json')['verifiedRolls']:
    scope['94'].update(row['billIdentifiers'])
bills={}
def add(ls,bill,doc,family,label,excerpt,locator,**more):
    assert bill in scope[ls] and (doc['url'].startswith('https://www.house.mn.gov/') or
        (family=='fiscal_note' and re.match(r'^https://(?:www\.|assets\.)?mnsenate\.gov/committees/'+sessions[ls]+'/',doc['url'])))
    subject='mn-bill:'+sessions[ls]+':'+bill
    key='mn-context:'+family+':'+subject+':'+doc['sha']+':'+str(locator)
    bills[key]=dict(subject=subject,key=key,family=family,sessionSlug=sessions[ls],billIdentifier=bill,
                    label=label,excerpt=excerpt,locator=str(locator),**proof(doc),**more)
hold=collections.Counter()
def first_bill(s):
    m=re.search(r'\b([HS])\.?\s*F\.?\s*(?:No\.?\s*)?0*([1-9]\d{0,4})\b',s,re.I)
    return m[1].upper()+'F'+m[2] if m else None
summaries=capture('summaries','detail','additional')
for url,page in summaries.items():
    if not page.get('links'): continue
    params=parse_qs(urlparse(url).query)
    ls=params['ls'][0]
    bill=first_bill(params['bill'][0])
    assert bill in scope[ls]
    for docurl,version in page['links']:
        doc=summaries.get(docurl)
        if not doc:
            hold['missing summary']+=1
            continue
        header=doc['header']
        if f'/bs/{ls}/' not in doc['url'] or first_bill(header[:120])!=bill or 'summary' not in header[:110].lower():
            hold['summary header or session']+=1
            continue
        title=re.split(r'\bAuthors?\b|\bAnalysts?\b',re.split(r'\bSubject\b',header,maxsplit=1)[-1])[0].strip()
        if 'Subject' not in header or len(title)>230: title=page['title'].strip()
        add(ls,bill,doc,'house_summary','House Research · '+version,title,'page 1',index=proof(page))

# Accept only bill-specific headings or short, contiguous bill sections in the minutes.
# Excerpts are document context. They never identify legislators or express their positions.
heading=re.compile(r'^(?:(?:public |providing |oral )?testimony|testifying|testifiers?|(?:the )?following (?:individuals |people |persons )?testified)(?:\s+(?:on|for|regarding|to|in (?:favor|support) of)\s+(?:the (?:bill|amendment)|[HS]\.?\s*F\.?\s*\d+)(?:,? as amended)?)?\s*:?$',re.I)
stop=re.compile(r'^(?:members?\b|(?:co-)?chair\s|presentation\b|the committee|staff presentation|absences?|agenda|amendments?)|\b(?:gavel|laid|assumed|translating services|presentation from|excused|voting|abstain|prevailed|moved|motion|moves|recommended|recommend|adopted|amended|laid over|discussed|referred|approved|adjourn\w*|recess\w*|reconven\w*|called|passed|renew\w*|requested|sign up|deadline|submitted|presented|responded|asked|introduced|testif\w*|testimony|agenda|question\w*|minutes|absent|quorum|amendment|chair recognized|explained|hearing|materials|vote[ds]?|order of business|public comment|discussion|roll call|committee met|committee members)\b|http|@|\d+:\d\d|^\*\*',re.I)
seen=set()
for u,d in capture('minutes','remaining').items():
    if 'groups' not in d: continue
    ls=re.search(r'/minutes/(\d\d)',u,re.I)[1]
    for i,group in d['groups']:
        if not heading.fullmatch(group[0]):continue
        ref=next((r for r in reversed(d['refs']) if r[0]<=i),None)
        if not ref or i-ref[0]>5 or len(ref[1])!=1 or ref[1][0] not in scope[ls]:continue
        bill=ref[1][0]
        if re.search(r'\b(?:laid over|motion prevail\w*|withdraw\w*|tabled|referred to|adjourned)\b',ref[2],re.I) and not re.search(r'\bmov(?:ed|es)\b',ref[2],re.I):continue
        parts=[]
        for line in group[1:]:
            if stop.search(line) or len(line)>260 or line.endswith(':') or not re.search('[A-Za-z]{2}',line):break
            if not re.search(r'[A-Z][\w-]+\s+[A-Z][\w-]+',line):break
            parts.append(line)
        if not parts:continue
        excerpt=' | '.join(parts)
        sig=(ls,bill,d['sha'],excerpt)
        if sig in seen:continue
        seen.add(sig)
        add(ls,bill,d,'house_testimony','House minutes · testimony excerpt',excerpt,f'line {i+1}',billReference=ref[2],heading=group[0])

# The House calendar and the Minnesota Senate archive supply original PDFs.
# Direct Senate links have no calendar proof. Never use search snippets as evidence.
def fiscal_sources():
    calendar=capture('attachments')
    for u,page in sorted(calendar.items()):
        for pdf,title in page.get('links',[]):
            if pdf not in calendar:
                hold['calendar link unavailable']+=1
                continue
            yield u,page,pdf,title,calendar[pdf]
    senate=capture('senate')
    for u in load(dest/'senate-candidates.json'):
        if u not in senate:
            hold['Senate original unavailable']+=1
            continue
        yield u,None,u,'',senate[u]

verified=set()
sheets={}
for u,page,pdf,title,doc in fiscal_sources():
    head=doc['header']
    if doc['sha'] in verified:
        hold['duplicate fiscal original']+=1
        continue
    match=re.match(r'((?:(?:Preliminary|Revised) )?(?:Consolidated )?Fiscal Note) (202[135]-202[246]) Legislative Session ([HS]F\d+)\b',head)
    if not match:
        if page and re.search(r'testif|witness',title,re.I):
            sheets[pdf]=dict(**proof(doc),title=title,calendar=u)
        else:hold['fiscal attachment without validated header']+=1
        continue
    label,session,bill=match.groups()
    ls=next(k for k,v in sessions.items() if v==session)
    if not page and f'/committees/{session}/' not in doc['url']:
        hold['mismatched fiscal session']+=1
        continue
    if bill not in scope[ls]:
        hold['fiscal outside voted scope']+=1
        continue
    if first_bill(title) and first_bill(title)!=bill:
        hold['calendar conflicts with printed bill']+=1
        continue
    verified.add(doc['sha'])
    heading=head[match.start(3):].split('Chief Author:')[0].strip()[:200]
    add(ls,bill,doc,'fiscal_note',label,heading,'page 1',**({'index':proof(page)} if page else {}))
# Unassigned sign-in sheets are document leads only. Registration does not prove attendance.
(dest/'testifier-documents.json').write_text(json.dumps(list(sheets.values()),indent=2,ensure_ascii=False)+'\n')
blob=save('bills',bills.values())
stream=io.BytesIO()
with gzip.GzipFile(fileobj=stream, mode='wb',mtime=0) as z:z.write(blob.encode())
pack=dict(sha256=sha(blob),gzipBase64=base64.b64encode(stream.getvalue()).decode())
(dest/'bills.json').write_text(json.dumps(pack,indent=2)+'\n')
coverage={}
for ls,keys in scope.items():
    index={}
    for family in ('fiscal_note','house_summary','house_testimony'):
        records=[r for r in bills.values() if r['sessionSlug']==sessions[ls] and r['family']==family]
        linked=set(r['billIdentifier'] for r in records)
        index[family]=dict(records=len(records),covered=len(linked),unverified=sorted(keys-linked))
    coverage[sessions[ls]]=dict(voted=len(keys),**index)
(dest/'coverage.json').write_text(json.dumps(dict(coverage=coverage,holds=hold),indent=2)+'\n')
