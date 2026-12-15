#!/usr/bin/env python3
"""Reverify the corrected independent loan reference and optional private join.
Public CI consumes hashes and aggregate counts only; private mode is local only.
"""
import argparse,collections,importlib.util,json,os,pathlib,re,tempfile
spec=importlib.util.spec_from_file_location('archive',pathlib.Path(__file__).with_name('verify-texas-tec-archive.py'))
v=importlib.util.module_from_spec(spec);spec.loader.exec_module(v)
RECEIPT=pathlib.Path('research/texas-tec-private-join-aggregate-receipt-20261215.json')
D='direct_candidate_or_officeholder';A='associated_specific_purpose_committee_separate'
LOAN=('Loan','2025-2026')
def derive(finance,identity,receipt):
    fb=finance.read_bytes();ib=identity.read_bytes()
    assert v.sha(fb)==v.FINANCE_LEDGER_SHA==receipt['financeLedgerSha256']
    assert v.sha(ib)==v.IDENTITY_LEDGER_SHA==receipt['identityLedgerSha256']
    f,i=json.loads(fb),json.loads(ib)
    assert f['materializedFrom']['identityLedgerSha256']==v.IDENTITY_LEDGER_SHA
    seats={row['seatKey']:row for row in i['seats']}
    assert len(seats)==len(i['seats'])==len(f['seats'])==181
    assert set(seats)=={f'us-tx:90r:{ch}:{d}' for ch,n in [('house',150),('senate',31)] for d in range(1,n+1)}
    assert len({x['permanentLrlId'] for x in seats.values()})==181
    reports=f['reportsById'];assert len(reports)==5401
    accounts={};bindings={};reports_seen=set();rels=collections.Counter();filers=collections.defaultdict(set)
    def numeric(value):
        s=str(value).strip();assert s.isdecimal();return s
    def fid(value):return numeric(value).zfill(8)
    for row in f['seats']:
        seat=row['seatKey'];original=seats[seat]
        assert all(row[k]==original[k] for k in ('seatKey','name','fullName','permanentLrlId','party','chamber','district','rosterStatus','selectionEvidence','lrlIdentitySource'))
        direct={fid(x['filerId']) for x in row['directFilers']};assert direct and len(direct)==len(row['directFilers'])
        for account in direct:
            assert account not in accounts;accounts[account]=(seat,D);filers[D].add(account)
        work=[(report,D,direct) for report in row['directReportIds']]
        for x in row['associatedSpecificPurposeCommittees']:
            account=fid(x['spacFilerIdent'])
            assert account not in accounts and fid(x['candidateFilerIdent']) in direct
            accounts[account]=(seat,A);filers[A].add(account)
            work.extend((report,A,{account}) for report in x['reportIds'])
        for rid,rel,allowed in work:
            rid=numeric(rid);r=reports[rid];account=fid(r['filerId'])
            assert rid not in reports_seen and rid==numeric(r['reportId']) and account in allowed and accounts[account]==(seat,rel)
            reports_seen.add(rid);bindings[rid,account]=(seat,rel);rels[rel]+=1
    assert reports_seen==set(reports) and len(bindings)==5401 and rels=={D:5137,A:264}
    assert len(filers[D])==182 and len(filers[A])==14 and len(accounts)==196 and not filers[D]&filers[A]
    expected=collections.defaultdict(collections.Counter);seat_expected=collections.defaultdict(collections.Counter)
    for rid,r in reports.items():
        account=fid(r['filerId']);seat,rel=bindings[rid,account];local=collections.Counter()
        for name,n in r['detailFileRefs'].items():
            m=re.fullmatch(r'Texas TEC (Contribution|Expenditure|Loan) Records (2019-2024|2025-2026)\.jsonl\.gz',name);assert m and isinstance(n,int) and n>0
            kind,period=m.groups();expected[kind,period][rid,account]=n;seat_expected[kind,period][rid,account,seat,rel]=n;local[kind.lower()]+=n
        assert local==r['transactionCounts']
    assert sum(sum(x.values()) for x in expected.values())==850968 and sum(bool(r['detailFileRefs']) for r in reports.values())==5169
    for k in v.DETAIL:
        assert v.projection([list(key)+[n] for key,n in expected[k].items()])==v.DETAIL[k][4]
        assert v.projection([list(key)+[n] for key,n in seat_expected[k].items()])==v.SEAT_PROJECTIONS[k]
    return bindings
def main(args):
    receipt=json.loads(RECEIPT.read_text())
    assert receipt['identityLedgerSha256']==v.IDENTITY_LEDGER_SHA and receipt['financeLedgerSha256']==v.FINANCE_LEDGER_SHA
    assert receipt['privateSeatProjectionsVerified']==receipt['reportFilerProjectionsVerified']==6 and receipt['transactionRows']==850968
    assert receipt['reportIndex']==5401 and receipt['reportsWithDetails']==5169 and receipt['reportsWithoutDetails']==232
    old=v.DETAIL[LOAN]
    assert old[-1]==receipt['priorMalformedLoanProjectionSha256'] and len(old[-1])==60
    corrected=receipt['correctedLoanProjectionSha256']
    assert re.fullmatch(r'[0-9a-f]{64}',corrected)
    v.DETAIL[LOAN]=(*old[:-1],corrected)
    supplied=(args.finance,args.identity)
    assert not any(supplied) or all(supplied)
    assert args.bindings is None or all(supplied)
    bindings=None
    if all(supplied):
        assert not os.environ.get('GITHUB_ACTIONS'),'Private ledgers prohibited in Actions'
        bindings=derive(*supplied,receipt)
        if args.bindings is not None:
            assert v.load_private_bindings(args.bindings,args.finance,args.identity)==bindings
    with tempfile.TemporaryDirectory() as tmp:
        readback=pathlib.Path(tmp)/'original-verifier.json'
        v.main(args.archive,readback,bindings)
        data=json.loads(readback.read_text())
    assert len(data['details'])==6 and all(x['independentProjectionStatus']=='independent_projection_verified' for x in data['details'])
    assert sum(x['rows'] for x in data['details'])==850968 and data['reportsWithTransactions']==5169 and data['filersWithTransactions']==187
    if bindings is not None:assert all(x['seatProjectionSha256']==v.SEAT_PROJECTIONS[x['type'].capitalize(),x['period']] for x in data['details'])
    data.update(status='corrected_report_projection_verified',reportProjectionStatus='all_six_independent_projections_verified',
                seatProjectionStatus='all_six_private_projections_replayed' if bindings is not None else 'private_local_verification_receipt_recorded_not_replayed_in_ci',
                privateLocalReceiptSha256=v.sha(RECEIPT.read_bytes()),production=False,amendmentChainExceptions=90)
    args.output.parent.mkdir(parents=True,exist_ok=True)
    args.output.write_text(json.dumps(data,indent=2)+'\n')
    print(json.dumps({'status':data['status'],'allSixReportProjections':True,'privateLocalReceiptRecorded':True,'privateJoinReplayedInThisRun':bindings is not None,'transactionRows':850968,'reportsInPrivateIndex':5401,'reportsWithDetails':5169,'amendmentChainExceptions':90,'production':False}))
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    for flag in ('archive','output'):ap.add_argument('--'+flag,type=pathlib.Path,required=True)
    for flag in ('finance','identity','bindings'):ap.add_argument('--'+flag,type=pathlib.Path)
    try:main(ap.parse_args())
    except Exception:raise SystemExit('Corrected projection verification failed a scope, source or private binding gate; no private row values emitted.')
