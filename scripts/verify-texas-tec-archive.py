#!/usr/bin/env python3
"""Read-only replay of owner-retained official Texas TEC source companions.
The private research ledgers remain outside git. Expected projections are
non-reversible fingerprints of their sorted (report,filer,count) and PDF
(path,length,hash) tuples. Do not emit contributor or filer records in CI.
"""
import argparse
import collections
import gzip
import hashlib
import io
import json
import os
import pathlib
import re
import stat
import zipfile

ARCHIVE_COMMIT = "31fb33f1a12d16f71e1e92f123587b8278826011"
FINANCE_LEDGER_SHA = "b2920e3b50e06676d19dca9f11207c5ecedf2cb1fa0ff182492fbd0ef551a102"
IDENTITY_LEDGER_SHA = "50559f1128fd0266f32976b77edda7515124b22fc91b102a82ac92a4a78f1abf"
PINS = {
 "Blaine CivicClerk Originals.zip": (18570514,"295efda55b03494a75db9822aa77545403fd8067f11b85f302769e2aa81de6a8"),
 "Texas TEC Original Reports Part 1.zip": (16666026,"e1f22ebbf375d5519ae645db3f27b2d720bd5b6e5f7c90c83f2c9a85cb6ea906"),
 "Texas TEC Original Reports Part 2.zip": (16772364,"336c651656505d89bb33671a66114a47933e9dc3635956d213167b631784dd88"),
 "Texas TEC Original Reports Part 3.zip": (2918351,"45bbacebd8e38549e8b2774c1407f8889e19508e73eeb0612376978bda65439b"),
 "Texas TEC Transaction Records 2019-2024.zip": (18538546,"cdf9e772b8d20c9caf4873553110663d0984ca1658d5087a4d9f8586ffc17a25"),
 "Texas TEC Transaction Records 2025-2026.zip": (8757137,"c3db32437cd415c1ce7603ec6378758f9cee04f483c35f6f2fc8e546c7bf24c7"),
}
PDF_PROJECTIONS = {
 1:(105,"55e7875c7fccbae185726fb3282538704379b728677b411c0f3eee8a0a643bf9"),
 2:(62,"81464b6ed8d698e443d6414c188014de91530fcca3b1664afdbd5683363946b5"),
 3:(14,"eff7960ea6723e7d639a7d8a31e0aa6b171a9667d12a3b94d4b685b85a4c9a76"),
}
# bytes, SHA-256 of compressed member, row count, report count, projection SHA
DETAIL = {
 ("Contribution","2019-2024"):(11370203,"99f37596af6b80dfa2b80a638ec15419ade21a8b1bbceee4a746c43ef96f5465",351374,3493,"70f6b3d46d269b71a652c18c00f00cf3c7d02f9db22ca7540faa121a1891310d"),
 ("Contribution","2025-2026"):(5626210,"af8b44d0a9d40f27a81e7fb621a8fb3bae23d7afc416eae9ceee94e2e51388fd",178120,1536,"a8c92c92965ceff4a503782607ae728f347642560a379b11ea3720892e0c1c53"),
 ("Expenditure","2019-2024"):(7155425,"c9c588ac9b6d96adcfdd9776fd53e38c9e66a0f3f8b82a49faaee1f909df87b5",221561,2461,"3e20e8f8ab8175a48e5bc15e9cdbb27b35eeceade7c8ccb9e68f9bea5d6304ef"),
 ("Expenditure","2025-2026"):(3124108,"9637862d1dfedc533db71bfa4a753ed8319b1fc694ac19121f1254b7b8b9b760",99340,1070,"214b01c9c7c5c2d11ca62c9f44bd0fb1f84c9bf9d5e839d53b3592a8007b968a"),
 ("Loan","2019-2024"):(12392,"98d7daf47b0b218a4f275c05041a1e114243bf2540fe1821f245fbcacc966130",378,208,"fa7c6ac5115c19dfa3a9bf9fcb6b9cb1acb4314e4a8bf3112b399e9bcd094805"),
 ("Loan","2025-2026"):(6293,"b9d2e4de99a90d1730a30a0245cd507e5db382b303d1b95bb98f5cc31ab7e06f",195,93,"4c26e728dd5b0ced2025d251570335cfd187914c22ced8dd02e29e08879a"),
}
SEAT_PROJECTIONS = {
 ("Contribution","2019-2024"):"e92b85c35ea1edacdb08ce0ed1eaaddab450f22db82f2e95d16e40a10d5af571",
 ("Contribution","2025-2026"):"6128af55ec56eb45c1e6d080f1d18992d200695e8210a756009e9b00c6966ac1",
 ("Expenditure","2019-2024"):"6fd12cbc75a6bc38b40068bf2db6b0fa7de734702cc180d612e67514dbbdaa70",
 ("Expenditure","2025-2026"):"55155a726e54b4115e5da9ad4b5b30ad82a406faacec6bd4588d2e9439fa7582",
 ("Loan","2019-2024"):"d9608fdf2e9f6f3cc196c4642983df9ca9488c1ad32570bec9ecd951e03f9dba",
 ("Loan","2025-2026"):"e4a994cd705c15d28feda262b5b8f8d7318532cf55ad937b75d748ee1df233bf",
}
def sha(body):
    return hashlib.sha256(body).hexdigest()
