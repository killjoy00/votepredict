#!/usr/bin/env python3
"""Retain official public correction originals; no private joins or reconstructed edges."""
import argparse, importlib.util, json, pathlib, re, stat, zipfile
from urllib.parse import urlsplit
s=importlib.util.spec_from_file_location('retention',pathlib.Path(__file__).with_name('retain-texas-historical-originals.py'))
a=importlib.util.module_from_spec(s);s.loader.exec_module(a)
PIN=pathlib.Path('research/texas-amendment-retention-inventory.json')
PLAN=pathlib.Path('research/texas-amendment-retention-targets.json')
BASE='77b77c52ada046084abb5a09003e1b9dca4827d5'
HEAD='1b8699d625115d6d1610ddde862257e639e3e20d'
def verify(out):
    d=json.loads((out/'index.json').read_text())
    assert d['production'] is False and d['baseArchive']==BASE and d['originals']==97
    assert d['inventorySha256']==a.file_sha(PIN)==a.file_sha(out/'source-inventory.json')
    assert d['planSha256']==a.file_sha(PLAN)==a.file_sha(out/'source-targets.json')
    assert {p.name for p in out.glob('*.zip')}=={v['file'] for v in d['volumes']}
    total=0
    for v in d['volumes']:
        p=out/v['file'];assert re.fullmatch(r'[a-zA-Z0-9-]+\.zip',v['file'])
        assert p.stat().st_size==v['bytes']<a.MAX_ZIP and a.file_sha(p)==v['sha256'];total+=v['bytes']
        with zipfile.ZipFile(p) as z:
            expected={e['path']:e for e in v['entries']}
            assert len(z.infolist())==len(expected) and set(z.namelist())==set(expected)
            for m in z.infolist():
                assert not m.is_dir() and not stat.S_ISLNK(m.external_attr>>16) and not m.flag_bits&1
                assert '..' not in pathlib.PurePosixPath(m.filename).parts and not m.filename.startswith('/')
                data=z.read(m);assert len(data)==m.file_size==expected[m.filename]['bytes'] and a.sha(data)==expected[m.filename]['sha256']
    assert total==d['totalZipBytes']
    print(json.dumps({'appendVerified':True,'originals':97,'volumes':len(d['volumes']),'bytes':total}))
def pack(args):
    pins=json.loads(PIN.read_text());assert pins['baseArchive']==BASE and pins['sourceHead']==HEAD and pins['sourceRun']==49641462403
    targets=json.loads(PLAN.read_text())['targets'];assert len(targets)==len({t['reportId'] for t in targets})==97
    assert {p.name for p in args.input.iterdir() if p.is_dir()}=={x['name'] for x in pins['artifacts']}
    out=args.directory;out.mkdir(parents=True,exist_ok=False);volumes=[];seen=set()
    for i in range(5):
        prefix=f'texas-amendment-source-shard-{i}-{HEAD}';root=args.input/prefix
        d=json.loads((root/'verification.json').read_text());expected=targets[i*20:(i+1)*20];n=len(expected)
        assert d['summary']=={'shard':i,'targets':n,'originalsRetained':n,'reviewableFirstPages':n,'sourceRestriction':False,'newAmendmentLinksAdmitted':0}
        assert len(d['rows'])==len(d['receipts'])==n
        receipts={r['sourceUrl']:r for r in d['receipts']};rows={r['reportId']:r for r in d['rows']};assert len(receipts)==len(rows)==n
        files={}
        for t in expected:
            rid=t['reportId'];assert rid not in seen;seen.add(rid)
            url=f'https://prd.tecprd.ethicsefile.com/public/cf/{t["year"]}/pdfs/ScrubbedReport_{rid}.PDF'
            row=rows[rid];rec=receipts[url];assert row['receipt']==rec and row['sourceUrl']==url and row['status']=='original_retained_first_page_review_required'
            u=urlsplit(rec['finalUrl']);assert u.scheme=='https' and u.hostname=='prd.tecprd.ethicsefile.com'
            assert rec['path']=='originals/'+rec['sha256']+'.pdf' and re.fullmatch(r'[a-f0-9]{64}',rec['sha256'])
            path=root/rec['path'];assert path.stat().st_size==rec['bytes'] and a.file_sha(path)==rec['sha256'] and path.read_bytes().startswith(b'%PDF-')
            text=root/'first-page-evidence'/(rid+'.txt');assert a.file_sha(text)==row['firstPageTextSha256']
            if rec['path'] not in files:a.add(files,rec['path'],path)
        a.add(files,'verification.json',root/'verification.json')
        volumes.append(a.bundle(out,f'correction-originals-shard-{i}',files))
    assert len(seen)==97
    d={'production':False,'status':'public_originals_only_not_relationship_admission','baseArchive':BASE,'originals':97,'sourceRun':pins['sourceRun'],'inventorySha256':a.file_sha(PIN),'planSha256':a.file_sha(PLAN),'volumes':volumes,'totalZipBytes':sum(v['bytes'] for v in volumes)}
    (out/'index.json').write_text(json.dumps(d,indent=2)+'\n');(out/'source-inventory.json').write_bytes(PIN.read_bytes());(out/'source-targets.json').write_bytes(PLAN.read_bytes());verify(out)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--directory',type=pathlib.Path,required=True);p.add_argument('--input',type=pathlib.Path);args=p.parse_args();pack(args) if args.input else verify(args.directory)
