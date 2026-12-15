#!/usr/bin/env python3
"""Append public wave-six histories, final official profiles and correction affidavits. No private ledger."""
import argparse, collections, importlib.util, json, pathlib, re, stat, zipfile
from urllib.parse import urlsplit
def load(name,path):
    s=importlib.util.spec_from_file_location(name,path)
    m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
a=load('retention',pathlib.Path(__file__).with_name('retain-texas-historical-originals.py'))
p=a.p
PIN=pathlib.Path('research/texas-wave6-final-archive-inventory.json')
BASE='a0cf3849e6f194fde9bae1a1a429ee61e9bfbf12'
WAVE='f2faf31bc07b5eead99ba2091e436532d00ebb7a'
PROFILE='19142bc315c02db41dfe87426d0cce2d67692b6c'
def verify(out):
    index=json.loads((out/'index.json').read_text())
    assert index['production'] is False and index['baseArchive']==BASE
    assert index['historyShards']==41 and index['newProfiles']==16 and index['affidavits']==7
    assert index['inventorySha256']==a.file_sha(PIN)==a.file_sha(out/'source-inventory.json')
    assert {x.name for x in out.glob('*.zip')}=={v['file'] for v in index['volumes']}
    total=0
    for vol in index['volumes']:
        path=out/vol['file']
        assert re.fullmatch(r'[a-zA-Z0-9-]+\.zip',vol['file']) and path.stat().st_size==vol['bytes']<a.MAX_ZIP and a.file_sha(path)==vol['sha256']
        total+=vol['bytes']
        with zipfile.ZipFile(path) as z:
            expected={e['path']:e for e in vol['entries']}
            assert len(z.infolist())==len(expected) and set(z.namelist())==set(expected)
            for m in z.infolist():
                assert not m.is_dir() and not stat.S_ISLNK(m.external_attr>>16) and not m.flag_bits&1
                assert '..' not in pathlib.PurePosixPath(m.filename).parts and not m.filename.startswith('/')
                body=z.read(m);e=expected[m.filename]
                assert len(body)==e['bytes']==m.file_size and a.sha(body)==e['sha256']
    assert total==index['totalZipBytes']
    print(json.dumps({'appendVerified':True,'historyShards':41,'newProfiles':16,'affidavits':7,'volumes':len(index['volumes']),'bytes':total}))