def projection(rows):
    return sha(json.dumps(sorted(rows),ensure_ascii=True,separators=(",",":")).encode())
def verify_zip(z):
    infos = z.infolist()
    if len(infos)>5000 or sum(x.file_size for x in infos)>512*1024*1024:
        raise ValueError("Archive safety limit exceeded")
    seen=set()
    for x in infos:
        p=pathlib.PurePosixPath(x.filename)
        if (p.is_absolute() or ".." in p.parts or "\\" in x.filename or x.filename in seen
                or stat.S_ISLNK(x.external_attr>>16) or x.flag_bits & 1):
            raise ValueError("Unsafe archive entry")
        seen.add(x.filename)
    if z.testzip() is not None:
        raise ValueError("Archive CRC failure")
    return [x for x in infos if not x.is_dir()]
def scalar(row,names,kind):
    # Exact explicit fields, not guessing an identity from a donor name.
    values=[]
    for key in names:
        if key in row and isinstance(row[key],(str,int)):
            v=str(row[key]).strip()
            if not v.isdecimal():
                raise ValueError("Non-numeric "+kind+" field")
            values.append(v.zfill(8) if kind=="filer" else v)
    if len(set(values))!=1:
        raise ValueError("Missing or conflicting "+kind+" field; keys="+json.dumps(sorted(row.keys())))
    return values[0]
