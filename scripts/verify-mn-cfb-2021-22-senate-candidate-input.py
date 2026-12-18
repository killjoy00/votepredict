#!/usr/bin/env python3
"""Replay original 2021–22 CFB reports for candidates who later entered the Senate."""
import importlib.util
from datetime import datetime
from html import unescape
import json
from pathlib import Path
import re
import subprocess
import sys

spec=importlib.util.spec_from_file_location("summary_verifier",Path(__file__).with_name("verify-mn-cfb-2025-senate-report-input.py"))
v=importlib.util.module_from_spec(spec)
spec.loader.exec_module(v)
older_spec=importlib.util.spec_from_file_location('later_senate_principals',Path(__file__).with_name('verify-mn-cfb-2025-senate-dec17.py'))
later=importlib.util.module_from_spec(older_spec)
older_spec.loader.exec_module(later)
EXPECTED_COVER_BY_REG=v.PRINCIPALS|later.PRINCIPALS
# These exact CFB cover forms differ only by middle initial or the LRL's
# explicit given-name/nickname variant. The same exact CFB registration,
# older original receipt, and independent permanent LRL identity are required.
COVER_VARIANTS={
    '18724:22:pcc:YE:0:0': ('15473','Maye Quade, Erin K'),
    '18749:22:pcc:YE:0:0': ('15541','Rasmusson, Jordan C'),
    '18792:22:pcc:YE:0:0': ('15395','Green, Steve H'),
    '18864:22:pcc:YE:0:0': ('15455','Bahr, Cal'),
}
ROOT=v.ROOT
OUT=ROOT/'data/evidence/mn-cfb-report-input-senate-candidates-2021-22.json'
PROOFS=ROOT/'docs/evaluation/source-proof'
PREVIOUS=['originals-20261216','senate-batch-20261216','senate-dec17']
def load(name):
    rows={}
    for l in (PROOFS/name).read_text().splitlines():
        p=l.split('|')
        if p[0] in rows: raise ValueError('duplicate receipt '+p[0])
        rows[p[0]]=p
    return rows
