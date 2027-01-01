"""Keyless collection of public legislative records. All results require review before admission."""
import datetime as dt, gzip, hashlib, json, re, sys, time, threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urljoin, urlparse
from bs4 import BeautifulSoup
import requests

mode = sys.argv[1]
if mode not in {'summaries','detail','additional','minutes','remaining','tx','campaign','ligon','districts','fiscal','attachments','senate'}:
    raise SystemExit('Unknown source')
root = Path('collected')
root.mkdir(exist_ok=True)
out = {}
errors = {}
ua = {'User-Agent':'VotePredict/2.0 (+https://github.com/killjoy00/votepredict) public legislative records'}
house = 'https://www.house.mn.gov'
lbo = 'https://mn.gov/mmbapps/fnsearchlbo/'
public = {'journals.house.texas.gov','journals.senate.texas.gov','www.house.mn.gov','house.mn.gov','www.lrl.mn.gov','mn.gov','www.mn.gov'}
sites = ['https://cecilia4texas.com/','https://tombutler.org/','https://tombutler.org/meet-tom/',
         'https://mcgeefortx.com/','https://www.philking.com/issues/','https://www.ligonfortexas.com/',
         'https://senate.texas.gov/news.php?id=20250318a']
public.update(urlparse(u).hostname for u in sites)
public.update(h.removeprefix('www.') for h in list(public))
public.update('www.'+h for h in list(public) if not h.startswith('www.'))
lock = threading.Lock()
last = 0

