#!/usr/bin/env python3
"""Reconcile unique coverage from permanent original archives, no source calls."""
import argparse
import collections
import hashlib
import importlib.util
import json
import pathlib
import re
import zipfile
spec=importlib.util.spec_from_file_location('retention',pathlib.Path(__file__).with_name('retain-texas-historical-originals.py'))
a=importlib.util.module_from_spec(spec)
spec.loader.exec_module(a)
p=a.p
ARCHIVE='5bb2fc6e3e7a4a89cbcfe240bf008b079df0bf51'
def main(args):
    a.verify(args.archive)
    index=json.loads((args.archive/'index.json').read_text())
    plans={};manifests=[];observations=collections.defaultdict(list)
    # First pass: exact plans and location of each archived shard. No raw
    # archive data is copied into the repository's ordinary source tree.
    for vol in index['volumes']:
        with zipfile.ZipFile(args.archive/vol['file']) as z:
            for name in z.namelist():
                if name.endswith('/bill-plan.json'):
                    body=z.read(name);digest=p.c.sha(body)
                    assert digest in (p.c.PLAN_SHA,p.OLD_PLAN)
                    assert digest not in plans
                    plans[digest]=json.loads(body)
                elif name.endswith('/manifest.json'):
                    manifests.append((vol['file'],name))
    assert set(plans)=={p.c.PLAN_SHA,p.OLD_PLAN} and len(manifests)==144
    all_rows=plans[p.c.PLAN_SHA]+plans[p.OLD_PLAN]
    by={(r['session'],r['bill']):r for r in all_rows}
    assert len(all_rows)==len(by)==28467
    p.old.validate_union([x['bill'] for x in plans[p.OLD_PLAN]])
    slices=collections.defaultdict(list)
    for row in all_rows:slices[row['session'],row['chamber']].append(row)
    assert {k:len(v) for k,v in slices.items()}==p.c.COUNTS|{('86R','HB'):2990,('86R','SB'):1785}
    by_vol=collections.defaultdict(list)
    for file,name in manifests:by_vol[file].append(name)
    replay_holds=[]
    for file,names in sorted(by_vol.items()):
        with zipfile.ZipFile(args.archive/file) as z:
            for name in sorted(names):
                m=json.loads(z.read(name));s=m['summary']
                session,chamber,off,n=(s[k] for k in ('session','chamber','offset','targetBills'))
                prefix=name.rsplit('/',1)[0];rows=slices[session,chamber][off:off+n]
                assert len(rows)==n and [b['bill'] for b in m['bills']]==[r['bill'] for r in rows]
                assert m['planSha256']==(p.OLD_PLAN if session=='86R' else p.c.PLAN_SHA)
                receipts={r['sourceUrl']:r for r in m['receipts']}
                assert len(receipts)==len(m['receipts'])==s['sourceReceipts']
                for row,bill in zip(rows,m['bills']):
                    key=(session,row['bill'])
                    assert bill['session']==session and bill['filedReportSha256']==row['filedReportSha256']
                    rec=receipts.get(row['historySourceUrl'])
                    record={'shard':prefix,'volume':file,'reportedStatus':bill['status'],'historyReceipt':None,'state':'history_missing','missingVersions':[]}
                    if rec is not None:
                        raw=z.read(prefix+'/'+rec['path'])
                        assert p.c.sha(raw)==rec['sha256']==bill.get('historySha256',rec['sha256'])
                        record['historyReceipt']={'url':rec['sourceUrl'],'sha256':rec['sha256'],'path':prefix+'/'+rec['path']}
                        try:
                            parsed=p.c.history(raw,row)
                        except Exception as exc:
                            record['state']='retained_history_parser_hold';record['reason']=str(exc)[:250]
                        else:
                            record['state']='history_parsed_versions_missing'
                            if bill['status']=='history_parsed_review_only':
                                # Compare original semantic parse, including exact version URLs,
                                # against the currently reviewed deterministic parser.
                                if bill.get('actions')!=parsed['actions'] or len(bill.get('versions',[]))!=len(parsed['versions']) or any(not all(v.get(k)==value for k,value in vv.items()) for v,vv in zip(bill['versions'],parsed['versions'])):
                                    record['state']='retained_history_parser_disagreement'
                                else:
                                    for version,vv in zip(bill['versions'],parsed['versions']):
                                        status=version['status']
                                        if status.endswith('_retained_review_only'):
                                            accepted=[t for t in version['attempts'] if t['status']==status]
                                            assert len(accepted)==1
                                            attempt=accepted[0];source=receipts[attempt['url']]
                                            assert attempt['sha256']==source['sha256']
                                            assert attempt['url'] in (vv.get('FTPHTMLURL'),vv.get('FTPPDFURL'))
                                            data=z.read(prefix+'/'+source['path'])
                                            assert p.c.sha(data)==source['sha256']
                                            if status.startswith('pdf'):assert data.startswith(b'%PDF-')
                                            elif status.startswith('html'):assert re.search(rb'<(?:html|!doctype)',data[:4096],re.I)
                                            else:raise ValueError('Unknown retained version status')
                                        else:
                                            assert status=='unresolved'
                                            record['missingVersions'].append({'description':vv['versionDescription'],'htmlUrl':vv.get('FTPHTMLURL'),'pdfUrl':vv.get('FTPPDFURL'),'retainedAttempts':[t for t in version.get('attempts',[]) if t.get('sha256')]})
                                    if not record['missingVersions']:record['state']='complete'
                            else:
                                record['state']='retained_history_new_parser_review'
                                record['missingVersions']=[{'description':v['versionDescription'],'htmlUrl':v.get('FTPHTMLURL'),'pdfUrl':v.get('FTPPDFURL')} for v in parsed['versions']]
                    else:
                        assert bill['status']!='history_parsed_review_only'
                        record['reason']=bill.get('reason','no receipt')
                    observations[key].append(record)
    counts=collections.defaultdict(collections.Counter);ledger=[];conflicts=[];recovery=[]
    for key,row in sorted(by.items()):
        obs=observations.get(key,[])
        digests={x['historyReceipt']['sha256'] for x in obs if x['historyReceipt']}
        complete=[x for x in obs if x['state']=='complete']
        if len(digests)>1:
            status='multiple_history_hashes_hold';conflicts.append({'session':key[0],'bill':key[1],'historyHashes':sorted(digests)})
        elif complete:status='complete'
        elif not obs:status='unrequested'
        elif any(x['state']=='history_parsed_versions_missing' for x in obs):status='missing_versions_only'
        elif digests:status='retained_history_review_hold'
        else:status='missing_history_only'
        counts[key[0],row['chamber']][status]+=1
        entry={'session':key[0],'bill':key[1],'chamber':row['chamber'],'status':status,'attempts':len(obs),
               'historySourceUrl':row['historySourceUrl'],'historySha256':next(iter(digests)) if len(digests)==1 else None}
        if complete and status=='complete':
            entry['retainedCompleteLocation']={'volume':complete[0]['volume'],'shard':complete[0]['shard']}
        ledger.append(entry)
        if status not in ('complete','unrequested'):
            recovery.append({**entry,'observations':obs})
    regular=sum(v['complete'] for (s,ch),v in counts.items() if s!='86R')
    older=sum(v['complete'] for (s,ch),v in counts.items() if s=='86R')
    summary={'archiveCommit':ARCHIVE,'scope':'through wave four only; wave five still separate','shardsReplayed':144,
             'planBills':28467,'regularComplete':regular,'targeted86rComplete':older,
             'priorReportedComplete':{'regular':10448,'targeted86r':1600},
             'completeDelta':{'regular':regular-10448,'targeted86r':older-1600},
             'partitionBySessionChamber':{s+':'+ch:dict(v) for (s,ch),v in counts.items()},
             'historyHashConflicts':len(conflicts),'missingOnlyRecoveryBills':len(recovery),
             'production':False,'namedVoteAdmission':False}
    args.output.mkdir(parents=True,exist_ok=False)
    for name,obj in [('coverage-summary.json',summary),('coverage-ledger.json',ledger),('missing-only-recovery.json',recovery),('history-hash-conflicts.json',conflicts)]:
        (args.output/name).write_text(json.dumps(obj,indent=2)+'\n')
    print(json.dumps(summary))
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('--archive',type=pathlib.Path,required=True)
    ap.add_argument('--output',type=pathlib.Path,required=True)
    main(ap.parse_args())
