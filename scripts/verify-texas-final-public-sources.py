#!/usr/bin/env python3
"""Public-only exact-source capture; no DB, forecasts, or private bindings."""
import argparse, collections, datetime, hashlib, importlib.util, json, pathlib, re, subprocess, time, unicodedata, urllib.request, urllib.error
from html.parser import HTMLParser
from urllib.parse import urlsplit
PLAN=pathlib.Path('research/texas-final-public-source-targets.json')
GOOD='original_retained_profile_parsed_review_only'
LRL='https://lrl.texas.gov/legeLeaders/members/memberDisplay.cfm?memberID='
TLO='https://capitol.texas.gov/Members/MemberInfo.aspx?Leg=90&Chamber=H&Code='
TEC='https://prd.tecprd.ethicsefile.com/public/cf/'
HOSTS={'lrl.texas.gov','www.lrl.texas.gov','capitol.texas.gov','prd.tecprd.ethicsefile.com'}
def sha(b):return hashlib.sha256(b).hexdigest()
def dump(path,obj):path.write_text(json.dumps(obj,ensure_ascii=False,indent=2)+'\n')
def norm(x):
    x=unicodedata.normalize('NFKD',x).casefold()
    return ' '.join(re.sub(r'[^\w\s]',' ',''.join(c for c in x if not unicodedata.combining(c))).split())
class StrictRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        url=urlsplit(newurl)
        if url.scheme!='https' or url.hostname not in HOSTS:raise ValueError('Unexpected redirect origin')
        return super().redirect_request(req,fp,code,msg,headers,newurl)
opener=urllib.request.build_opener(StrictRedirect())
def get(url,out,extension):
    assert urlsplit(url).scheme=='https' and urlsplit(url).hostname in HOSTS
    for attempt in range(2):
        try:
            req=urllib.request.Request(url,headers={'User-Agent':'VotePredict official public source verification/1.0','Accept':'application/pdf' if extension=='pdf' else 'text/html'})
            with opener.open(req,timeout=20) as res:
                assert res.status==200 and urlsplit(res.geturl()).hostname in HOSTS
                body=res.read(32*1024*1024+1)
                assert 0<len(body)<=32*1024*1024
                final=res.geturl()
            if extension=='pdf':assert body.startswith(b'%PDF-')
            else:assert re.search(rb'<(?:html|!doctype)',body[:4096],re.I)
            digest=sha(body);name='originals/'+digest+'.'+extension
            path=out/name;path.parent.mkdir(exist_ok=True)
            if path.exists():assert path.read_bytes()==body
            else:path.write_bytes(body)
            time.sleep(.8)
            return {'sourceUrl':url,'finalUrl':final,'retrievedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'sha256':digest,'bytes':len(body),'path':name},body
        except urllib.error.HTTPError as e:
            if e.code in (401,403,429):raise
            if attempt:raise
        except (OSError,TimeoutError):
            if attempt:raise
        time.sleep(3)
    raise RuntimeError('Source unavailable')
class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True);self.headings=[];self.h=None;self.text=[];self.hidden=0
    def handle_starttag(self,tag,attrs):
        if tag in ('script','style'):self.hidden+=1
        if re.fullmatch(r'h[1-6]',tag):self.h=[]
    def handle_endtag(self,tag):
        if tag in ('script','style') and self.hidden:self.hidden-=1
        if re.fullmatch(r'h[1-6]',tag) and self.h is not None:
            self.headings.append(' '.join(''.join(self.h).split()));self.h=None
    def handle_data(self,text):
        if not self.hidden:self.text.append(text)
        if self.h is not None:self.h.append(text)
