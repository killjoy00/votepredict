#!/usr/bin/env python3
"""Review-only TEC source-grain contract. No private joins or financial sums."""
import argparse
import collections
import importlib.util
import json
import pathlib
import re
spec=importlib.util.spec_from_file_location('repeats',pathlib.Path(__file__).with_name('reconcile-texas-tec-repeat-ids.py'))
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
v=p.v
def main(a):
    prior=json.loads(a.prior.read_text())
    assert prior['archiveCommit']==v.ARCHIVE_COMMIT and prior['rowsReplayed']==850968
    assert prior['repeatGroupProjectionSha256']=='14337f821502abda3e720551f380bff6590ab4978b46bfa23bca3c67fcc86b92'
    assert prior['repeatedIdentifierGroups']==2859 and prior['extraRowsRetained']==2897
    physical=set();ids=collections.Counter();source_counts=collections.Counter();schemas=collections.defaultdict(collections.Counter)
    report_roles=collections.defaultdict(set)
    for kind,period,report,filer,ident,row in p.stream(a.archive):
        member=row['sourceMember'];line=row['csvRecordEndingLine']
        assert re.fullmatch(r'[A-Za-z0-9_./ -]{1,256}',member) and '..' not in pathlib.PurePosixPath(member).parts
        physical_key=(member,line)
        assert physical_key not in physical;physical.add(physical_key)
        ids[kind,report,filer,ident]+=1
        source_counts[period,kind,member]+=1
        report_roles[report].add((filer,row['filingAccountRelationship']))
        for field in row:
            assert re.fullmatch(r'[A-Za-z_][A-Za-z_0-9]{0,79}',field)
            schemas[period,kind,member][field]+=1
    assert len(physical)==850968 and len(report_roles)==5169 and all(len(x)==1 for x in report_roles.values())
    repeats={key for key,n in ids.items() if n>1}
    assert len(repeats)==2859 and sum(ids[k]-1 for k in repeats)==2897 and all(k[0]=='Expenditure' for k in repeats)
    groups=collections.defaultdict(list)
    for kind,period,report,filer,ident,row in p.stream(a.archive):
        key=kind,report,filer,ident
        if key not in repeats:continue
        groups[key].append((period,row))
    assert set(groups)==repeats
    source_combinations=collections.Counter();differences=collections.Counter();shared=collections.Counter();nonblank=collections.Counter()
    core_conflicts=0;all_receipts=[]
    for key,rows in groups.items():
        members=tuple(sorted({row['sourceMember'] for _,row in rows}))
        source_combinations[(rows[0][0],members)]+=1
        assert len({period for period,_ in rows})==1 and len(members)>1
        cols=set().union(*(set(row) for _,row in rows))-p.PROVENANCE-p.ANNOTATIONS
        changes=[]
        for col in cols:
            values={p.canonical({'present':col in row,'value':row.get(col)}) for _,row in rows}
            if len(values)>1:differences[col]+=1;changes.append(col)
            else:shared[col]+=1
            if all(row.get(col) not in (None,'') for _,row in rows):nonblank[col]+=1
        # Report/filer identity and source row addresses are proven separately.
        # An invariant amount/date does not certify economic event uniqueness.
        if any(re.search(r'amount|date|(?:^|_)dt$|exp[end]*dt|descr|category|sched',col,re.I) for col in changes):core_conflicts+=1
        all_receipts.append([list(key),members,len(rows),sorted(changes)])
    counts=[{'period':period,'kind':kind,'sourceMember':member,'rows':n,'schemaFields':dict(sorted(schemas[period,kind,member].items()))}
            for (period,kind,member),n in sorted(source_counts.items())]
    summary={'status':'source_grain_contract_review_only','production':False,'archiveCommit':v.ARCHIVE_COMMIT,
             'physicalRows':len(physical),'logicalReportFilerTransactionKeys':len(ids),'repeatedLogicalKeys':len(repeats),
             'additionalSourceRows':sum(ids[k]-1 for k in repeats),'sourceMemberInventory':counts,
             'repeatSourceCombinations':[{'period':period,'members':list(members),'groups':n} for (period,members),n in sorted(source_combinations.items())],
             'repeatGroupsWithCoreFieldDifferences':core_conflicts,'repeatChangedFieldGroups':dict(sorted(differences.items())),
             'repeatInvariantFieldGroups':dict(sorted(shared.items())),'repeatNonblankFieldGroups':dict(sorted(nonblank.items())),
             'groupGrainProjectionSha256':v.projection(all_receipts),
             'physicalKeyContract':['archiveSnapshot','sourceMember','csvRecordEndingLine'],
             'logicalLinkContract':['jurisdiction','kind','reportId','filerId','transactionId'],
             'admissionRule':'all raw physical rows retained; logical links only; no sums or deduplication',
             'privateSeatJoin':'held','independentLoanProjection':'held'}
    a.output.parent.mkdir(parents=True,exist_ok=True)
    a.output.write_text(json.dumps(summary,indent=2)+'\n')
    # Logs are aggregate-only, no names, addresses, IDs or raw financial data.
    print(json.dumps({k:x for k,x in summary.items() if k not in ('sourceMemberInventory','repeatInvariantFieldGroups','repeatNonblankFieldGroups')}))
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    for flag in ('archive','prior','output'):ap.add_argument('--'+flag,type=pathlib.Path,required=True)
    try:main(ap.parse_args())
    except Exception:raise SystemExit('Source grain reconciliation failed a source or schema gate; no raw values emitted.')
