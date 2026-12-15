#!/usr/bin/env python3
"""Append public wave-five histories and public profile evidence. No private ledger."""
import argparse, collections, importlib.util, json, pathlib, re, stat, zipfile
from urllib.parse import urlsplit
def load(name,path):
    s=importlib.util.spec_from_file_location(name,path)
    m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
a=load('retention',pathlib.Path(__file__).with_name('retain-texas-historical-originals.py'))
p=a.p
PIN=pathlib.Path('research/texas-wave5-profile-archive-inventory.json')
BASE='5bb2fc6e3e7a4a89cbcfe240bf008b079df0bf51'
WAVE='ceb3f52e081cb5afbba4a8a623eab0d0f19c7b0e'
PROFILE='edc49305b6e1932254a39c34116c62ee367c9f93'
def verify(out):
    index=json.loads((out/'index.json').read_text())
    assert index['production'] is False and index['baseArchive']==BASE
    assert index['historyShards']==35 and index['profiles']==165 and index['terms']==738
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
    print(json.dumps({'appendVerified':True,'historyShards':35,'profiles':165,'terms':738,'volumes':len(index['volumes']),'bytes':total}))
def pack(args):
    pins=json.loads(PIN.read_text());assert pins['baseArchive']==BASE and pins['historyHead']==WAVE and pins['profileHead']==PROFILE
    out=args.directory;out.mkdir(parents=True,exist_ok=False)
    by=p.get_plans(args.regular,args.older)
    gate_name='texas-history-wave-five-plan-'+WAVE;gate_path=args.history/gate_name/'continuation-plan.json'
    prior=json.loads(gate_path.read_text())
    assert prior['planSha256']==p.c.PLAN_SHA and prior['86rPlanSha256']==p.OLD_PLAN
    assert prior['priorRun']==49562907690 and prior['cumulativeComplete']=={'regularComplete':10448,'targeted86rComplete':1600}
    assert len(prior['units'])==35 and sum(u['limit'] for u in prior['units'])==3500
    assert {x.name for x in args.history.iterdir() if x.is_dir()}=={x['name'] for x in pins['historyArtifacts']}
    files={};a.add(files,gate_name+'/continuation-plan.json',gate_path)
    totals={'regular':collections.Counter(),'86r':collections.Counter()}
    for u in prior['units']:
        s,ch,o,n=(u[k] for k in ('session','chamber','offset','limit'))
        name=f'texas-history-wave-five-{s}-{ch}-{o}-{WAVE}'
        directory=args.history/name;rows=by[s,ch][o:o+n];assert len(rows)==n
        counts,_,_=p.verify_shard(directory,rows,s,ch,o,p.OLD_PLAN if s=='86R' else p.c.PLAN_SHA)
        totals['86r' if s=='86R' else 'regular'].update(counts)
        m=json.loads((directory/'manifest.json').read_text())
        a.receipts(directory,m['receipts'],files,name);a.add(files,name+'/manifest.json',directory/'manifest.json')
    assert totals['regular']['completeTextBills']==2531 and totals['86r']['completeTextBills']==600
    volumes=[a.bundle(out,'wave-five-historical-originals',files)]
    h=load('profile',args.profile_code/'scripts/reconcile-texas-held-identities.py')
    q=h.q;pp=h.p
    data=json.loads((args.profile/'profile-review.json').read_text())
    assert data['sourceRosterSha256']==pp.PIN_CANVASS
    assert data['summary']['profilesParsed']==165 and data['summary']['reportedTermRows']==738 and data['summary']['identityHolds']==16
    receipts=q.load(args.profile,'profile-source-manifest.json')
    roster=json.loads((args.foundation/'opening-roster-review.json').read_text())
    assert roster['sourceSha256']==pp.PIN_CANVASS and not roster['anchorFailures']
    rows=data['seats'];assert len(rows)==181 and len({row['seatKey'] for row in rows})==181
    used=set()
    for row,seed in zip(rows,roster['seats']):
        assert all(row.get(k)==seed.get(k) for k in ('seatKey','chamber','district','sourceName','party','status','sourceUrl','sourcePdfPage'))
        assert row['modelEligible'] is False and all(row[k] is None for k in ('certifiedOn','qualifiedOn','swornOn'))
        if row.get('profileStatus')!=q.GOOD:continue
        ident=row['lrlId'];assert ident not in used;used.add(ident)
        label=row.get('profileReceiptLabel','lrl-profile-'+str(ident));rec,body=receipts[label]
        assert rec['sourceUrl']==pp.PROFILE+str(ident)==row['profileUrl'] and rec['sha256']==row['profileSourceSha256']
        parsed=pp.parse_profile(body,row['indexNames']);assert all(row[k]==v for k,v in parsed.items())
    assert len(used)==165
    files={}
    for name in ('profile-review.json','identity-evidence-review.json','profile-source-manifest.json'):a.add(files,'profile/'+name,args.profile/name)
    for rec,body in receipts.values():
        u=urlsplit(rec['sourceUrl']);assert u.scheme=='https' and u.hostname in ('www.lrl.texas.gov','lrl.texas.gov')
        path=args.profile/rec['path'];key='profile/'+rec['path']
        if key in files:assert files[key]==path
        else:a.add(files,key,path)
    foundation=pp.read_receipts(args.foundation);cohort=pp.read_receipts(args.cohort)
    indexes=(args.cohort/'86r-source-indexes.json').read_bytes()
    assert a.sha(indexes)==pp.complete.PINS['86r-source-indexes.json']
    ix=json.loads(indexes)['membership']['receipt'];assert cohort[ix['label']][0]==ix
    support=[('foundation',args.foundation,foundation['canvass'][0])]+[('foundation',args.foundation,foundation[f'{leg}r-lrl-membership'][0]) for leg in (87,88,89)]+[('cohort',args.cohort,ix)]
    assert support[0][2]['sha256']==pp.PIN_CANVASS
    meta=[]
    for prefix,directory,rec in support:
        path=directory/rec['path'];assert a.file_sha(path)==rec['sha256'] and path.stat().st_size==rec['bytes']
        a.add(files,prefix+'/'+rec['path'],path);meta.append({'sourceDirectory':prefix,'receipt':rec})
    a.add(files,'foundation/opening-roster-review.json',args.foundation/'opening-roster-review.json')
    a.add(files,'cohort/86r-source-indexes.json',args.cohort/'86r-source-indexes.json')
    supporting=out/'supporting-receipts.json';supporting.write_text(json.dumps(meta,indent=2)+'\n')
    a.add(files,'supporting-receipts.json',supporting);volumes.append(a.bundle(out,'public-provisional-profile-originals',files));supporting.unlink()
    index={'status':'public_source_originals_only_not_live_admission','baseArchive':BASE,'production':False,'inventorySha256':a.file_sha(PIN),
           'historyShards':35,'profiles':165,'terms':738,'identityHolds':16,'waveFiveCounts':{k:dict(v) for k,v in totals.items()},'volumes':volumes,'totalZipBytes':sum(v['bytes'] for v in volumes)}
    (out/'index.json').write_text(json.dumps(index,indent=2)+'\n');(out/'source-inventory.json').write_bytes(PIN.read_bytes());verify(out)
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('--directory',type=pathlib.Path,required=True)
    for key in ('history','regular','older','profile','foundation','cohort','profile-code'):ap.add_argument('--'+key,type=pathlib.Path)
    args=ap.parse_args();pack(args) if args.history else verify(args.directory)
