#!/usr/bin/env python3
"""Reconcile repeated official TEC transaction IDs without emitting row values.
A matching identifier is not authority to collapse economic records.
"""
import argparse
import collections
import gzip
import importlib.util
import io
import json
import pathlib
import re
import zipfile
spec=importlib.util.spec_from_file_location('archive',pathlib.Path(__file__).with_name('verify-texas-tec-archive.py'))
v=importlib.util.module_from_spec(spec)
spec.loader.exec_module(v)
FIELDS={'Contribution':'contributionInfoId','Expenditure':'expendInfoId','Loan':'loanInfoId'}
PROVENANCE={'sourceMember','csvRecordEndingLine'}
ANNOTATIONS={'filingAccountRelationship','supersededReport','specialReportingOverlapRisk'}
def canonical(data):
    return v.sha(json.dumps(data,sort_keys=True,ensure_ascii=True,separators=(',',':')).encode())
def stream(directory):
    for name,(size,pin) in v.PINS.items():
        if 'Transaction Records' not in name:continue
        body=(directory/name).read_bytes()
        assert (len(body),v.sha(body))==(size,pin)
        period=re.search(r'(\d{4}-\d{4})\.zip$',name)[1]
        with zipfile.ZipFile(io.BytesIO(body)) as z:
            members={pathlib.PurePosixPath(x.filename).name:x for x in v.verify_zip(z)}
            for kind,idfield in FIELDS.items():
                raw=z.read(members[f'Texas TEC {kind} Records {period}.jsonl.gz'])
                expected_size,expected_sha,expected_rows,_,_=v.DETAIL[kind,period]
                assert (len(raw),v.sha(raw))==(expected_size,expected_sha)
                count=0
                with gzip.GzipFile(fileobj=io.BytesIO(raw)) as src:
                    for line in src:
                        assert len(line)<=2*1024*1024
                        row=json.loads(line);count+=1
                        report=v.scalar(row,('reportInfoIdent','reportId','reportIdent','reportID','report_id'),'report')
                        filer=v.scalar(row,('filerId','filerIdent','filerID','filer_id'),'filer')
                        ident=v.scalar(row,(idfield,),'transaction')
                        assert row['filingAccountRelationship'] in ('direct_candidate_or_officeholder','associated_specific_purpose_committee_separate')
                        assert isinstance(row['sourceMember'],str) and isinstance(row['csvRecordEndingLine'],int) and row['csvRecordEndingLine']>0
                        yield kind,period,report,filer,ident,row
                assert count==expected_rows
def main(a):
    prior=json.loads(a.prior.read_text())
    assert prior['archiveCommit']==v.ARCHIVE_COMMIT and prior['detailRows']==850968
    assert prior['physicalSourceLocatorCollisions']=={'keys':0,'extraRows':0}
    assert prior['stableIdCollisionsAcrossReportsOrRows']==prior['stableIdCollisionsWithinReport']=={'keys':2859,'extraRows':2897}
    assert prior['reportAccountCoverage']['ambiguousReportAccountBindings']==0
    assert all(x['stableIdMissing']==0 and x['physicalLocatorMissing']==0 for x in prior['files'])
    counts=collections.Counter((kind,ident) for kind,period,report,filer,ident,row in stream(a.archive))
    duplicate={key for key,n in counts.items() if n>1}
    assert len(duplicate)==2859 and sum(counts[k]-1 for k in duplicate)==2897 and sum(counts.values())==850968
    groups=collections.defaultdict(list)
    for kind,period,report,filer,ident,row in stream(a.archive):
        key=kind,ident
        if key not in duplicate:continue
        semantic={k:value for k,value in row.items() if k not in PROVENANCE|ANNOTATIONS}
        annotations={k:row.get(k) for k in ANNOTATIONS}
        groups[key].append({'period':period,'report':report,'filer':filer,'relationship':row['filingAccountRelationship'],
                            'member':row['sourceMember'],'line':row['csvRecordEndingLine'],
                            'payload':canonical(semantic),'annotatedPayload':canonical({k:value for k,value in row.items() if k not in PROVENANCE}),
                            'fields':{k:canonical(value) for k,value in semantic.items()},'annotation':canonical(annotations)})
    assert set(groups)==duplicate and all(len(rows)==counts[key] for key,rows in groups.items())
    classes=collections.defaultdict(collections.Counter);changed=collections.defaultdict(collections.Counter)
    locations=collections.Counter();multi=collections.Counter()
    conflict_groups=0;group_receipts=[]
    for (kind,ident),rows in groups.items():
        distinct=lambda field:len({r[field] for r in rows})
        assert distinct('report')==1 and distinct('filer')==1 and distinct('relationship')==1
        assert len({(r['member'],r['line']) for r in rows})==len(rows)
        if distinct('annotatedPayload')==1:category='exact_nonlocator_payload_repeated'
        elif distinct('payload')==1:category='same_payload_annotation_difference'
        else:
            category='conflicting_source_payload';conflict_groups+=1
            keys=set().union(*(set(r['fields']) for r in rows))
            for field in keys:
                if len({r['fields'].get(field,'__missing__') for r in rows})>1:
                    # Only source-schema keys; no raw values or identifying IDs.
                    assert re.fullmatch(r'[A-Za-z_][A-Za-z_0-9]{0,79}',field)
                    changed[kind][field]+=1
        classes[kind][category]+=1
        multi[kind]+=len(rows)-1
        locations['same_csv_member' if distinct('member')==1 else 'multiple_csv_members']+=1
        locations['same_archive_period' if distinct('period')==1 else 'multiple_archive_periods']+=1
        # Commit only an aggregate projection digest over the canonical group
        # facts. The individual identifiers, hashes and row values stay in memory.
        group_receipts.append([kind,ident,rows[0]['report'],rows[0]['filer'],category,len(rows),
                               sorted((r['member'],r['line'],r['annotatedPayload']) for r in rows)])
    summary={'status':'repeat_identifier_reconciled_review_only','production':False,'archiveCommit':v.ARCHIVE_COMMIT,
             'rowsReplayed':sum(counts.values()),'repeatedIdentifierGroups':len(groups),
             'extraRowsRetained':sum(multi.values()),'classificationByKind':{k:dict(x) for k,x in classes.items()},
             'extraRowsByKind':dict(multi),'groupSourceLocationCounts':dict(locations),
             'conflictingPayloadGroups':conflict_groups,'changedFieldGroupCounts':{k:dict(x) for k,x in changed.items()},
             'repeatGroupProjectionSha256':v.projection(group_receipts),
             'physicalSourceRowsRetained':850968,'deduplication':'none; all physical rows preserved',
             'privateSeatJoin':'held_missing_exact_private_inputs','loanIndependentProjection':'held_malformed_reference_pin'}
    a.output.parent.mkdir(parents=True,exist_ok=True)
    a.output.write_text(json.dumps(summary,indent=2)+'\n')
    print(json.dumps(summary))
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    for flag in ('archive','prior','output'):parser.add_argument('--'+flag,type=pathlib.Path,required=True)
    try:main(parser.parse_args())
    except Exception:raise SystemExit('Repeat-ID reconciliation failed a source or scope gate; no raw rows emitted.')