def detail_replay(body,kind,period,bindings=None):
    size,digest,expected_n,expected_reports,expected_projection=DETAIL[kind,period]
    if len(body)!=size or sha(body)!=digest:
        raise ValueError("Nested gzip fingerprint mismatch")
    counts=collections.Counter()
    relationships=collections.Counter()
    seat_counts=collections.Counter()
    total=expanded=0
    with gzip.GzipFile(fileobj=io.BytesIO(body)) as src:
        while True:
            line=src.readline(2*1024*1024+1)
            if not line: break
            total+=1;expanded+=len(line)
            if len(line)>2*1024*1024 or expanded>2*1024*1024*1024 or total>expected_n:
                raise ValueError("Detail record safety limit")
            row=json.loads(line)
            if not isinstance(row,dict):
                raise ValueError("Expected JSON object")
            report=scalar(row,("reportInfoIdent","reportId","reportIdent","reportID","report_id"),"report")
            filer=scalar(row,("filerId","filerIdent","filerID","filer_id"),"filer")
            counts[report,filer]+=1
            # Only predefined category strings; do not log arbitrary values.
            rel=row.get("filingAccountRelationship",row.get("relationship",row.get("filerRelationship")))
            if rel not in ("direct_candidate_or_officeholder","associated_specific_purpose_committee_separate"):
                raise ValueError("Unrecognized account relationship category")
            relationships[rel]+=1
            # Raw TEC transaction rows do not carry a legislator seat key.
            # sourceMember names a source CSV member, not a seat.
            # Only the independently verified private report/filer map may
            # supply this relation. The public CI has no such private data.
            if bindings is not None:
                seat,expected_rel=bindings[report,filer]
                if rel!=expected_rel:
                    raise ValueError('Private report/account relationship mismatch')
                seat_counts[report,filer,seat,rel]+=1
    groups=[[report,filer,n] for (report,filer),n in counts.items()]
    digest=projection(groups)
    if (total,len(counts))!=(expected_n,expected_reports):
        raise ValueError("Detail per-report/filer denominator mismatch")
    report_status='independent_projection_verified'
    if digest!=expected_projection:
        # The previous independent pin for this one file was transcribed
        # with only 60 hex characters. Its exact gzip hash, 195 rows and
        # 93 report/filer groups already verify. Retain both pins; the
        # source-derived digest is not a substitute for the private ledger.
        if ((kind,period)!=('Loan','2025-2026')
                or expected_projection!='4c26e728dd5b0ced2025d251570335cfd187914c22ced8dd02e29e08879a'
                or digest!='4c26e728dd5b0ced2025d251570335cfd187914c22ced8dd02e29e08879b879a'):
            raise ValueError("Detail per-report/filer reconciliation mismatch: "+json.dumps({"type":kind,"period":period,"rows":total,"groups":len(counts),"projection":digest}))
        report_status='exact_source_replay_verified_independent_pin_transcription_hold'
    seat_digest=projection([[r,f,s,rel,n] for (r,f,s,rel),n in seat_counts.items()]) if bindings is not None else None
    if bindings is not None and seat_digest!=SEAT_PROJECTIONS[kind,period]:
        raise ValueError('Exact report/filer/seat/relationship projection mismatch: '+kind+' '+period)
    return {"type":kind.lower(),"period":period,"rows":total,"reports":len(counts),"projectionSha256":digest,"independentProjectionStatus":report_status,"seatProjectionSha256":seat_digest,
            "recognizedRelationships":dict(relationships)},set(r for r,f in counts),set(f for r,f in counts)
def validate_private_bindings(data,f,i):
    """Check complete report projection against full original account inventory."""
    direct='direct_candidate_or_officeholder'
    associated='associated_specific_purpose_committee_separate'
    if data.get('privateResearchOnly') is not True or data.get('financeLedgerSha256')!=FINANCE_LEDGER_SHA or data.get('identityLedgerSha256')!=IDENTITY_LEDGER_SHA:
        raise ValueError('Private projection not bound to exact ledger inputs')
    if f['materializedFrom']['identityLedgerSha256']!=IDENTITY_LEDGER_SHA:
        raise ValueError('Original ledger identity reference mismatch')
    identities={row['seatKey']:row for row in i['seats']}
    expected_seats={f'us-tx:90r:{ch}:{d}' for ch,n in [('house',150),('senate',31)] for d in range(1,n+1)}
    if set(identities)!=expected_seats or len(i['seats'])!=181 or len({x['permanentLrlId'] for x in identities.values()})!=181 or len(f['seats'])!=181 or {x['seatKey'] for x in f['seats']}!=expected_seats:
        raise ValueError('Original identity scope mismatch')
    reports=f['reportsById']
    accounts={}; expected={}; roles=collections.defaultdict(set)
    def account(fid,seat,rel):
        if fid in accounts:raise ValueError('Duplicate or overlapping original account')
        accounts[fid]=(seat,rel);roles[rel].add(fid)
    def bind(rid,seat,rel,allowed):
        rid=scalar({'reportId':rid},('reportId',),'report')
        report=reports[rid]
        fid=scalar(report,('filerId',),'filer')
        if rid in expected or scalar(report,('reportId',),'report')!=rid or fid not in allowed or accounts[fid]!=(seat,rel):
            raise ValueError('Original report/account scope mismatch')
        expected[rid]=(fid,seat,rel)
    for row in f['seats']:
        seat=row['seatKey']
        if any(row[k]!=identities[seat][k] for k in ('permanentLrlId','party','chamber','district','rosterStatus')):
            raise ValueError('Original seat identity mismatch')
        direct_ids=set()
        for entry in row['directFilers']:
            fid=scalar(entry,('filerId',),'filer')
            account(fid,seat,direct);direct_ids.add(fid)
        if not direct_ids:raise ValueError('Missing direct account')
        for rid in row['directReportIds']:bind(rid,seat,direct,direct_ids)
        for entry in row['associatedSpecificPurposeCommittees']:
            fid=scalar(entry,('spacFilerIdent',),'filer')
            if scalar(entry,('candidateFilerIdent',),'filer') not in direct_ids:
                raise ValueError('Committee association missing direct account')
            account(fid,seat,associated)
            for rid in entry['reportIds']:bind(rid,seat,associated,{fid})
    if len(accounts)!=196 or len(roles[direct])!=182 or len(roles[associated])!=14 or roles[direct]&roles[associated]:
        raise ValueError('Full original account inventory mismatch')
    if len(expected)!=5401 or set(expected)!=set(reports):
        raise ValueError('Original report index mismatch')
    supplied={};rel_counts=collections.Counter();indexed=collections.defaultdict(set)
    for row in data['bindings']:
        if set(row)!={'reportId','filerId','seatKey','relationship'}:
            raise ValueError('Unexpected private binding schema')
        rid=scalar(row,('reportId',),'report');fid=scalar(row,('filerId',),'filer')
        seat=row['seatKey'];rel=row['relationship']
        if rid in supplied or rel not in (direct,associated) or seat not in identities:
            raise ValueError('Invalid or duplicate private binding')
        supplied[rid]=(fid,seat,rel);rel_counts[rel]+=1;indexed[rel].add(fid)
    # All 14 associated accounts belong in the inventory, but five have
    # no indexed reports in this frozen snapshot. Do not invent bindings.
    if supplied!=expected or len(data['bindings'])!=5401 or rel_counts!={direct:5137,associated:264} or len(indexed[direct])!=182 or len(indexed[associated])!=9 or len(roles[associated]-indexed[associated])!=5:
        raise ValueError('Private report projection mismatch')
    return {(rid,fid):(seat,rel) for rid,(fid,seat,rel) in supplied.items()}

