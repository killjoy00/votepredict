import requests, re, json, os, shutil, time, hashlib, gzip, base64, datetime as dt
from urllib.parse import urlparse,urljoin
from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
def clean(s):
    return ' '.join(s.split())
def export(label,data):
    raw=json.dumps(data,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()
    print('review',label,len(raw),hashlib.sha256(raw).hexdigest())
    encoded=base64.b64encode(gzip.compress(raw,mtime=0)).decode()
    for i in range(0,len(encoded),6000):print('PUBLIC',label,i,encoded[i:i+6000])
from urllib.parse import parse_qs
def inspect():
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path=shutil.which('google-chrome'),headless=True)
        page=b.new_page()
        def response(r):
            if 'mnsenate.gov/api/' not in r.url:return
            if '/daily' in r.url or '/allDates' in r.url or 'billsummary' in r.url:
                print('data',r.request.method,r.url[:200],(r.request.post_data or '')[:105],r.status)
                try:
                    d=r.json()
                    print('sample',str(d)[:920])
                    if '/daily' in r.url:export('daily',d)
                except:pass
        page.on('response',response)
        for link in ['https://www.mnsenate.gov/schedule/senate/20250402','https://www.mnsenate.gov/summary/bill/2023/regular/SF/73/93','https://www.mnsenate.gov/summary/bill/2025/regular/SF/3/94','https://www.mnsenate.gov/summaries/bill/']:
            try:
                page.goto(link,wait_until='domcontentloaded',timeout=30000)
                page.wait_for_timeout(2350)
                data=clean(page.locator('body').inner_text())
                print('Page',link,len(data),data[375:810])
                print('Links',page.locator('a[href]').evaluate_all('as => as.map(a=>a.href).filter(l=>/committees.2025|SF73|summaries.202|Fiscal-Note/i.test(l)).slice(-5)'))
            except Exception as e:print('web error',type(e).__name__)
        b.close()
def tx():
    import importlib,subprocess
    t=importlib.import_module('collect-texas-stage1-historical-bill-texts')
    def public(u):
        r=requests.get(u,timeout=23,allow_redirects=False)
        if r.status_code!=200 or len(r.content)<250:return None
        return r
    files=json.load(gzip.open('data/texas/90r-bill-texts-20261225.json.gz'))['bills']
    old={d['url'].split('/')[-1] for d in files}
    new=sorted({f.split('/')[-1] for f in t.list_ftp_session('90R')}-old)
    assert len(new)<200
    docs={}
    for file in new:
        if not re.fullmatch('[HS][A-Z][0-9]+I.htm',file):continue
        u='https://capitol.texas.gov/tlodocs/90R/billtext/html/'+file
        r=public(u)
        if r:
            words=t.extract_clean_text(r.content)
            docs[file]=dict(sourceUrl=u,sourceSha256=hashlib.sha256(r.content).hexdigest(),sourceBytes=len(r.content),text=words,fetchedAtUtc=dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds'))
        time.sleep(.32)
    export('txnew',docs)
    for session,bill in [('873','SB56'),('873','SJR13'),('891','SB18')]:
        stem=re.sub('([SH][JC])R',r'\1',bill[:2])+re.search('[0-9]+',bill)[0].zfill(5)+'I'
        u='https://capitol.texas.gov/BillLookup/Text.aspx?LegSess='+session+'&Bill='+bill
        r=public(u)
        if r:
            soup=BeautifulSoup(r.content,'html.parser')
            print('source',session,bill,clean(soup.get_text(' '))[-380:],[a['href'] for a in soup.select('a[href]') if 'billtext' in a['href'].lower()][:8])
        for folder,suffix in [('html','.htm'),('pdf','.pdf')]:
            u='https://capitol.texas.gov/tlodocs/'+session+'/billtext/'+folder+'/'+stem+suffix
            r=public(u)
            print('direct',session,bill,suffix,len(r.content) if r else None,r.content[:18] if r else '')
with ThreadPoolExecutor(2) as pool:list(pool.map(lambda f:f(),[inspect,tx]))
