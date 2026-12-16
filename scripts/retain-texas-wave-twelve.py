#!/usr/bin/env python3
"""Archive only the exact wave-twelve public source entities and derive a missing-only plan."""
import argparse
from collections import Counter
import hashlib
import importlib.util
import json
from pathlib import Path, PurePosixPath
import re
import stat
import zipfile

ROOT = Path(__file__).resolve().parents[1]
PIN = ROOT / 'research/texas-wave12-archive-inventory.json'
WAVE12 = '9ac60234c5a205f3d59165b395a7a6f8d677fdc5'
ARCHIVE = '9cfc560f77625050c6ad9d13733c76e65b2ae749'
OLD_WAVE4_ARCHIVE = '5bb2fc6e3e7a4a89cbcfe240bf008b079df0bf51'
REG = 23692
TARGETED_2019 = 4775
MAX_ZIP = 75 * 1024 * 1024
MAX_AGGREGATE = 400 * 1024 * 1024


def need(test, why):
    if not test:
        raise ValueError(why)


def read(path):
    return json.loads(path.read_bytes())


def write(path, obj):
    path.write_text(json.dumps(obj, indent=2, sort_keys=True) + '\n')


def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def load_wave():
    spec = importlib.util.spec_from_file_location('retained_verifier', ROOT / 'scripts/continue-texas-historical-wave-twelve.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def safe_source(root, relative):
    path = root / relative
    need(path.is_file() and not path.is_symlink() and path.resolve().is_relative_to(root.resolve()), 'Untrusted original file')
    return path


def make_bundle(out, session, files):
    entries = []
    path = out / f'wave-twelve-{session.lower()}-official-originals.zip'
    with zipfile.ZipFile(path,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
        for name,body in sorted(files.items()):
            d=body.read_bytes()
            item=zipfile.ZipInfo(name,date_time=(1980,1,1,0,0,0))
            item.compress_type=zipfile.ZIP_DEFLATED
            item.external_attr=0o100644<<16
            z.writestr(item,d,compress_type=zipfile.ZIP_DEFLATED,compresslevel=6)
            entries.append({'path':name,'bytes':len(d),'sha256':hashlib.sha256(d).hexdigest()})
    need(0<path.stat().st_size<MAX_ZIP, 'Archive volume outside per-file bound')
    return {'file':path.name,'bytes':path.stat().st_size,'sha256':sha(path),'entries':entries}



def pack(a):
    import types
    p=load_wave()
    w=p.previous()
    by=w.get_plans(a.regular,a.older)
    planfile=a.plan/'continuation-plan.json'
    mfile=a.prior/'missing-only-targets.json'
    plan,plan_digest=p.approved(types.SimpleNamespace(gate=a.plan),w)
    prior=read(mfile)
    units,pilots,rest,selected=p.select(by,prior)
    need(units==plan['units'] and pilots==plan['pilotUnits'] and rest==plan['remainingUnits'] and selected==plan['targets']
         and sha(mfile)==plan['missingPlanSha256'] and len(prior['missing'])==1321
         and prior['completeRegular']==22817 and prior['completeTargeted2019']==4329,'Mismatched exact inputs')
    wanted={f"texas-history-wave-twelve-{'pilot-' if u in pilots else ''}{u['session']}-HB-{u['offset']}-{WAVE12}":u for u in units}
    pins=read(PIN)
    need(len(wanted)==8 and set(wanted)=={x['name'] for x in pins['artifacts']} and
         set(wanted)=={x.name for x in a.originals.iterdir() if x.is_dir()},'Unexpected exact artifact census')
    allfiles={s:{} for s in ('86R','87R','88R','89R')}
    remaining={(x['session'],x['bill']):x for x in prior['missing']}
    need(len(remaining)==1321,'Prior bill key duplicate')
    complete=Counter();zeros=Counter(); summaries=[]
    for name,u in sorted(wanted.items()):
        s,o,n=u['session'],u['offset'],u['limit']
        root=a.originals/name
        manifest=safe_source(root,'manifest.json')
        v=read(manifest)
        rr=v['receipts']
        paths={x['path'] for x in rr}
        need(all(x['sourceUrl'].startswith('ftp://'+w.c.HOST+'/bills/') for x in rr)
             and all(re.fullmatch(r'originals/[a-f0-9]{64}\.(xml|html|pdf)',pn) for pn in paths)
             and {x.relative_to(root).as_posix() for x in root.rglob('*') if x.is_file()}==paths|{'manifest.json'},
             'Unlisted or nonpublic original')
        for fn in sorted(paths|{'manifest.json'}):
            allfiles[s][name+'/'+fn]=safe_source(root,fn)
        rows=by[s,'HB'][o:o+n]
        counts,holds,zero=w.verify_shard(root,rows,s,'HB',o,w.OLD_PLAN if s=='86R' else w.c.PLAN_SHA)
        nr=counts.get('completeTextBills',0)
        need(nr in (0,n) and bool(zero)==(nr==0),'Unexpected partial/deferred receipt: recheck manually')
        if zero:
            zeros[s]+=1
        complete[s]+=nr
        summaries.append({'unit':u,'totals':dict(counts),'zeroReceiptRetry':zero})
        for row in rows:
            k=(s,row['bill'])
            hit=remaining[k]
            need(hit['attempts']==1 and hit['selection']=='first_empty_connection_retry'
                 and hit['latestWave'] in (7,8) and hit['zeroReceiptUnit'] is True,
                 'Not among first-empty source receipts')
            if zero:
                current=[h for h in holds if h['bill']==row['bill']]
                need(len(current)==1 and current[0]['type']=='history','Missing exact current hold receipt')
                prior_attempt={k:hit[k] for k in ('latestWave','lastUnit','holds','zeroReceiptUnit')}
                hit.update(attempts=2,latestWave=12,holds=current,lastUnit=u,previousAttempt=prior_attempt,
                           zeroReceiptUnit=True,selection='repeated_connection_hold')
            else:
                need(nr==n and not holds, 'Exact pilot full-completion claim failed replay')
                del remaining[k]
    need(dict(complete)=={'86R':100,'87R':200,'88R':300,'89R':0} and dict(zeros)=={'89R':2},'Log receipt counts differed from artifact replay')
    classes=Counter(x['selection'] for x in remaining.values())
    need(classes=={'repeated_connection_hold':500,
           'individual_receipt_review_required':221},'Unexpected remaining plan')
    a.output.mkdir(parents=True,exist_ok=False)
    vols=[make_bundle(a.output,s,f) for s,f in sorted(allfiles.items())]
    (a.output/'source-inventory.json').write_bytes(PIN.read_bytes())
    (a.output/'wave-twelve-continuation-plan.json').write_bytes(planfile.read_bytes())
    summary={'status':'verified_public_originals_not_admitted','production':False,'forecastEligible':False,
        'namedVoteAdmission':False,'waveTwelveSha':WAVE12,'archiveBase':ARCHIVE,'waveTwelveRun':49925264206,
        'planSha256':plan_digest,'inventorySha256':sha(PIN),'historyShards':8,'completeRegular':23317,
        'completeTargeted2019':4429,'targets':800,'newCompleteBySession':complete,'newZeroBySession':zeros,
        'waveTwelveUnits':summaries,'volumes':vols}
    a.plan_output.mkdir(parents=True,exist_ok=False)
    write(a.plan_output/'missing-only-targets.json',{'sourceWave':WAVE12,'scope':'review only; no automatic fetch',
        'officialBillPlans':prior['officialBillPlans'],'completeRegular':23317,'completeTargeted2019':4429,
        'missingTotal':len(remaining),'selectionCounts':classes,'missing':list(remaining.values()),'production':False})
    archived_plan=a.output/'missing-only-targets.json'
    archived_plan.write_bytes((a.plan_output/'missing-only-targets.json').read_bytes())
    summary['missingPlanSha256']=sha(archived_plan)
    write(a.output/'index.json',summary)
    verify(a.output)
    print(json.dumps({'verifiedComplete':complete,'zeroUnits':zeros,'missing':classes}))
def verify(root):
    x=read(root/'index.json')
    need(x['archiveBase']==ARCHIVE and x['waveTwelveSha']==WAVE12 and x['historyShards']==8
         and x['production'] is False and x['forecastEligible'] is False and x['namedVoteAdmission'] is False
         and (x['completeRegular'],x['completeTargeted2019'],x['targets'])==(23317,4429,800)
         and x['inventorySha256']==sha(PIN)==sha(root/'source-inventory.json')
         and x['planSha256']==sha(root/'wave-twelve-continuation-plan.json'), 'Archive/readback metadata pin mismatch')
    plan_path=safe_source(root,'missing-only-targets.json')
    plan=read(plan_path)
    need(sha(plan_path)==x['missingPlanSha256'] and plan['sourceWave']==WAVE12 and plan['missingTotal']==len(plan['missing'])==721
         and plan['selectionCounts']=={'repeated_connection_hold':500,'individual_receipt_review_required':221}
         and all(row['automaticFetch'] is False for row in plan['missing']), 'Missing-only ledger readback mismatch')
    need(len(x['volumes'])==4 and {v['file'] for v in x['volumes']}=={p.name for p in root.glob('*.zip')},
         'Volume census mismatch')
    bytes_total=0
    for v in x['volumes']:
        fn=v['file']
        need(re.fullmatch(r'wave-twelve-8[6-9]r-official-originals\.zip',fn), 'Invalid volume filename')
        f=safe_source(root,fn)
        need(f.stat().st_size==v['bytes']<MAX_ZIP and sha(f)==v['sha256'],'Volume identity mismatch')
        bytes_total+=v['bytes']
        with zipfile.ZipFile(f) as z:
            expected={d['path']:d for d in v['entries']}
            need(len(z.infolist())==len(expected) and set(z.namelist())==set(expected), 'ZIP member census mismatch')
            for e in z.infolist():
                pp=PurePosixPath(e.filename)
                need(not pp.is_absolute() and '..' not in pp.parts and not e.is_dir()
                     and not stat.S_ISLNK(e.external_attr>>16) and not e.flag_bits&1 and e.file_size<MAX_AGGREGATE,
                     'Unsafe ZIP member')
                b=z.read(e);v0=expected[e.filename]
                need(len(b)==e.file_size==v0['bytes'] and hashlib.sha256(b).hexdigest()==v0['sha256'], 'ZIP member rehash failed')
    need(bytes_total<MAX_AGGREGATE,'Aggregate archive size too large')
    print(json.dumps({'archiveVerified':True,'waveTwelveShards':8,'bytes':bytes_total,'volumes':4}))


if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('mode',choices=['pack','verify'])
    ap.add_argument('--output',type=Path,required=True)
    for name in ('regular','older','prior','plan','originals','plan-output'):
        ap.add_argument('--'+name,type=Path)
    a=ap.parse_args()
    if a.mode=='pack':
        need(all(getattr(a,k) is not None for k in ('regular','older','prior','plan','originals','plan_output')),
             'Pack requires only the exact pinned existing plans and source artifacts')
        pack(a)
    else:
        verify(a.output)
