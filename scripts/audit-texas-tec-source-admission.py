#!/usr/bin/env python3
"""Aggregate-only Texas TEC source-admission audit. No private join, donor output,
financial totals, legal inference, database, new source download or Vercel.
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
DIRECT='direct_candidate_or_officeholder'
ASSOCIATED='associated_specific_purpose_committee_separate'
KINDS=('Contribution','Expenditure','Loan')
def safe_scalar(row,key):
    x=row.get(key)
    if isinstance(x,bool) or not isinstance(x,(str,int)):return None
    s=str(x).strip()
    return s if re.fullmatch(r'[0-9]{1,40}',s) else None
def flags(row,key):
    x=row.get(key)
    # Preserve source annotations as observed, not a legal interpretation.
    if x is True or x=='Y' or x=='true':return 'true_or_Y'
    if x is False or x=='N' or x=='false':return 'false_or_N'
    if x is None or x=='':return 'missing'
    return 'other'
def audit(directory,receipt,output):
    old=json.loads(receipt.read_text())
    assert old['archiveCommit']==v.ARCHIVE_COMMIT and old['financeLedgerSha256']==v.FINANCE_LEDGER_SHA and old['identityLedgerSha256']==v.IDENTITY_LEDGER_SHA
    assert old['status']=='archive_source_replay_verified_private_projection_holds_remain' and old['reportsWithTransactions']==5169 and old['filersWithTransactions']==187
    assert old['seatProjectionStatus']=='private_report_to_seat_join_required' and old['pdfCount']==181
    assert old['transactionTotals']=={'contribution':529494,'expenditure':320901,'loan':573}
    reports=collections.defaultdict(set);filer_roles=collections.defaultdict(set);per_report=collections.defaultdict(collections.Counter)
    report_flags=collections.defaultdict(lambda:collections.defaultdict(set))
    locators=collections.Counter();tx_keys=collections.Counter();tx_report_keys=collections.Counter()
    pdf_ids=set();audit_files=[];counts=collections.Counter()
    for name,(size,pin) in v.PINS.items():
        body=(directory/name).read_bytes()
        assert (len(body),v.sha(body))==(size,pin)
        with zipfile.ZipFile(io.BytesIO(body)) as z:
            files=v.verify_zip(z)
            if name.startswith('Blaine'):continue
            if 'Original Reports Part' in name:
                rows=[]
                for member in files:
                    if not member.filename.lower().endswith('.pdf'):continue
                    m=re.fullmatch(r'TEC-([0-9]+)\.pdf',member.filename);assert m
                    ident=m[1];assert ident not in pdf_ids;pdf_ids.add(ident)
                    raw=z.read(member);assert raw.startswith(b'%PDF-')
                    rows.append([member.filename,len(raw),v.sha(raw)])
                part=int(re.search(r'Part (\d+)',name)[1])
                assert (len(rows),v.projection(rows))==v.PDF_PROJECTIONS[part]
                continue
            period=re.search(r'(\d{4}-\d{4})\.zip$',name)[1]
            byname={pathlib.PurePosixPath(x.filename).name:x for x in files}
            assert len(byname)==len(files)
            for kind in KINDS:
                raw=z.read(byname[f'Texas TEC {kind} Records {period}.jsonl.gz'])
                exact,_,_=v.detail_replay(raw,kind,period)
                prior=[x for x in old['details'] if (x['type'],x['period'])==(kind.lower(),period)]
                assert len(prior)==1 and prior[0]==exact
                local_flags=collections.defaultdict(collections.Counter)
                stable_missing=locator_missing=0
                # TEC uses expendInfoId in some bulk export layouts.
                # Accept only explicit transaction-ID fields, not a report,
                # filer, donor/payee, or CSV line number.
                id_fields={'Contribution':('contributionInfoId',),
                           'Expenditure':('expenditureInfoId','expendInfoId'),
                           'Loan':('loanInfoId',)}[kind]
                fields_seen=collections.Counter()
                schemas=collections.Counter()
                total=0
                with gzip.GzipFile(fileobj=io.BytesIO(raw)) as src:
                    for line in src:
                        total+=1
                        if len(line)>2*1024*1024:raise ValueError('Unbounded detail row')
                        row=json.loads(line)
                        report=v.scalar(row,('reportInfoIdent','reportId','reportIdent','reportID','report_id'),'report')
                        filer=v.scalar(row,('filerId','filerIdent','filerID','filer_id'),'filer')
                        rel=row['filingAccountRelationship']
                        assert rel in (DIRECT,ASSOCIATED)
                        reports[report].add((filer,rel));filer_roles[filer].add(rel);counts[kind.lower()]+=1
                        per_report[report,filer,rel][kind.lower()]+=1
                        for flag in ('supersededReport','specialReportingOverlapRisk','infoOnlyFlag','itemizeFlag'):
                            val=flags(row,flag);local_flags[flag][val]+=1;report_flags[report][flag].add(val)
                        # A source locator is a physical row address only, not
                        # the deduplication key of a contribution/loan/payment.
                        member=row.get('sourceMember');lineno=row.get('csvRecordEndingLine')
                        if isinstance(member,str) and 1<=len(member)<=256 and isinstance(lineno,int) and not isinstance(lineno,bool) and lineno>0:
                            locators[member,lineno]+=1
                        else:locator_missing+=1
                        # Log only fixed, source-schema field names and type
                        # presence counts. Never print any record values.
                        vals={safe_scalar(row,k) for k in id_fields if safe_scalar(row,k) is not None}
                        for k in id_fields:
                            if safe_scalar(row,k) is not None:fields_seen[k]+=1
                        for k in row:
                            if re.fullmatch(r'[A-Za-z_][A-Za-z_0-9]{0,79}',k) and re.search(r'(?:InfoId|InfoIdent|RecordId)$',k):schemas[k]+=1
                        stable=next(iter(vals)) if len(vals)==1 else None
                        if stable is None:stable_missing+=1
                        else:
                            tx_keys[kind,stable]+=1
                            tx_report_keys[kind,report,stable]+=1
                assert total==exact['rows']
                audit_files.append({'type':kind.lower(),'period':period,'rows':total,'stableIdMissing':stable_missing,'physicalLocatorMissing':locator_missing,
                                    'sourceFlags':{k:dict(vv) for k,vv in local_flags.items()},'transactionIdFields':dict(fields_seen),'schemaIdFieldPresence':dict(schemas),'projectionStatus':exact['independentProjectionStatus']})
    assert len(reports)==5169 and len(filer_roles)==187 and len(pdf_ids)==181 and dict(counts)==old['transactionTotals']
    report_conflicts=sum(len(x)>1 for x in reports.values());filer_conflicts=sum(len(x)>1 for x in filer_roles.values())
    def collisions(c):return {'keys':sum(n>1 for n in c.values()),'extraRows':sum(n-1 for n in c.values() if n>1)}
    report_summary={'reports':len(reports),'filers':len(filer_roles),'ambiguousReportAccountBindings':report_conflicts,'filersWithMultipleRelationships':filer_conflicts,
       'directReportCount':sum(len(x)==1 and next(iter(x))[1]==DIRECT for x in reports.values()),
       'associatedReportCount':sum(len(x)==1 and next(iter(x))[1]==ASSOCIATED for x in reports.values()),
       'reportAccountProjectionSha256':v.projection([[r,fil,rel,dict(sorted(n.items()))] for (r,fil,rel),n in per_report.items()]),
       'pdfFilenameReportIdsAlsoInTransactions':len(pdf_ids&set(reports)),'pdfFilenameReportIdsNotInTransactionRows':len(pdf_ids-set(reports)),
       'pdfLinkageStatus':'filename_only_not_content_or_filer_identity_proof'}
    summary={'status':'source_integrity_review_only','production':False,'archiveCommit':v.ARCHIVE_COMMIT,
             'detailRows':sum(counts.values()),'reportAccountCoverage':report_summary,'files':audit_files,
             'physicalSourceLocatorCollisions':collisions(locators),'stableIdCollisionsAcrossReportsOrRows':collisions(tx_keys),
             'stableIdCollisionsWithinReport':collisions(tx_report_keys),
             'reportsWithMixedSourceAnnotations':{flag:sum(len(x[flag])>1 for x in report_flags.values()) for flag in ('supersededReport','specialReportingOverlapRisk','infoOnlyFlag','itemizeFlag')},
             'reportsWithTrueSourceAnnotation':{flag:sum('true_or_Y' in x[flag] for x in report_flags.values()) for flag in ('supersededReport','specialReportingOverlapRisk','infoOnlyFlag','itemizeFlag')},
             'privateSeatJoin':'held_missing_exact_private_inputs','loanIndependentProjection':'held_malformed_reference_pin',
             'deduplication':'not_authorized_collision_and_flag_counts_only','fullOfficialBulkReplay':'not_performed'}
    output.parent.mkdir(parents=True,exist_ok=True)
    output.write_text(json.dumps(summary,indent=2)+'\n')
    print(json.dumps(summary))
if __name__=='__main__':
    p=argparse.ArgumentParser()
    for flag in ('archive','prior-receipt','output'):p.add_argument('--'+flag,type=pathlib.Path,required=True)
    a=p.parse_args()
    try:audit(a.archive,a.prior_receipt,a.output)
    except Exception:
        # Never print a row/key value through an exception or traceback.
        raise SystemExit('Source admission audit failed; review aggregate gate or schema offline.')
,k):schemas[k]+=1
                        stable=next(iter(vals)) if len(vals)==1 else None
                        if stable is None:stable_missing+=1
                        else:
                            tx_keys[kind,stable]+=1
                            tx_report_keys[kind,report,stable]+=1
                assert total==exact['rows']
                audit_files.append({'type':kind.lower(),'period':period,'rows':total,'stableIdMissing':stable_missing,'physicalLocatorMissing':locator_missing,
                                    'sourceFlags':{k:dict(vv) for k,vv in local_flags.items()},'projectionStatus':exact['independentProjectionStatus']})
    assert len(reports)==5169 and len(filer_roles)==187 and len(pdf_ids)==181 and dict(counts)==old['transactionTotals']
    report_conflicts=sum(len(x)>1 for x in reports.values());filer_conflicts=sum(len(x)>1 for x in filer_roles.values())
    def collisions(c):return {'keys':sum(n>1 for n in c.values()),'extraRows':sum(n-1 for n in c.values() if n>1)}
    report_summary={'reports':len(reports),'filers':len(filer_roles),'ambiguousReportAccountBindings':report_conflicts,'filersWithMultipleRelationships':filer_conflicts,
       'directReportCount':sum(len(x)==1 and next(iter(x))[1]==DIRECT for x in reports.values()),
       'associatedReportCount':sum(len(x)==1 and next(iter(x))[1]==ASSOCIATED for x in reports.values()),
       'reportAccountProjectionSha256':v.projection([[r,fil,rel,dict(sorted(n.items()))] for (r,fil,rel),n in per_report.items()]),
       'pdfFilenameReportIdsAlsoInTransactions':len(pdf_ids&set(reports)),'pdfFilenameReportIdsNotInTransactionRows':len(pdf_ids-set(reports)),
       'pdfLinkageStatus':'filename_only_not_content_or_filer_identity_proof'}
    summary={'status':'source_integrity_review_only','production':False,'archiveCommit':v.ARCHIVE_COMMIT,
             'detailRows':sum(counts.values()),'reportAccountCoverage':report_summary,'files':audit_files,
             'physicalSourceLocatorCollisions':collisions(locators),'stableIdCollisionsAcrossReportsOrRows':collisions(tx_keys),
             'stableIdCollisionsWithinReport':collisions(tx_report_keys),
             'reportsWithMixedSourceAnnotations':{flag:sum(len(x[flag])>1 for x in report_flags.values()) for flag in ('supersededReport','specialReportingOverlapRisk','infoOnlyFlag','itemizeFlag')},
             'reportsWithTrueSourceAnnotation':{flag:sum('true_or_Y' in x[flag] for x in report_flags.values()) for flag in ('supersededReport','specialReportingOverlapRisk','infoOnlyFlag','itemizeFlag')},
             'privateSeatJoin':'held_missing_exact_private_inputs','loanIndependentProjection':'held_malformed_reference_pin',
             'deduplication':'not_authorized_collision_and_flag_counts_only','fullOfficialBulkReplay':'not_performed'}
    output.parent.mkdir(parents=True,exist_ok=True)
    output.write_text(json.dumps(summary,indent=2)+'\n')
    print(json.dumps(summary))
if __name__=='__main__':
    p=argparse.ArgumentParser()
    for flag in ('archive','prior-receipt','output'):p.add_argument('--'+flag,type=pathlib.Path,required=True)
    a=p.parse_args()
    try:audit(a.archive,a.prior_receipt,a.output)
    except Exception:
        # Never print a row/key value through an exception or traceback.
        raise SystemExit('Source admission audit failed; review aggregate gate or schema offline.')
