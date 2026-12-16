#!/usr/bin/env python3
"""Archive only the exact wave-seven public source entities and derive a missing-only plan."""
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
PIN = ROOT / 'research/texas-wave7-archive-inventory.json'
WAVE7 = '2c094868c1d604ef9b9ac2b27993ed9329c4cd34'
ARCHIVE = '779e15b5d10ac728d0232e63c81bc821d4032c75'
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


def load_source_verifier():
    spec = importlib.util.spec_from_file_location('retained_verifier', ROOT / 'scripts/continue-texas-historical-bills.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def safe_source(root, relative):
    path = root / relative
    need(path.is_file() and not path.is_symlink() and path.resolve().is_relative_to(root.resolve()), 'Untrusted original file')
    return path


def key(session, bill):
    return session, bill


def official_counts(covered):
    return [sum(v['status']=='complete' and k[0]!='86R' for k,v in covered.items()),
            sum(v['status']=='complete' and k[0]=='86R' for k,v in covered.items())]


def update_coverage(covered, by, wave, units, holds):
    """Advance using an independently verified plan; never infer completion from a successful job."""
    encountered = set()
    held = {}
    for h in holds:
        held.setdefault(key(h['session'],h['bill']), []).append(h)
    for shard in units:
        u = shard['unit']
        s,ch,o,n = (u[k] for k in ('session','chamber','offset','limit'))
        rows = by[s,ch][o:o+n]
        need(len(rows)==n and n==shard['totals']['targetBills'], 'Wave unit outside official plan or totals')
        complete = 0
        for b in rows:
            k = key(s,b['bill'])
            need(k not in encountered and k in covered, 'Duplicate or foreign bill in wave')
            encountered.add(k)
            prior = covered[k]
            need(prior['status']!='complete'
                 and (prior['status']=='unrequested') == (u['kind']=='new'), 'Successful bill or unexpected attempt history repeated')
            prior['attempts'] += 1
            if captured := held.get(k):
                kinds = {h['type'] for h in captured}
                need(kinds in ({'history'},{'version'}),'Unknown or mixed unresolved source disposition')
                if kinds=={'version'}:
                    prior.update(status='missing_versions_only', holds=captured)
                elif prior['status'] not in ('missing_versions_only','retained_history_review_hold','multiple_history_hashes_hold'):
                    prior.update(status='missing_history_only', holds=captured)
            else:
                # verify_shard independently reported the exact complete count;
                # if it had a hidden versionless source this assertion fails.
                need(prior['status']!='multiple_history_hashes_hold','Conflicting history must not be silently treated as complete')
                prior.update(status='complete', holds=[])
                complete += 1
            prior.update(latestWave=wave,lastUnit=u,zeroReceiptUnit=shard['zeroReceiptRetry'])
        need(complete==shard['totals'].get('completeTextBills',0), 'A manifest holds or completion list does not reconcile to the exact total')
    need(set(held)<=encountered, 'An unresolved hold did not belong to any exact unit')


def make_bundle(out, session, files):
    entries = []
    path = out / f'wave-seven-{session.lower()}-official-originals.zip'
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


def expected_metadata(doc, verifier):
    need(doc['planSha256']==verifier.c.PLAN_SHA and doc['86rPlanSha256']==verifier.OLD_PLAN, 'Prior replay did not bind the two frozen plans')


def pack(a):
    p=load_source_verifier()
    pins=read(PIN)
    need(pins['waveHead']==WAVE7 and pins['archiveBase']==ARCHIVE and pins['waveRun']==49639670693,
         'Unexpected wave or archival base pin')
    w6=read(a.wave6_plan/'continuation-plan.json')
    w7=read(a.wave7_plan/'continuation-plan.json')
    for d in [w6,w7]:
        expected_metadata(d,p)
    need(w6['cumulativeComplete']=={'regularComplete':12979,'targeted86rComplete':2200}
         and w7['cumulativeComplete']=={'regularComplete':15841,'targeted86rComplete':2900}
         and w7['priorRun']==49612077031, 'Prior checkpoint counts or provenance changed')
    by=p.get_plans(a.regular,a.older)
    catalog={key(s,b['bill']):dict(chamber=ch,offset=i,historySourceUrl=b['historySourceUrl'])
             for (s,ch),rows in by.items() for i,b in enumerate(rows)}
    need(len(catalog)==REG+TARGETED_2019,'Official bill-plan population does not match')
    baseline=read(a.wave4_coverage/'coverage-summary.json')
    need(baseline['archiveCommit']==OLD_WAVE4_ARCHIVE and baseline['shardsReplayed']==144 and baseline['planBills']==len(catalog)
         and baseline['historyHashConflicts']==0 and baseline['production'] is False, 'Wave-four ledger not from the verified archive')
    covered={}
    for row in read(a.wave4_coverage/'coverage-ledger.json'):
        k=key(row['session'],row['bill'])
        need(k in catalog and k not in covered and all(row[x]==catalog[k][x] for x in ('chamber','historySourceUrl')),
             'Frozen baseline does not reconcile to official plan')
        covered[k]={'status':row['status'],'attempts':row['attempts'],'latestWave':4 if row['attempts'] else None,'holds':[]}
    need(set(covered)==set(catalog) and official_counts(covered)==[10448,1600], 'Exact through-wave-four baseline differs')
    need(len(w6['verifiedShards'])==35 and len(w7['verifiedShards'])==41, 'Earlier replay shard counts differ')
    update_coverage(covered,by,5,w6['verifiedShards'],w6['holds'])
    need(official_counts(covered)==[12979,2200], 'Wave-five cumulative mismatch')
    update_coverage(covered,by,6,w7['verifiedShards'],w7['holds'])
    need(official_counts(covered)==[15841,2900], 'Wave-six cumulative mismatch')

    has=lambda u:f"texas-history-wave-seven-{u['session']}-{u['chamber']}-{u['offset']}-{WAVE7}"
    wanted={has(u):u for u in w7['units']}
    need(len(wanted)==40 and sum(u['limit'] for u in wanted.values())==3935
         and sum(u['limit'] for u in wanted.values() if u['kind']=='new')==3635
         and set(wanted)=={r['name'] for r in pins['artifacts']}
         and set(wanted)=={d.name for d in a.wave7_originals.iterdir() if d.is_dir() and not d.is_symlink()},
         'Exact wave-seven inventory changed')
    source_files={s:{} for s in ('86R','87R','88R','89R')}
    fresh_verified=[]; fresh_holds=[]; groups={}
    for prefix,u in sorted(wanted.items()):
        s,ch,o,n=(u[x] for x in ('session','chamber','offset','limit'))
        directory=a.wave7_originals/prefix
        mpath=safe_source(directory,'manifest.json')
        manifest=read(mpath)
        need(all(row['sourceUrl'].startswith('ftp://'+p.c.HOST+'/bills/') for row in manifest['receipts']),
             'Nonpublic or non-TLO original not permitted')
        paths={row['path'] for row in manifest['receipts']}
        need(all(re.fullmatch(r'originals/[a-f0-9]{64}\.(xml|html|pdf)',pn) for pn in paths), 'Unexpected receipt path')
        need({x.relative_to(directory).as_posix() for x in directory.rglob('*') if x.is_file()}==paths|{'manifest.json'},
             'Unlisted artifact entity')
        source_files[s][prefix+'/manifest.json']=mpath
        for pn in sorted(paths):
            source_files[s][prefix+'/'+pn]=safe_source(directory,pn)
        counts,missing,zero=p.verify_shard(directory,by[s,ch][o:o+n],s,ch,o,p.OLD_PLAN if s=='86R' else p.c.PLAN_SHA)
        fresh_holds.extend(missing)
        fresh_verified.append({'unit':u,'totals':dict(counts),'zeroReceiptRetry':zero})
        groups.setdefault(s+':'+ch,Counter()).update(counts)
    update_coverage(covered,by,7,fresh_verified,fresh_holds)
    need(official_counts(covered)==[18464,3839], 'Wave-seven cumulative mismatch')

    # Do not add whole failed or partial shards to automatic retry. Report exact
    # missing rows, and preserve reviewed histories and all earlier retry holds.
    plan=[]
    counts_by={}
    repeat_deferred={(u['session'],u['chamber'],u['offset']) for u in w7['repeatedConnectionHolds']}
    first_retry=set()
    for h in fresh_verified:
        u=h['unit']
        if h['zeroReceiptRetry'] and u['kind']=='new':
            first_retry.add((u['session'],u['chamber'],u['offset']))
        if h['zeroReceiptRetry'] and u['kind']!='new':
            repeat_deferred.add((u['session'],u['chamber'],u['offset']))
    repeat_keys={key(s,b['bill']) for s,ch,o in repeat_deferred for b in by[s,ch][o:o+100]}
    retry_keys={key(s,b['bill']) for s,ch,o in first_retry for b in by[s,ch][o:o+100]}
    for k,v in sorted(covered.items(),key=lambda entry:(entry[0][0],catalog[entry[0]]['chamber'],catalog[entry[0]]['offset'])):
        src=catalog[k]
        counts_by.setdefault(k[0]+':'+src['chamber'],Counter())[v['status']]+=1
        if v['status']=='complete':
            continue
        eligibility='untouched' if v['status']=='unrequested' else (
            'repeated_connection_hold' if k in repeat_keys else
            'first_empty_connection_retry' if k in retry_keys else 'individual_receipt_review_required')
        plan.append(dict(session=k[0],bill=k[1],**src,**v,selection=eligibility,automaticFetch=False))
    need(len(plan)==6164 and sum(x['selection']=='untouched' for x in plan)==5443
         and sum(x['selection']=='first_empty_connection_retry' for x in plan)==200
         and sum(x['selection']=='repeated_connection_hold' for x in plan)==300, 'Missing-only scope totals changed')

    a.output.mkdir(parents=True,exist_ok=False)
    vols=[make_bundle(a.output,s,f) for s,f in sorted(source_files.items())]
    (a.output/'source-inventory.json').write_bytes(PIN.read_bytes())
    (a.output/'wave-seven-continuation-plan.json').write_bytes((a.wave7_plan/'continuation-plan.json').read_bytes())
    summary={'status':'verified_public_originals_not_admitted','production':False,'forecastEligible':False,
        'namedVoteAdmission':False,'waveSevenSha':WAVE7,'archiveBase':ARCHIVE,'waveSevenRuns':49639670693,
        'planSha256':sha(a.output/'wave-seven-continuation-plan.json'),'inventorySha256':sha(PIN),
        'historyShards':40,'completeRegular':18464,'completeTargeted2019':3839,'targets':3935,
        'perSessionChamber':counts_by,'waveSevenUnits':fresh_verified,'volumes':vols}
    write(a.output/'index.json',summary)
    a.plan_output.mkdir(parents=True,exist_ok=False)
    write(a.plan_output/'missing-only-targets.json',{'sourceWave':WAVE7,'scope':'review only; no automatic fetch',
        'officialBillPlans':{'regular':p.c.PLAN_SHA,'targeted2019':p.OLD_PLAN},'completeRegular':18464,
        'completeTargeted2019':3839,'missingTotal':len(plan),'perSessionChamber':counts_by,
        'selectionCounts':Counter(row['selection'] for row in plan),'missing':plan,'production':False})
    verify(a.output)
    print(json.dumps({'missing':len(plan),'selection':Counter(row['selection'] for row in plan),'completeByChamber':{k:v['complete'] for k,v in counts_by.items()}}))


def verify(root):
    x=read(root/'index.json')
    need(x['archiveBase']==ARCHIVE and x['waveSevenSha']==WAVE7 and x['historyShards']==40
         and x['production'] is False and x['forecastEligible'] is False and x['namedVoteAdmission'] is False
         and (x['completeRegular'],x['completeTargeted2019'],x['targets'])==(18464,3839,3935)
         and x['inventorySha256']==sha(PIN)==sha(root/'source-inventory.json')
         and x['planSha256']==sha(root/'wave-seven-continuation-plan.json'), 'Archive/readback metadata pin mismatch')
    need(len(x['volumes'])==4 and {v['file'] for v in x['volumes']}=={p.name for p in root.glob('*.zip')},
         'Volume census mismatch')
    bytes_total=0
    for v in x['volumes']:
        fn=v['file']
        need(re.fullmatch(r'wave-seven-8[6-9]r-official-originals\.zip',fn), 'Invalid volume filename')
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
    print(json.dumps({'archiveVerified':True,'waveSevenShards':40,'bytes':bytes_total,'volumes':4}))


if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('mode',choices=['pack','verify'])
    ap.add_argument('--output',type=Path,required=True)
    for name in ('regular','older','wave4-coverage','wave6-plan','wave7-plan','wave7-originals','plan-output'):
        ap.add_argument('--'+name,type=Path)
    a=ap.parse_args()
    if a.mode=='pack':
        need(all(getattr(a,k) is not None for k in ('regular','older','wave4_coverage','wave6_plan','wave7_plan','wave7_originals','plan_output')),
             'Pack requires only the exact pinned existing plans and source artifacts')
        pack(a)
    else:
        verify(a.output)