def verify(directory):
    principals={}
    for f in PREVIOUS:
        for r in json.loads((ROOT/f'data/evidence/mn-cfb-report-input-{f}.json').read_text())['records']:
            k=r['filerRegistrationNumber']
            if k in principals: raise ValueError('duplicate verified principal '+k)
            principals[k]=r
    inventory=load('cfb-2021-25-95-senators-830-indexed-830-downloaded-v41.psv')
    summary=load('cfb-2021-25-388-report-level-summary-and-date-review-v42.psv')
    results=[]; holds=[]
    for k,r in sorted(summary.items()):
        if not re.fullmatch(r'\d+:2[12]:pcc:YE:0:0',k) or r[3] not in {'18706','18724','18730','18749','18766','18778','18792','18845','18864','18873'} or r[3] not in principals: continue
        principal=principals[r[3]]
        if r[1]!=principal['name'] or not re.fullmatch(r'-?\d+',r[22]): continue
        reg,year=r[3],r[2]
        row=inventory[k]
        person=principal['lrlId']
        if r[19]!='board_receipt_not_before_period_end' or r[21]!='receipt_cash_plus_inkind_equals_total_verified' or r[25]!='UNKNOWN':
            holds.append(dict(versionKey=k,reason='earlier summary clock or arithmetic did not reconcile'))
            continue
        try:
            pdf=directory/f'{reg}-{year}.pdf'
            source=v.original(pdf,row[9],[1,2])
            if source['sha256']!=r[8] or source['bytes']!=int(r[9]) or row[10:12]!=r[8:10]: raise ValueError('PDF byte proof differs')
            cover,report=subprocess.check_output(['pdftotext','-f','1','-l','2','-layout',str(pdf),'-'],text=True).split('\f')[:2]
            filed_district=int(v.expr(r'^ *(?:Office and District): +(?:Senator District |Senate District: )(\d+) *$',cover))
            received=datetime.strptime(v.expr(r'^\s*Received by the Board\s+([^\n]+)',cover),'%B %d, %Y').date().isoformat()
            if v.expr(r'^ *Registration [Nn]umber: +(\d+) *$',cover)!=reg or 'Principal Campaign Committee' not in cover or received!=r[17]:
                raise ValueError('candidate committee or Board receipt differs')
            if not re.fullmatch(rf'0?1/0?1/{year} through 12/31/{year}',v.expr(r'^\s*Period Covered:\s*([^\n]+)',cover)) or r[15:17]!=[year+'-01-01',year+'-12-31']:
                raise ValueError('period differs')
            label=v.expr(r'^ *Candidate [Nn]ame: +([^\n]+)',cover)
            # Only the exact official candidate spelling already verified for this committee.
            if EXPECTED_COVER_BY_REG.get(reg)!=(person,label) and COVER_VARIANTS.get(k)!=(person,label):
                raise ValueError('printed candidate label differs from the independently verified principal')
            identity_file=directory/f'lrl-{person}.html'
            identity=v.original(identity_file,f'https://www.lrl.mn.gov/legdb/fulldetail?ID={person}',[])
            identity_page=identity_file.read_text()
            def senate_district(session):
                term=identity_page.split(session,1)[1].split('Legislative Session',1)[0]
                if not re.search(r'Label_body">Senate<',term):
                    raise ValueError('not a Senate term in the official record')
                return int(v.expr(r'District:\s*</b>\s*<[^>]+>\s*([0-9]+)\s*<',term))
            if '92nd Legislative Session (2021-2022)' in identity_page:
                earlier=identity_page.split('92nd Legislative Session (2021-2022)',1)[1].split('Legislative Session',1)[0]
                if re.search(r'Label_body">Senate<',earlier):
                    raise ValueError('was already serving in Senate; use the historical office adapter')
            subsequent_district=senate_district('93rd Legislative Session (2023-2024)')
            name=re.sub(r'\s+"[^"]+"','',unescape(v.expr(r'Label_displayname">([^<]+)',identity_page)))
            if name!=r[1] or f'fulldetail?id={person}"' not in identity_page:
                raise ValueError('permanent LRL person did not match')
            if not 1<=filed_district<=67:
                raise ValueError('not an exact Senate campaign district')
            if year=='2022' and filed_district!=subsequent_district:
                raise ValueError('2022 campaign cover disagrees with first authenticated Senate district')
            def values(n,count):
                [line]=re.findall(r'^\s*'+n+r'\s+[^\n]+$',report,re.M)
                a=[v.cents(x) for x in re.findall(v.MONEY,line)]
                if len(a)!=count: raise ValueError('missing or unexpected amount columns for line '+n)
                return a
            receipts=values('10',3); spend=values('19',4)
            begin=v.cents(v.expr(r'Beginning cash balance[^\n]*?('+v.MONEY+r')\s*$',report))
            end=values('20',1)[0]
            if sum(receipts[:2])!=receipts[2] or sum(spend[:3])!=spend[3] or receipts[2]!=int(r[22]) or end!=begin+receipts[0]-spend[0]:
                raise ValueError('summary arithmetic or retained receipts differ')
            def nullable_printed_summary(key,blank):
                [line]=re.findall(r'^ *'+key+r' +([^\n]+)$',report,re.M)
                if ' '.join(line.split())==blank:
                    return None
                return values(key,1)[0]
            loans=nullable_printed_summary('21C','Total Outstanding balance of all loans Sum #21A + #21B')
            unpaid=nullable_printed_summary('22C','Total unpaid obligations Sum #22A + #22B')
            results.append(dict(lrlId=person,name=r[1],senateCampaignDistrict=filed_district,subsequentSenateDistrict=subsequent_district,filerRegistrationNumber=reg,
                versionKey=k,periodStart=r[15],periodEnd=r[16],receivedOn=received,source=source,identity=identity,
                totals=dict(receiptsCents=receipts[2],expendituresAndDisbursementsCents=spend[3],endingCashCents=end,
                    loansOutstandingCents=loans,unpaidObligationsCents=unpaid)))
        except (ValueError,IndexError,OSError,subprocess.CalledProcessError) as e:
            holds.append(dict(versionKey=k,reason=str(e) if not isinstance(e,OSError) else 'source body unavailable'))
    return results,holds
if __name__=='__main__':
    records,holds=verify(Path(sys.argv[1]))
    if OUT.exists():
        proof=json.loads(OUT.read_text())
        if records!=proof['records'] or holds!=proof['holds']:
            raise ValueError('Original replay differs from pinned input proof')
    print(json.dumps(dict(records=records,holds=holds),indent=2))
