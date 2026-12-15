#!/usr/bin/env python3
"""Permanent archive packing: preserve source receipts, not an admission claim."""
import argparse
import collections
import hashlib
import importlib.util
import json
import pathlib
import re
import stat
import zipfile
spec=importlib.util.spec_from_file_location('history',pathlib.Path(__file__).with_name('continue-texas-historical-bills.py'))
p=importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)
PIN=pathlib.Path('research/texas-history-archive-inventory-20261215.json')
MAX_ZIP=75*1024*1024
MAX_TOTAL=400*1024*1024
def sha(b):return hashlib.sha256(b).hexdigest()
def file_sha(path):
    with path.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def add(files,name,path):
    assert name not in files and path.is_file() and not path.is_symlink()
    files[name]=path
def receipts(directory,records,files,prefix):
    seen=set()
    for rec in records:
        name=rec['path']
        assert re.fullmatch(r'originals/[a-f0-9]{64}\.(xml|html|pdf)',name)
        assert name.split('/')[1].split('.')[0]==rec['sha256']
        assert rec['sourceUrl'].startswith('ftp://'+p.c.HOST+'/bills/')
        assert rec['sourceUrl'] not in seen;seen.add(rec['sourceUrl'])
        path=directory/name
        assert path.is_file() and path.stat().st_size==rec['bytes'] and file_sha(path)==rec['sha256']
        key=prefix+'/'+name
        if key in files:assert files[key]==path
        else:add(files,key,path)
def bundle(output,name,files):
    path=output/(name+'.zip')
    entries=[]
    with zipfile.ZipFile(path,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=6,allowZip64=True) as z:
        for key,source in sorted(files.items()):
            data=source.read_bytes()
            entry=zipfile.ZipInfo(key,date_time=(1980,1,1,0,0,0))
            entry.compress_type=zipfile.ZIP_DEFLATED
            entry.external_attr=0o100644<<16
            z.writestr(entry,data,compress_type=zipfile.ZIP_DEFLATED,compresslevel=6)
            entries.append({'path':key,'bytes':len(data),'sha256':sha(data)})
    assert 0<path.stat().st_size<MAX_ZIP
    return {'file':path.name,'bytes':path.stat().st_size,'sha256':file_sha(path),'entries':entries}
