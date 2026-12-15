#!/usr/bin/env python3
"""Bounded acquisition of official correction PDFs; no private join or inference."""
import argparse, importlib.util, json, pathlib, re, subprocess, urllib.error
spec=importlib.util.spec_from_file_location('public',pathlib.Path(__file__).with_name('verify-texas-final-public-sources.py'))
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
PLAN=pathlib.Path('research/texas-amendment-public-correction-targets.json')
def main(a):
    rows=json.loads(PLAN.read_text())['targets']
    assert len(rows)==len({x['reportId'] for x in rows})==97 and 0<=a.shard<5
    targets=rows[a.shard*20:(a.shard+1)*20];assert 1<=len(targets)<=20
    a.output.mkdir(parents=True,exist_ok=False);results=[];receipts=[];stopped=False;consecutive=0
    for x in targets:
        rid=x['reportId'];year=x['year'];assert re.fullmatch(r'\d{9}',rid) and 2019<=year<=2026
        url=p.TEC+str(year)+'/pdfs/ScrubbedReport_'+rid+'.PDF'
        row={'reportId':rid,'sourceUrl':url,'status':'unrequested_source_hold'}
        if stopped or consecutive>=3:results.append(row);continue
        try:
            rec,body=p.get(url,a.output,'pdf')
            receipts.append(rec);row['receipt']=rec
            path=a.output/rec['path']
            text=subprocess.run(['pdftotext','-f','1','-l','1','-layout',str(path),'-'],check=True,capture_output=True,timeout=30).stdout
            evidence=a.output/'first-page-evidence';evidence.mkdir(exist_ok=True)
            (evidence/(rid+'.txt')).write_bytes(text)
            subprocess.run(['pdftoppm','-f','1','-l','1','-r','120','-singlefile','-png',str(path),str(evidence/rid)],check=True,capture_output=True,timeout=30)
            row['firstPageTextSha256']=p.sha(text)
            row['status']='original_retained_first_page_review_required';consecutive=0
        except Exception as exc:
            row['status']='source_or_extraction_hold';row['reason']=type(exc).__name__+': '+str(exc)[:150]
            consecutive+=1
            if isinstance(exc,urllib.error.HTTPError) and exc.code in (401,403,429):stopped=True
        results.append(row)
    summary={'shard':a.shard,'targets':len(targets),'originalsRetained':len(receipts),'reviewableFirstPages':sum(x['status']=='original_retained_first_page_review_required' for x in results),'sourceRestriction':stopped,'newAmendmentLinksAdmitted':0}
    p.dump(a.output/'verification.json',{'summary':summary,'rows':results,'receipts':receipts})
    print(json.dumps(summary))
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('--shard',type=int,required=True);ap.add_argument('--output',type=pathlib.Path,required=True);main(ap.parse_args())
