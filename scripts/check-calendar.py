import datetime as dt, requests, re, time, hashlib, json, subprocess, base64, gzip
from bs4 import BeautifulSoup
from urllib.parse import urljoin, urlparse, unquote
from concurrent.futures import ThreadPoolExecutor
from threading import Lock
import collections
headers={'User-Agent':'VotePredict/2.0 (+https://github.com/killjoy00/votepredict) public legislative records'}
public={'www.leg.mn.gov','www.leg.state.mn.us','www.senate.mn','assets.senate.mn','senate.mn','www.mnsenate.gov','assets.mnsenate.gov','mnsenate.gov','mn.gov'}
seen=collections.Counter()
lock=Lock()
last=0
def get(u,debug=False):
    global last
    try:
        for _ in range(4):
            p=urlparse(u)
            if p.scheme!='https' or p.hostname not in public or p.username or p.port:
                if debug:print('blocked-origin',p.hostname)
                return
            with lock:
                time.sleep(max(0,last+.23-time.monotonic()))
                last=time.monotonic()
            r=requests.get(u,headers=headers,allow_redirects=False,timeout=15)
            if debug:print('response',p.hostname,p.path,r.status_code,len(r.content))
            if not r.is_redirect:break
            u=urljoin(u,r.headers['Location'])
        seen[r.status_code]+=1
        if r.status_code==200 and 150<len(r.content)<30_000_000:
            return dict(url=u,sha=hashlib.sha256(r.content).hexdigest(),at=dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds')),r.content
    except requests.RequestException as e:
        seen[type(e).__name__]+=1
        if debug:print('request-error',p.hostname,type(e).__name__)
def page(u,debug=False):
    result=get(u,debug)
    if not result:return
    meta,b=result
    if b.startswith(b'%PDF'):return
    soup=BeautifulSoup(b.decode('utf8','replace'),'html.parser')
    links=[(urljoin(meta['url'],a['href']),' '.join(a.get_text(' ').split())) for a in soup.select('a[href]')]
    if debug and 'fnsearch' in u:print('LBO',str(soup.title).strip().replace('\n',' '),[a.get('action') for a in soup.select('form')],[a.get('name') for a in soup.select('input,select')][:22])
    docs=[(url,label) for url,label in links if re.match(r'^https://(?:assets\.|www\.)?(?:senate\.mn|mnsenate\.gov)/committees/202[135]-202[246]/',url)]
    if debug:
        print('page',str(soup.title)[:90],len(links),len(docs),[urlparse(url).path[:100] for url,label in links if '.pdf' in url.lower()][:3])
    matches=[(url,label) for url,label in docs if re.search(r'Fiscal[ _-]*(?:Note|Impact)|(?:^|[\W_\d])FN(?:$|[\W_\d])|completed[ _-]*fn',unquote(url)+' '+label,re.I)]
    if matches:out[u]=dict(**meta,links=matches)
    return len(docs)
out={}
legal=lambda d:'https://www.leg.mn.gov/cal?d1='+d.strftime('%m%%2F%d%%2F%Y')
senate=lambda d:'https://www.mnsenate.gov/schedule/senate/'+d.strftime('%Y%m%d')
date=dt.date(2025,4,2)
page('https://mn.gov/mmbapps/fnsearchlbo/?number=HF4&year=2025',True)
page('https://www.senate.mn/committees/committee_bio.html?cmte_id=1007&ls=94',True)
for path in ['www.senate.mn','assets.senate.mn']:
    get('https://'+path+'/committees/2025-2026/1007_Committee_on_Finance/Fin_20250402_SF447-FN.pdf',True)
for calendar in [senate,legal]:
    if page(calendar(date),True):
        dates=[dt.date(2021,1,1)+dt.timedelta(days=i) for i in range((dt.date(2027,1,1)-dt.date(2021,1,1)).days)]
        with ThreadPoolExecutor(4) as pool:
            list(pool.map(page,[calendar(d) for d in dates if d.weekday()<5 and d.month<=5 and d!=date]))
        break
urls={url for doc in out.values() for url,label in doc['links']}
print('pdfs',len(urls))
def note(u):
    res=get(u)
    if not res:return
    meta,b=res
    if not b.startswith(b'%PDF'):return
    p=subprocess.run(['pdftotext','-f','1','-l','1','-','-'],input=b,capture_output=True,timeout=10)
    out[u]=dict(**meta,header=' '.join(p.stdout.decode('utf8','replace').split())[:550])
with ThreadPoolExecutor(4) as pool:list(pool.map(note,sorted(urls)))
print('totals',seen)
raw=json.dumps(dict(data=out),ensure_ascii=False,separators=(',',':'),sort_keys=True).encode()
print('review senate',len(raw),hashlib.sha256(raw).hexdigest())
encoded=base64.b64encode(gzip.compress(raw,mtime=0)).decode()
for i in range(0,len(encoded),6000): print('PUBLIC senate',i,encoded[i:i+6000])