def profile_run(prior,out,plan):
    spec=importlib.util.spec_from_file_location('review',pathlib.Path(__file__).with_name('review-texas-identity-holds.py'))
    h=importlib.util.module_from_spec(spec);spec.loader.exec_module(h)
    q=h.q;p=h.p
    data=json.loads((prior/'profile-review.json').read_text())
    assert data['sourceRosterSha256']==p.PIN_CANVASS and data['summary']['profilesParsed']==165 and data['summary']['identityHolds']==16
    receipts=q.load(prior,'profile-source-manifest.json')
    index_rec,index=receipts['90r-lrl-membership-review']
    assert index_rec['sha256']=='d221be0fb9caf63256d907db73deb24602de1a0bd7569a7f1daf648c037c7f15'
    names=h.index_links(index)
    rows={r['seatKey']:r for r in data['seats']};assert len(rows)==181
    target={f'us-tx:90r:house:{x["district"]}' for x in plan}
    assert target=={r['seatKey'] for r in rows.values() if r.get('profileStatus')!=GOOD}
    used={r['lrlId'] for r in rows.values() if r.get('profileStatus')==GOOD}
    assert len(used)==165 and len({x['id'] for x in plan})==16 and not used&{x['id'] for x in plan}
    out.mkdir(parents=True,exist_ok=False)
    results=[];newReceipts=[];source_stops=set()
    for x in plan:
        key=f'us-tx:90r:house:{x["district"]}'
        row=rows[key];assert not row['modelEligible'] and all(row[k] is None for k in ('certifiedOn','qualifiedOn','swornOn'))
        assert x['id'] in names and norm(x['lrlName']) in {norm(s) for s in names[x['id']]}
        rec={'seatKey':key,'permanentLrlId':x['id'],'tloCode':x['tloCode'],'priorSourceReplay':False,'profileVerified':False,'tloVerified':False,'sameSeat89R':False,'qualificationAdmitted':False}
        if x['priorSha256']:
            oldrec,old=receipts['lrl-profile-hold-'+str(x['id'])]
            assert sha(old)==oldrec['sha256']==x['priorSha256']
            p.parse_profile(old,[x['lrlName']]);rec['priorSourceReplay']=True
        try:
            if 'lrl' in source_stops:raise ValueError('LRL source restriction hold')
            src,body=get(LRL+str(x['id']),out,'html')
            newReceipts.append(src)
            parsed=p.parse_profile(body,[x['lrlName']])
            same=[v for v in parsed['reportedTerms'] if v['chamber']=='house' and v['district']==x['district'] and re.search(r'\b89th\b',v['reportedLegislatures']) and ((row['party']=='DEM' and norm(v['reportedParty']) in ('d','dem','democrat','democratic')) or (row['party']=='REP' and norm(v['reportedParty']) in ('r','rep','republican')))]
            assert bool(same)==x['expected89R'],'89R service differs; review required'
            rec.update(profileVerified=True,lrlReceipt=src,profileName=parsed['profileName'],reportedTerms=parsed['reportedTerms'],sameSeat89R=bool(same))
        except Exception as e:
            rec['lrlHold']=type(e).__name__+': '+str(e)[:160]
            if isinstance(e,urllib.error.HTTPError) and e.code in (401,403,429):source_stops.add('lrl')
        try:
            if 'tlo' in source_stops:raise ValueError('TLO source restriction hold')
            src,body=get(TLO+x['tloCode'],out,'html')
            newReceipts.append(src);p2=Page();p2.feed(body.decode('utf-8-sig',errors='replace'))
            assert norm('Information for Rep. '+x['tloName']) in {norm(s) for s in p2.headings},'Official member heading mismatch'
            assert re.search(r'Legislature\s*:\s*90th\s+Legislature',' '.join(p2.text),re.I),'Official session mismatch'
            rec.update(tloVerified=True,tloReceipt=src)
        except Exception as e:
            rec['tloHold']=type(e).__name__+': '+str(e)[:160]
            if isinstance(e,urllib.error.HTTPError) and e.code in (401,403,429):source_stops.add('tlo')
        results.append(rec)
    summary={'targets':16,'priorOriginalsReplayed':sum(x['priorSourceReplay'] for x in results),'lrlVerified':sum(x['profileVerified'] for x in results),'tloVerified':sum(x['tloVerified'] for x in results),'bothVerified':sum(x['profileVerified'] and x['tloVerified'] for x in results),'sameSeat89R':sum(x['sameSeat89R'] for x in results),'qualificationAdmitted':0}
    dump(out/'verification.json',{'scope':'provisional official source identity only','summary':summary,'rows':results,'receipts':newReceipts})
    print(json.dumps(summary))
def affidavit_run(out,plan):
    out.mkdir(parents=True,exist_ok=False);results=[];receipts=[];stopped=False
    for x in plan:
        rec={'reportId':x['reportId'],'verified':False}
        try:
            if stopped:raise ValueError('TEC source restriction hold')
            assert re.fullmatch(r'\d{9}',x['reportId']) and 2019<=x['year']<=2026
            url=TEC+str(x['year'])+'/pdfs/ScrubbedReport_'+x['reportId']+'.PDF'
            src,body=get(url,out,'pdf');receipts.append(src);rec['receipt']=src
            assert src['sha256']==x['sha256'] and src['bytes']==x['bytes'],'Original source hash differs from reviewed receipt'
            path=out/src['path']
            first=subprocess.run(['pdftotext','-f','1','-l','1','-layout',str(path),'-'],check=True,capture_output=True,timeout=45).stdout.decode('utf-8',errors='replace')
            normalized=' '.join(first.casefold().split())
            assert ' '.join(x['anchor'].casefold().split()) in normalized,'First-page evidence anchor missing'
            assert re.search(r'correct|affidavit',normalized),'Correction form not established'
            # Render only the evidence page; do not expose unrelated schedules in logs.
            preview=out/'first-pages';preview.mkdir(exist_ok=True)
            subprocess.run(['pdftoppm','-f','1','-l','1','-r','150','-singlefile','-png',str(path),str(preview/x['reportId'])],check=True,timeout=45,capture_output=True)
            rec.update(verified=True,firstPageAnchorMatched=True)
        except Exception as e:
            rec['hold']=type(e).__name__+': '+str(e)[:160]
            if isinstance(e,urllib.error.HTTPError) and e.code in (401,403,429):stopped=True
        results.append(rec)
    summary={'targets':7,'verifiedExactPdfAndFirstPage':sum(x['verified'] for x in results),'explicitNumericPredecessorLinksAdmitted':0}
    dump(out/'verification.json',{'scope':'exact original PDF and reviewed first-page evidence; no private join or inferred numeric predecessor','summary':summary,'rows':results,'receipts':receipts})
    print(json.dumps(summary))
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('mode',choices=['profiles','affidavits']);p.add_argument('--prior',type=pathlib.Path);p.add_argument('--output',type=pathlib.Path,required=True);a=p.parse_args()
    plan=json.loads(PLAN.read_text())
    assert len(plan['profiles'])==16 and len(plan['affidavits'])==7
    profile_run(a.prior,a.output,plan['profiles']) if a.mode=='profiles' else affidavit_run(a.output,plan['affidavits'])