def pack(args):
    pins=json.loads(PIN.read_text());assert pins['baseArchive']==BASE and pins['historyHead']==WAVE and pins['profileHead']==PROFILE
    out=args.directory;out.mkdir(parents=True,exist_ok=False)
    by=p.get_plans(args.regular,args.older)
    gate_name='texas-history-wave-six-plan-'+WAVE;gate_path=args.history/gate_name/'continuation-plan.json'
    prior=json.loads(gate_path.read_text())
    assert prior['planSha256']==p.c.PLAN_SHA and prior['86rPlanSha256']==p.OLD_PLAN
    assert prior['priorRun']==49587491736 and prior['cumulativeComplete']=={'regularComplete':12979,'targeted86rComplete':2200}
    assert len(prior['units'])==41 and sum(u['limit'] for u in prior['units'])==3939
    assert {x.name for x in args.history.iterdir() if x.is_dir()}=={x['name'] for x in pins['historyArtifacts']}
    files={};a.add(files,gate_name+'/continuation-plan.json',gate_path)
    totals={'regular':collections.Counter(),'86r':collections.Counter()}
    for u in prior['units']:
        s,ch,o,n=(u[k] for k in ('session','chamber','offset','limit'))
        name=f'texas-history-wave-six-{s}-{ch}-{o}-{WAVE}'
        directory=args.history/name;rows=by[s,ch][o:o+n];assert len(rows)==n
        counts,_,_=p.verify_shard(directory,rows,s,ch,o,p.OLD_PLAN if s=='86R' else p.c.PLAN_SHA)
        totals['86r' if s=='86R' else 'regular'].update(counts)
        m=json.loads((directory/'manifest.json').read_text())
        a.receipts(directory,m['receipts'],files,name);a.add(files,name+'/manifest.json',directory/'manifest.json')
    assert totals['regular']['targetBills']+totals['86r']['targetBills']==3939
    volumes=[a.bundle(out,'wave-six-historical-originals',files)]
    spec=load('source',args.profile_code/'scripts/verify-texas-final-public-sources.py')
    h=load('identity',args.profile_code/'scripts/review-texas-identity-holds.py')
    p2=h.p
    plan=json.loads((args.profile_code/'research/texas-final-public-source-targets.json').read_text())
    assert len(plan['profiles'])==16 and len(plan['affidavits'])==7
    def source_receipts(directory,allowed,extension):
        d=json.loads((directory/'verification.json').read_text())
        receipts={}
        files={}
        for rec in d['receipts']:
            assert rec['sourceUrl'] not in receipts
            for k in ('sourceUrl','finalUrl'):
                u=urlsplit(rec[k]);assert u.scheme=='https' and u.hostname in allowed
            assert rec['path']=='originals/'+rec['sha256']+'.'+extension and re.fullmatch(r'[0-9a-f]{64}',rec['sha256'])
            path=directory/rec['path']
            assert path.stat().st_size==rec['bytes'] and a.file_sha(path)==rec['sha256']
            receipts[rec['sourceUrl']]=rec
            if rec['path'] not in files:a.add(files,rec['path'],path)
        a.add(files,'verification.json',directory/'verification.json')
        return d,receipts,files
    d,recs,files=source_receipts(args.profile,{'lrl.texas.gov','www.lrl.texas.gov','capitol.texas.gov'},'html')
    assert d['summary']=={'targets':16,'priorOriginalsReplayed':10,'lrlVerified':16,'tloVerified':16,'bothVerified':16,'sameSeat89R':3,'qualificationAdmitted':0}
    assert len(d['rows'])==16 and len(recs)==32
    by_id={x['permanentLrlId']:x for x in d['rows']};assert len(by_id)==16
    for x in plan['profiles']:
        row=by_id[x['id']]
        assert row['seatKey']==f'us-tx:90r:house:{x["district"]}' and row['tloCode']==x['tloCode']
        assert row['profileVerified'] and row['tloVerified'] and row['sameSeat89R']==x['expected89R'] and not row['qualificationAdmitted']
        rec=recs[spec.LRL+str(x['id'])];assert row['lrlReceipt']==rec
        parsed=p2.parse_profile((args.profile/rec['path']).read_bytes(),[x['lrlName']])
        assert parsed['profileName']==row['profileName'] and parsed['reportedTerms']==row['reportedTerms']
        rec=recs[spec.TLO+x['tloCode']];assert row['tloReceipt']==rec
        page=spec.Page();page.feed((args.profile/rec['path']).read_bytes().decode('utf-8-sig',errors='replace'))
        assert spec.norm('Information for Rep. '+x['tloName']) in {spec.norm(v) for v in page.headings}
        assert re.search(r'Legislature\s*:\s*90th\s+Legislature',' '.join(page.text),re.I)
    volumes.append(a.bundle(out,'final-sixteen-official-profile-originals',files))
    d,recs,files=source_receipts(args.affidavits,{'prd.tecprd.ethicsefile.com'},'pdf')
    assert d['summary']=={'targets':7,'verifiedExactPdfAndFirstPage':7,'explicitNumericPredecessorLinksAdmitted':0}
    assert len(recs)==len(d['rows'])==7
    by_id={x['reportId']:x for x in d['rows']};assert len(by_id)==7
    for x in plan['affidavits']:
        row=by_id[x['reportId']]
        url=spec.TEC+str(x['year'])+'/pdfs/ScrubbedReport_'+x['reportId']+'.PDF'
        rec=recs[url];assert rec==row['receipt'] and row['verified'] and row['firstPageAnchorMatched']
        assert rec['sha256']==x['sha256'] and rec['bytes']==x['bytes']
        assert (args.affidavits/rec['path']).read_bytes().startswith(b'%PDF-')
    # Retain the public official source bytes and verification receipt, not
    # the private report-to-seat mapping or local amendment join.
    volumes.append(a.bundle(out,'seven-official-correction-affidavit-originals',files))
    index={'status':'public_source_originals_only_not_live_admission','baseArchive':BASE,'production':False,'inventorySha256':a.file_sha(PIN),
           'historyShards':41,'newProfiles':16,'affidavits':7,'sameSeat89R':3,'qualificationAdmitted':0,
           'waveSixCounts':{k:dict(v) for k,v in totals.items()},'volumes':volumes,'totalZipBytes':sum(v['bytes'] for v in volumes)}
    (out/'index.json').write_text(json.dumps(index,indent=2)+'\n');(out/'source-inventory.json').write_bytes(PIN.read_bytes());verify(out)
    print(json.dumps({'waveSixCounts':index['waveSixCounts'],'profiles':181,'affidavits':7,'qualificationAdmitted':0}))
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('--directory',type=pathlib.Path,required=True)
    for key in ('history','regular','older','profile','affidavits','profile-code'):ap.add_argument('--'+key,type=pathlib.Path)
    args=ap.parse_args();pack(args) if args.history else verify(args.directory)
