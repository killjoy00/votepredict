#!/usr/bin/env python3
"""Synthetic-only regression for account inventory vs indexed report grain."""
import copy, importlib.util, pathlib, unittest
spec=importlib.util.spec_from_file_location('archive',pathlib.Path(__file__).with_name('verify-texas-tec-archive.py'))
v=importlib.util.module_from_spec(spec);spec.loader.exec_module(v)
D='direct_candidate_or_officeholder';A='associated_specific_purpose_committee_separate'
def fixture():
    seats=[];finance=[];reports={};bindings=[]
    def add(row,fid,rel,n):
        rids=[]
        for _ in range(n):
            rid=str(100000000+len(reports))
            reports[rid]={'reportId':rid,'filerId':fid}
            bindings.append({'reportId':rid,'filerId':fid,'seatKey':row['seatKey'],'relationship':rel})
            rids.append(rid)
        return rids
    for index,(ch,d) in enumerate([(ch,d) for ch,n in [('house',150),('senate',31)] for d in range(1,n+1)]):
        row={'seatKey':f'us-tx:90r:{ch}:{d}','permanentLrlId':index+1,'party':'R','chamber':ch,'district':d,'rosterStatus':'provisional'}
        seats.append(dict(row));fid=str(index+1).zfill(8)
        fs={**row,'directFilers':[{'filerId':fid}],'associatedSpecificPurposeCommittees':[]}
        fs['directReportIds']=add(row,fid,D,4956 if index==0 else 1)
        if index==0:
            extra='00000182';fs['directFilers'].append({'filerId':extra});fs['directReportIds']+=add(row,extra,D,1)
        if index<14:
            aid=str(1000+index).zfill(8)
            n=256 if index==0 else (1 if index<9 else 0)
            fs['associatedSpecificPurposeCommittees'].append({'spacFilerIdent':aid,'candidateFilerIdent':fid,'reportIds':add(row,aid,A,n)})
        finance.append(fs)
    return {'privateResearchOnly':True,'financeLedgerSha256':v.FINANCE_LEDGER_SHA,'identityLedgerSha256':v.IDENTITY_LEDGER_SHA,'bindings':bindings},{'materializedFrom':{'identityLedgerSha256':v.IDENTITY_LEDGER_SHA},'seats':finance,'reportsById':reports},{'seats':seats}
class TestBindings(unittest.TestCase):
    def test_full_inventory_with_five_no_report_accounts(self):
        b,f,i=fixture()
        self.assertEqual(len(v.validate_private_bindings(b,f,i)),5401)
    def test_missing_inventory_account(self):
        b,f,i=fixture()
        f['seats'][13]['associatedSpecificPurposeCommittees']=[]
        with self.assertRaises(ValueError):v.validate_private_bindings(b,f,i)
    def test_swapped_seat(self):
        b,f,i=fixture()
        b['bindings'][0]['seatKey']=i['seats'][1]['seatKey']
        with self.assertRaises(ValueError):v.validate_private_bindings(b,f,i)
    def test_duplicate_report(self):
        b,f,i=fixture()
        b['bindings'][1]=copy.deepcopy(b['bindings'][0])
        with self.assertRaises(ValueError):v.validate_private_bindings(b,f,i)
if __name__=='__main__':unittest.main()
