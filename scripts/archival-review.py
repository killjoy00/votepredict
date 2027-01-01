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
def texas():
    import importlib
    t=importlib.import_module('collect-texas-stage1-historical-bill-texts')
    for session in ['90R','89R']:
        try:
            files=t.list_ftp_session(session)
            print('TLO',session,len(files),files[:1])
            export('tlo'+session,files)
        except Exception as e:print('TLO error',session,type(e).__name__,str(e)[:100])
def fiscal():
    for year,bill in [(2023,'SF73'),(2025,'SF3'),(2021,'HF1')]:
        try:
            u=f'https://mn.gov/mmbapps/fnsearchlbo/?number={bill}&year={year}'
            r=requests.get(u,timeout=15)
            s=BeautifulSoup(r.content,'html.parser')
            print('LBO',r.status_code,urlparse(r.url).hostname,len(r.content),[(i.get('id'),i.get('value')) for i in s.select('input[type=text]')],len(s.select('tr')),clean(s.get_text(' '))[-630:])
            print('LBO links',[(a.get('href','')[:110],clean(a.get_text(' '))[:50]) for a in s.select('a[href]') if re.search(r'pdf|SF73|HF1|SF3|report',a.get('href')+' '+a.get_text(),re.I)][-9:])
            time.sleep(1)
        except Exception as e:print('LBO error',type(e).__name__)
def view():
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path=shutil.which('google-chrome'),headless=True)
        page=b.new_page()
        def response(r):
            if r.request.resource_type in ('xhr','fetch') and 'mnsenate.gov' in urlparse(r.url).hostname:
                print('Public data',r.status,r.url.split('?')[0][:145])
        page.on('response',response)
        for link in ['https://www.mnsenate.gov/summary/bill/2023/regular/SF/73/93','https://www.mnsenate.gov/summary/bill/2025/regular/SF/3/94','https://www.mnsenate.gov/schedule/senate/20250402','https://mn.gov/mmbapps/fnsearchlbo/?number=SF73&year=2023']:
            try:
                page.goto(link,wait_until='domcontentloaded',timeout=30000)
                page.wait_for_timeout(2700)
                data=clean(page.locator('body').inner_text())
                print('Page',link,len(data),data[:260],data[-510:])
                print('Links',page.locator('a[href]').evaluate_all('as => as.map(a=>a.href).filter(l=>/pdf|SF73|bill.*summ/i.test(l)).slice(-6)'))
            except Exception as e:print('web error',type(e).__name__)
        b.close()
with ThreadPoolExecutor(3) as pool:list(pool.map(lambda f:f(),[fiscal,texas,view]))