def get(u, session=None, data=None):
    global last
    agent = session or requests.Session()
    for retry in range(3):
        try:
            url = u
            for _ in range(4):
                p = urlparse(url)
                if p.scheme != 'https' or p.hostname not in public or p.port or p.username:
                    raise ValueError('unapproved origin')
                with lock:
                    time.sleep(max(0,last+0.19-time.monotonic()))
                    last=time.monotonic()
                resp = agent.request('POST' if data is not None else 'GET',url,headers=ua if data is None else {**ua,'Origin':'https://mn.gov','Referer':u},timeout=38,
                                     allow_redirects=False,data=data)
                if not resp.is_redirect: break
                if data is not None: raise ValueError('POST redirect')
                url = urljoin(url,resp.headers['Location'])
            resp.raise_for_status()
            if resp.status_code!=200 or not 150<len(resp.content)<50_000_000:
                print('response',url,resp.status_code,len(resp.content),resp.headers.get('Content-Type'))
                raise ValueError('unexpected response')
            return dict(url=url,sha=hashlib.sha256(resp.content).hexdigest(),at=dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds')),resp.content
        except Exception as exc:
            if mode=='fiscal': print('lbo',u,type(exc).__name__)
            errors[u]=type(exc).__name__+str(getattr(getattr(exc,'response',None),'status_code',''))
            if '404' in errors[u] or '403' in errors[u]: break
            time.sleep(3*(retry+1))
    raise ValueError('source unavailable')

def clean(v):
    return ' '.join(v.split())

def html(b):
    return BeautifulSoup(b.decode('utf8','replace'),'html.parser')

def work(items,fn):
    def one(u):
        try:
            fn(u)
            errors.pop(u,None)
        except Exception as e:
            errors.setdefault(u,type(e).__name__)
    with ThreadPoolExecutor(5) as pool:
        for n,_ in enumerate(pool.map(one,sorted(set(items)))):
            if n%200==0:print('progress',n,len(out),len(errors))

def export(name,data):
    raw=json.dumps(data,ensure_ascii=False,separators=(',',':'),sort_keys=True).encode()
    (root/(name+'.json')).write_bytes(raw)
    print('review',name,len(raw),hashlib.sha256(raw).hexdigest())

bills=json.loads(Path('data/evidence/closeout/mn-voted-bills.json').read_text())
known=set()
for path in Path('data/evidence').glob('mn-house-committee-votes-*-20261230.json.gz'):
    payload=json.load(gzip.open(path))
    for key in ['verifiedRolls','htmlMinutesVerifiedRolls','pdfEngineRecoveredRolls']:
        for r in payload.get(key,[]):
            if key!='pdfEngineRecoveredRolls': known.add(r['sourceUrl'])
            for b in r.get('billIdentifiers',[]):
                if re.fullmatch('[HS]F[0-9]+',b): bills[str(r.get('lsYear',94))].append(b)
bills={k:set(v) for k,v in bills.items()}

posted={b for roll in json.loads(Path('data/evidence/mn-house-committee-rollcalls-2025-2026-20261225.json').read_text())['verifiedRolls'] for b in roll['billIdentifiers']} - bills['94']
bills['94'].update(posted)

if mode=='districts':
    public.update({'electionresultsfiles.sos.mn.gov','electionresults.sos.mn.gov'})
    def roster(u):
        meta,b=get(u)
        meta['lines']=[l[:220] for l in b.decode('latin1').splitlines() if re.search('dippel|rehrauer|tama theis',l,re.I)]
        out[u]=meta
        print('matched',len(meta['lines']))
    work(['https://electionresultsfiles.sos.mn.gov/20221108/cand.txt'],roster)
elif mode=='attachments':
    import subprocess
    dates=[dt.date(2021,1,1)+dt.timedelta(days=i) for i in range((dt.date(2027,1,1)-dt.date(2021,1,1)).days)]
    def calendar(u):
        meta,b=get(u)
        soup=html(b)
        links=[]
        for a in soup.select('a[href]'):
            label=clean(a.get_text(' '))
            href=urljoin(u,a['href'])
            if re.search(r'fiscal[\s_-]*note|fisc\.?\s*note|(?:\b|[0-9_])FN(?:\b|[0-9_])|testif(?:ier|y)|witness[ _-]*list',label,re.I):
                if '/comm/docs/' in href.lower() and urlparse(href).hostname in public:
                    links.append([href,label])
        if links:out[u]=dict(**meta,links=links)
    work([house+'/schedules/'+d.strftime('%m%d%Y') for d in dates if d.month<=5 or (d.month==6 and d.day<=15)],calendar)
    urls={url for doc in out.values() for url,label in doc.get('links',[])}
    print('pdfs',len(urls))
    def attachment(u):
        meta,b=get(u)
        if not b.startswith(b'%PDF'):raise ValueError('not PDF')
        p=subprocess.run(['pdftotext','-f','1','-l','1','-','-'],input=b,capture_output=True,timeout=10)
        header=clean(p.stdout.decode('utf8','replace'))
        meta['header']=header[:1100]
        out[u]=meta
    work(urls,attachment)
elif mode=='senate':
    import subprocess
    from urllib.parse import unquote
    public.update({'www.senate.mn','assets.senate.mn','senate.mn'})
    dates=[dt.date(2021,1,1)+dt.timedelta(days=i) for i in range((dt.date(2027,1,1)-dt.date(2021,1,1)).days)]
    def calendar(u):
        meta,b=get(u)
        links=[]
        soup=html(b)
        for a in soup.select('a[href]'):
            href=urljoin(u,a['href'])
            label=clean(a.get_text(' '))
            if not re.match(r'^https://(?:assets\.|www\.)?senate\.mn/committees/202[135]-202[246]/',href): continue
            if re.search(r'Fiscal[ _-]*(?:Note|Impact)|(?:^|[\W_\d])FN(?:$|[\W_\d])|completed[ _-]*fn',unquote(href)+' '+label,re.I):
                links.append([href,label])
        if links:out[u]=dict(**meta,links=links)
    rootSen='https://www.senate.mn/schedule/senate/'
    work([rootSen+d.strftime('%Y%m%d') for d in dates if d.weekday()<5 and d.month<=5],calendar)
    urls={url for doc in out.values() for url,label in doc.get('links',[])}
    print('pdfs',len(urls))
    def note(u):
        meta,b=get(u)
        if not b.startswith(b'%PDF'):raise ValueError('not PDF')
        p=subprocess.run(['pdftotext','-f','1','-l','1','-','-'],input=b,capture_output=True,timeout=10)
        meta['header']=clean(p.stdout.decode('utf8','replace'))[:550]
        out[u]=meta
    work(urls,note)
elif mode=='ligon':
    u='https://www.ligonfortexas.com/priorities/'
    meta,b=get(u)
    meta['lines']=[clean(s) for s in html(b).stripped_strings if len(s)>25]
    out[u]=meta
elif mode=='campaign':
    pages=['https://www.ligonfortexas.com/announce/','https://bowenfortx.com/issues/','https://www.hagenbuchtx.com/',
        'https://www.houstonvotersguide.org/candidates/scott-bowen','https://www.houstonvotersguide.org/candidates/ayonna-kellum',
        'https://www.raycallasfortexas.com/','https://www.wooten-for-texas.com/',
        'https://www.beaumontenterprise.com/news/article/texas-house-district-21-candidates-taxes-22434677.php',
        'https://www.lbo.mn.gov/fn/fiscalnotes.html','https://mn.gov/mmb/budget/fnsearch/','https://www.mn.gov/mmbapps/fnsearchlbo/']
    public.update(urlparse(u).hostname for u in pages)
    public.update(h.removeprefix('www.') for h in list(public))
    def fetchpage(u):
        meta,b=get(u)
        soup=html(b)
        meta['lines']=[s for s in soup.stripped_strings if len(s)>30][:120]
        meta['links']=[a['href'] for a in soup.select('a[href]') if re.search('issue|priorit|fnsearch|fiscalnote|agenda',a['href'],re.I)][:32]
        out[u]=meta
    work(pages,fetchpage)
elif mode=='tx':
    urls=set(sites)
    for ch in ('house','senate'):
        vs=json.load(gzip.open('data/texas/votes/89r-'+ch+'-votes.json.gz'))['votes']
        urls.update(v['sourceUrl'] for v in vs)
    urls.update('https://www.lrl.mn.gov/legdb/fulldetail?ID='+i for i in ('15424','15640','15628'))
    def journal(u):
        meta,b=get(u)
        soup=html(b)
        if 'journals.' in u:
            lines=[clean(p.get_text(' ')) for p in soup.find_all(['p','div']) if not p.find(['p','div'])]
            lines=[x for x in lines if x]
            groups=[]
            for i,line in enumerate(lines):
                if re.search(r'(?:when (?:record|the vote|my vote)|I (?:would have|was (?:shown|recorded)|intended to|meant to|voted|was absent|register)|^(?:statement|reason)s? (?:of|for) vote)',line,re.I):
                    groups.append([i,lines[max(0,i-1):i+3]])
            meta.update(n=len(lines),groups=groups)
        else:
            meta['lines']=[v for v in [clean(p.get_text(' ')) for p in soup.find_all(['p','h1','h2','h3','li','blockquote'])] if len(v)>18][:130]
            if 'lrl.mn.gov' in u:
                meta['lines']=[clean(s) for s in soup.stripped_strings if '2022' in s or '2025' in s or '2021' in s]
        out[u]=meta
    work(urls,journal)
elif mode=='fiscal':
    for ls in bills:
        session=requests.Session()
        try:
            meta,b=get(lbo+'?year='+str(2021+2*(int(ls)-92)),session)
            print('initial',meta['url'],len(b))
            soup=html(b)
            form=soup.find('form')
            print('form',form.get('action'),[i.get('id') for i in form.select('select')])
            inputs={t['name']:t.get('value','') for t in form.select('input[type=hidden][name]')}
            search=next(t.get('href','') for t in form.find_all('a') if clean(t.get_text()).lower()=='search')
            inputs['__EVENTTARGET']=re.search(r'(?:PostBackOptions|__doPostBack)\(["\x27]([^"\x27]+)',search)[1]
            inputs['__EVENTARGUMENT']=''
            for el in ['ddlLeg','txtBillNbr','txtTitle']:
                inputs[form.find(id='cpContent_'+el)['name']]=str(2021+2*(int(ls)-92)) if el=='ddlLeg' else ''
            meta,b=get(urljoin(meta['url'],form['action']),session,inputs)
            soup=html(b)
            rows=[]
            for tr in soup.find_all('tr'):
                vals=[clean(c.get_text(' ')) for c in tr.find_all('td',recursive=False)]
                if len(vals)<5:continue
                match=re.search(r'\b([HS]F)\s*0*(\d+)\b',vals[0],re.I)
                if match and match[1].upper()+match[2] in bills[ls]:
                    rows.append([match[1].upper()+match[2],vals[:5],[a.get('href','') for a in tr.find_all('a')][:2]])
            print('rows',len(rows),clean(soup.get_text(' '))[:300])
            meta.update(rows=rows,n=len(soup.find_all('tr')))
            out[ls]=meta
        except Exception as e:
            errors[ls]=type(e).__name__+' '+str(e)[:110]
elif mode in ('summaries','detail','additional'):
    if mode in ('detail','additional'):
        for ls in bills:
            bills[ls].discard('SR33')
    urls=set()
    for ls in bills:
        meta,b=get(house+'/hrd/billsum.aspx?ls='+ls)
        soup=html(b)
        for tag in soup.select('tr'):
            m=re.search(r'\b([HS]F)\s*0*(\d+)\b',clean(tag.get_text(' ')),re.I)
            if not m or m[1].upper()+m[2] not in bills[ls]:continue
            urls.add(house+'/hrd/billsumdetail.aspx?bill='+m[1].upper()+m[2].zfill(4)+'&filter=Detail&ls='+ls)
        print('summary index',ls,len(urls))
        out[ls]=meta
    if mode in ('detail','additional'):
        urls={house+'/hrd/billsumdetail.aspx?bill='+b[:2]+b[2:].zfill(4)+'&filter=Detail&ls='+ls for ls in bills for b in bills[ls] if b.startswith('HF')}-urls
        if mode=='additional':
            urls=set()
            for ls,items in bills.items():
                for bill in items:
                    if bill.startswith('SF') or (ls=='94' and bill in posted):
                        urls.add(house+'/hrd/billsumdetail.aspx?bill='+bill[:2]+bill[2:].zfill(4)+'&filter=Detail&ls='+ls)
        print('extra lookups',len(urls))
    def summaries(u):
        meta,b=get(u)
        soup=html(b)
        meta.update(links=[[urljoin(u,a['href']),clean(a.get_text(' '))] for a in soup.select('a[href]') if re.search(r'bs/\d+/.*\.pdf',a['href'],re.I)],
                    title=clean(soup.get_text(' ')).split('Subject:')[-1].split('Latest Summary:')[0][:240])
        out[u]=meta
    work(urls,summaries)
    pdfs={url for doc in out.values() for url,label in doc.get('links',[])}
    print('pdfs',len(pdfs))
    def pdf(u):
        import subprocess
        meta,b=get(u)
        if not b.startswith(b'%PDF'):raise ValueError('not PDF')
        plain=subprocess.run(['pdftotext','-f','1','-l','1','-','-'],input=b,capture_output=True,timeout=10).stdout.decode('utf8','replace')
        meta.update(header=clean(plain)[:850])
        out[u]=meta
    work(pdfs,pdf)
elif mode in ('minutes','remaining'):
    urls=set(known) if mode=='minutes' else set()
    committees=set()
    for ls in bills:
        u=house+'/Committees/Minutes/List/'+ls
        meta,b=get(u)
        links=[urljoin(u,a['href']) for a in html(b).select('a[href]') if '/minutes/' in a['href'].lower()]
        urls.update(t for t in links if re.search('/minutes/'+ls+r'\d+/\d+',t,re.I))
        committees.update(t for t in links if re.search('/minutes/'+ls+r'\d+/?$',t,re.I))
        print('minute index',ls,len(urls),len(links),links[:2])
        out[ls]=meta
    def committee(u):
        meta,b=get(u)
        links=[urljoin(u,a['href']) for a in html(b).select('a[href]') if re.search(r'/minutes/9[234]\d+/\d+',a['href'],re.I)]
        urls.update(links)
        if not links:print('no links',u,[a['href'] for a in html(b).select('a[href]') if 'minute' in a['href'].lower()][:4])
        out[u]=meta
    if mode=='remaining':
        work(committees,committee)
        urls={u for u in urls if u.lower().rstrip('/') not in {k.lower().rstrip('/') for k in known}}
        print('remaining',len(urls))
    def minutes(u):
        ls=re.search(r'/minutes/(\d\d)',u,re.I)[1]
        meta,b=get(u)
        h=b.decode('utf8','replace')
        chunk=re.split(r'</h1>',h,flags=re.I)[-1].split('<footer')[0]
        chunk=re.sub(r'<script[^>]*>.*?</script>|<style[^>]*>.*?</style>','',chunk,flags=re.S|re.I)
        chunk=re.sub(r'<br\s*/?>|</?(?:p|div|tr|li|h\d)\b[^>]*>','\n',chunk,flags=re.I)
        import html as entities
        lines=[clean(s) for s in entities.unescape(re.sub(r'<[^>]+>','',chunk)).splitlines() if clean(s)]
        refs=[]
        for i,l in enumerate(lines):
            ids=list(dict.fromkeys(a.upper()+'F'+str(int(n)) for a,n in re.findall(r'\b([HS])\.?\s*F\.?\s*(?:No\.?\s*)?(\d{1,5})\b',l,re.I)))
            if ids:refs.append([i,ids,l[:165]])
        groups=[]
        for i,l in enumerate(lines):
            if re.search(r'\b(?:testif\w+|testimony|witnesses|presenters)\b',l,re.I) and len(l)<800:
                groups.append([i,lines[i:min(i+25,next((j for j,_,_ in refs if j>i),len(lines)))]])
        if groups and any(b in bills[ls] for _,ids,_ in refs for b in ids):
            meta.update(groups=groups,refs=refs)
        out[u]=meta
    work(urls,minutes)
print('completed',len(out),len(errors))
export(mode,dict(data=out,errors=errors))
if not out or (mode=='fiscal' and len(out)!=len(bills)):
    raise SystemExit('Incomplete collection. Check the hold list.')
if mode=='senate':
    import base64
    raw=(root/'senate.json').read_bytes()
    encoded=base64.b64encode(gzip.compress(raw,mtime=0)).decode()
    for i in range(0,len(encoded),6000): print('PUBLIC',mode,i,encoded[i:i+6000])