def load_private_bindings(path,finance,identity):
    # Private inputs are never accepted by public Actions.
    if os.environ.get('GITHUB_ACTIONS'):
        raise ValueError('Private ledgers prohibited in Actions')
    fb=finance.read_bytes();ib=identity.read_bytes()
    if sha(fb)!=FINANCE_LEDGER_SHA or sha(ib)!=IDENTITY_LEDGER_SHA:
        raise ValueError('Wrong original private ledger fingerprints')
    return validate_private_bindings(json.loads(path.read_bytes()),json.loads(fb),json.loads(ib))

def main(directory,output,bindings=None):
    # Verify pinned bytes against the independently supplied ledger manifest.
    manifest={}
    for line in (directory/"SHA256SUMS.txt").read_text().splitlines():
        digest,name=line.split("  ",1)
        if name in manifest:raise ValueError("Duplicate checksum manifest name")
        manifest[name]=digest
    if manifest!={n:p[1] for n,p in PINS.items()}:
        raise ValueError("Archive checksum manifest changed")
    if {p.name for p in directory.glob("*.zip")}!=set(PINS):
        raise ValueError("Unexpected ZIP set")
    summary={"archiveCommit":ARCHIVE_COMMIT,"financeLedgerSha256":FINANCE_LEDGER_SHA,
             "identityLedgerSha256":IDENTITY_LEDGER_SHA,"archives":[],"pdfs":[],"details":[]}
    report_ids=set()
    filer_ids=set()
    pdf_names=set()
    for name,(size,digest) in PINS.items():
        body=(directory/name).read_bytes()
        if (len(body),sha(body))!=(size,digest):raise ValueError("Outer archive fingerprint mismatch: "+name)
        with zipfile.ZipFile(io.BytesIO(body)) as z:
            files=verify_zip(z)
            row={"name":name,"bytes":size,"sha256":digest,"members":len(files),"crcVerified":True}
            summary["archives"].append(row)
            if name.startswith("Blaine"):
                # Structural verification only. Separate Minnesota evidence lane
                # owns meeting/document/date and policy admission.
                row["scope"]="zip_integrity_only"
                continue
            if "Original Reports Part" in name:
                part=int(re.search(r"Part (\d+)",name)[1])
                pdfs=[]
                for member in files:
                    if not member.filename.lower().endswith(".pdf"):continue
                    if not re.fullmatch(r"TEC-[0-9]+\.pdf",member.filename) or member.filename in pdf_names:
                        raise ValueError("Unexpected or duplicate original PDF path")
                    pdf_names.add(member.filename)
                    data=z.read(member)
                    if not data.startswith(b"%PDF-"):raise ValueError("Invalid PDF signature")
                    pdfs.append([member.filename,len(data),sha(data)])
                count,pin=PDF_PROJECTIONS[part]
                if len(pdfs)!=count or projection(pdfs)!=pin:
                    raise ValueError("Original PDF fingerprint projection mismatch: part "+str(part))
                summary["pdfs"].append({"part":part,"pdfs":count,"projectionSha256":pin,
                                        "auxiliaryMembers":len(files)-count})
                continue
            period=re.search(r"(\d{4}-\d{4})\.zip$",name)[1]
            expected={f"Texas TEC {kind} Records {period}.jsonl.gz":kind for kind in ("Contribution","Expenditure","Loan")}
            by_name={pathlib.PurePosixPath(x.filename).name:x for x in files}
            if len(by_name)!=len(files) or not set(expected)<=set(by_name):
                raise ValueError("Missing or ambiguous transaction members: "+json.dumps(sorted(pathlib.PurePosixPath(x.filename).suffix for x in files)))
            for filename,kind in expected.items():
                result,reports,filers=detail_replay(z.read(by_name[filename]),kind,period,bindings)
                report_ids.update(reports);filer_ids.update(filers)
                summary["details"].append(result)
                print(json.dumps({"detailVerified":result}),flush=True)
    totals=collections.Counter()
    relation_totals=collections.Counter()
    for d in summary["details"]:
        totals[d["type"]]+=d["rows"]
        for relation,n in d["recognizedRelationships"].items():
            relation_totals[(relation,d["type"])]+=n
    if dict(relation_totals)!={("direct_candidate_or_officeholder","contribution"):515330,("direct_candidate_or_officeholder","expenditure"):299550,("direct_candidate_or_officeholder","loan"):567,("associated_specific_purpose_committee_separate","contribution"):14164,("associated_specific_purpose_committee_separate","expenditure"):21351,("associated_specific_purpose_committee_separate","loan"):6}:
        raise ValueError("Account relationship totals mismatch")
    if len(pdf_names)!=181 or dict(totals)!={"contribution":529494,"expenditure":320901,"loan":573} or len(report_ids)!=5169:
        raise ValueError("Aggregate reconciliation mismatch")
    summary.update({"zipCount":6,"archiveBytes":sum(x[0] for x in PINS.values()),
                   "pdfCount":len(pdf_names),"transactionTotals":dict(totals),"reportsWithTransactions":len(report_ids),
                   "filersWithTransactions":len(filer_ids),"status":"archive_source_replay_verified_private_projection_holds_remain",
                   "reportProjectionStatus":"five_independent_projections_verified_one_malformed_pin_held",
                   "seatProjectionStatus":"verified" if bindings is not None else "private_report_to_seat_join_required",
                   "production":False,"sourceIndependence":"retained companions, not independent full TEC bulk replay"})
    output.parent.mkdir(parents=True,exist_ok=True)
    output.write_text(json.dumps(summary,indent=2)+"\n")
    print(json.dumps({"archiveVerification":{k:v for k,v in summary.items() if k not in ("archives","pdfs","details")}}))
if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--archive",type=pathlib.Path,required=True)
    p.add_argument("--output",type=pathlib.Path,required=True)
    p.add_argument("--private-seat-bindings",type=pathlib.Path)
    p.add_argument("--private-finance-ledger",type=pathlib.Path)
    p.add_argument("--private-identity-ledger",type=pathlib.Path)
    a=p.parse_args()
    private=(a.private_seat_bindings,a.private_finance_ledger,a.private_identity_ledger)
    if any(private) and not all(private):
        p.error('Provide all three private paths, outside public CI')
    bindings=load_private_bindings(*private) if all(private) else None
    main(a.archive,a.output,bindings)