def pack(root,output):
    plan=json.loads(PIN.read_text());assert len(plan['batches'])==6
    output.mkdir(parents=True,exist_ok=False)
    by=p.get_plans(root/'pilot'/'texas-filed-bill-plan-49848c806aa8f767f7b7779019a657f6e9467533',
                   root/'86r-first'/'texas-86r-bill-plan-efdab27af7991308ee8b780d72c2363c5122bf55')
    volumes=[];summary=[];all_shards=0
    for batch in plan['batches']:
        tag=batch['tag'];base=root/tag;expected={x['name'] for x in batch['artifacts']}
        assert {x.name for x in base.iterdir() if x.is_dir()}==expected
        files={};counts=collections.Counter()
        for art in batch['artifacts']:
            directory=base/art['name'];prefix=art['name']
            if (directory/'manifest.json').is_file() and (directory/'originals').exists() or (directory/'manifest.json').is_file() and 'batch-' in prefix or (directory/'manifest.json').is_file() and ('wave2-' in prefix or '86r-bills-' in prefix or 'continuation-' in prefix or 'wave-four-' in prefix):
                m=json.loads((directory/'manifest.json').read_text());s=m['summary'];session,chamber,offset,n=(s[k] for k in ('session','chamber','offset','targetBills'))
                assert session in ('86R','87R','88R','89R') and chamber in ('HB','SB') and 1<=n<=100 and offset>=0
                rows=by[session,chamber][offset:offset+n]
                assert len(rows)==n and [r['bill'] for r in rows]==[r['bill'] for r in m['bills']]
                assert m['planSha256']==(p.OLD_PLAN if session=='86R' else p.c.PLAN_SHA)
                assert all(b['session']==session and b['filedReportSha256']==r['filedReportSha256'] for b,r in zip(m['bills'],rows))
                assert len(m['receipts'])==s['sourceReceipts']
                # Archive earlier parser versions without silently rewriting
                # their historical review statuses. Rehash every raw receipt.
                local={};receipts(directory,m['receipts'],local,prefix)
                add(local,prefix+'/manifest.json',directory/'manifest.json')
                all_shards+=1;counts['shards']+=1;counts['receiptRows']+=len(m['receipts'])
                counts['targetOccurrences']+=n;counts['parsedHistoryOccurrences']+=s['historiesParsed']
                counts['completeTextOccurrences']+=s['completeTextBills']
                # Pilot source batches are large, so one zip per pilot shard.
                if tag=='pilot':volumes.append(bundle(output,tag+'-'+session+'-'+chamber,local))
                else:
                    assert not (set(files)&set(local));files.update(local)
            elif prefix.startswith('texas-filed-bill-plan-'):
                # Exact regular plan and its seven originals already reside
                # in the prior immutable catalog archive. Preserve plan bytes
                # and reference the existing archive instead of duplicating.
                assert sha((directory/'bill-plan.json').read_bytes())==p.c.PLAN_SHA
                for name in ('bill-plan.json','reconciliation.json'):
                    add(files,prefix+'/'+name,directory/name)
            elif prefix.startswith('texas-86r-bill-plan-'):
                assert sha((directory/'bill-plan.json').read_bytes())==p.OLD_PLAN
                meta=json.loads((directory/'filed-report-receipts.json').read_text())
                assert len(meta['receipts'])==2
                receipts(directory,meta['receipts'],files,prefix)
                for name in ('bill-plan.json','reconciliation.json','filed-report-receipts.json','targeted-directory-observations.json'):
                    add(files,prefix+'/'+name,directory/name)
            else:
                # These are exact prior gate metadata, not arbitrary uploads.
                names={'wave-one':{'remaining-shards.json','pilot-verification.json'},'wave-two':{'wave-two-plan.json'},'wave-three':{'continuation-plan.json'},'wave-four':{'continuation-plan.json'}}[tag]
                for name in names:add(files,prefix+'/'+name,directory/name)
            counts['artifacts']+=1
        if files:volumes.append(bundle(output,tag+'-metadata-and-originals',files))
        summary.append({'run':batch['run'],'tag':tag,'counts':dict(counts)})
    assert all_shards==144
    total=sum(x['bytes'] for x in volumes);assert total<MAX_TOTAL
    index={'status':'retained_source_originals_not_live_admission','production':False,
           'sourceInventorySha256':file_sha(PIN),'regularCatalogArchiveCommit':'d2a027fb902af55c1959950106be04d2d80fdf1e',
           'shards':all_shards,'totalZipBytes':total,'runs':summary,'volumes':volumes}
    (output/'index.json').write_text(json.dumps(index,indent=2)+'\n')
    (output/'source-inventory.json').write_bytes(PIN.read_bytes())
    verify(output)
    print(json.dumps({'shards':all_shards,'volumes':len(volumes),'totalZipBytes':total,'runs':summary}))
def verify(output):
    index=json.loads((output/'index.json').read_text())
    assert index['production'] is False and index['shards']==144
    assert index['sourceInventorySha256']==file_sha(output/'source-inventory.json')==file_sha(PIN)
    assert {x.name for x in output.glob('*.zip')}=={x['file'] for x in index['volumes']}
    total=0
    for vol in index['volumes']:
        assert re.fullmatch(r'[a-zA-Z0-9-]+\.zip',vol['file'])
        path=output/vol['file']
        assert path.stat().st_size==vol['bytes']<MAX_ZIP and file_sha(path)==vol['sha256']
        total+=vol['bytes']
        with zipfile.ZipFile(path) as z:
            members=z.infolist();expected={x['path']:x for x in vol['entries']}
            assert len(members)==len(expected) and {m.filename for m in members}==set(expected)
            for m in members:
                assert not m.is_dir() and not stat.S_ISLNK(m.external_attr>>16) and not m.flag_bits&1
                assert '..' not in pathlib.PurePosixPath(m.filename).parts and not m.filename.startswith('/')
                entry=expected[m.filename];data=z.read(m)
                assert len(data)==m.file_size==entry['bytes'] and sha(data)==entry['sha256']
    assert total==index['totalZipBytes']<MAX_TOTAL
    print(json.dumps({'archiveVerified':True,'shards':index['shards'],'volumes':len(index['volumes']),'bytes':total}))
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('--input',type=pathlib.Path);ap.add_argument('--directory',type=pathlib.Path,required=True)
    a=ap.parse_args();pack(a.input,a.directory) if a.input else verify(a.directory)
