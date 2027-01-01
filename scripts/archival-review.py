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
import subprocess,threading
from urllib.parse import urlsplit,unquote
from collections import Counter
base='https://www.mnsenate.gov'
target=json.load(open('data/evidence/closeout/coverage.json'))['coverage']
missing={ls:sorted(set.intersection(*(set(d[k]['unverified']) for k in ('fiscal_note','house_summary','house_testimony')))) for ls,d in target.items()}
origins={'www.revisor.mn.gov','www.mnsenate.gov','assets.mnsenate.gov','www.senate.mn','assets.senate.mn','www.house.mn.gov'}
lock=threading.Lock()
timers={}
def get(url):
    for _ in range(4):
        p=urlsplit(url)
        if p.scheme!='https' or p.netloc not in origins:raise ValueError('origin')
        with lock:
            t=max(timers.get(p.hostname,0)+.24,time.monotonic())
            timers[p.hostname]=t
        time.sleep(max(0,t-time.monotonic()))
        r=requests.get(url,headers={'User-Agent':'VotePredict/2.0 public legislative evidence (+https://github.com/killjoy00/votepredict)'},timeout=23,allow_redirects=False)
        if r.is_redirect:
            url=urljoin(url,r.headers['Location'])
            continue
        if r.status_code!=200:raise ValueError('HTTP '+str(r.status_code))
        if len(r.content)>40_000_000:raise ValueError('large')
        return dict(url=url,sha=hashlib.sha256(r.content).hexdigest(),at=dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds')),r.content
    raise ValueError('redirect')
def batch(rows,callback,workers=4):
    errors={}
    def handle(i):
        try:callback(i)
        except Exception as exc:errors[str(i)]=str(exc)[:32] if type(exc)==ValueError else type(exc).__name__
    with ThreadPoolExecutor(workers) as pool:list(pool.map(handle,rows))
    print('pass',callback.__name__,len(rows),len(errors),Counter(errors.values()).most_common(6))
    return errors
def revisor():
    data={}
    def original(args):
        session,bill=args
        year=int(session[:4])
        ls=92+(year-2021)//2
        url=f'https://www.revisor.mn.gov/bills/{ls}/{year}/0/{bill[:2]}/{bill[2:]}/versions/0/'
        doc,b=get(url)
        soup=BeautifulSoup(b,'html.parser')
        title=clean(soup.title.get_text(' '))
        text=clean(soup.get_text(' '))
        match=re.search(r'(?:A bill for an act|A Senate resolution|A resolution|A House resolution)\b',text,re.I)
        if not match:
            print('No printed title',session,bill,title[:60])
        doc['title']=title
        doc['header']=text[match.start():][:420] if match else text[-350:]
        data[session+' '+bill]=doc
    errors=batch([(ls,b) for ls,items in missing.items() for b in items],original)
    export('rvtext',dict(data=data,errors=errors))
def titles():
    import importlib
    t=importlib.import_module('collect-texas-stage1-prefiles-and-members')
    old={b['billIdentifier'] for b in json.load(open('data/texas/90r-prefiles-20261225.json'))['bills']}
    doc=t.collect_90r_prefiles()
    doc['bills']=[b for b in doc['bills'] if b['billIdentifier'] not in old]
    print('additional prefiles',len(doc['bills']),doc['summary']['totalBills'])
    export('txfiled',doc)
def tlo():
    import importlib
    t=importlib.import_module('collect-texas-stage1-historical-bill-texts')
    path=Path('data/texas')
    expected={}
    for f in sorted((path/'bill-texts').glob('*.json.gz')):
        for row in json.load(gzip.open(f))['records']:
            expected.setdefault(row['session'],set()).add(row['sourceUrl'].rsplit('/',1)[-1])
    stats={}
    for sess,files in sorted(expected.items()):
        try:
            observed={f.rsplit('/',1)[-1] for f in t.list_ftp_session(sess)}
            print('public index',sess,len(observed),len(files),len(observed-files),len(files-observed))
            stats[sess]=dict(published=len(observed),captured=len(files),missing=sorted(observed-files),extra=sorted(files-observed),
            source='ftp://ftp.legis.state.tx.us/bills/'+sess+'/billtext/html/',fetchedAtUtc=dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),listingSha256=hashlib.sha256('\n'.join(sorted(observed)).encode()).hexdigest())
        except Exception as e:print('index unavailable',sess,type(e).__name__)
    export('txlisting',stats)
def txnew():
    import importlib
    t=importlib.import_module('collect-texas-stage1-bill-texts')
    old={d['url'].split('/')[-1] for d in json.load(gzip.open('data/texas/90r-bill-texts-20261225.json.gz'))['bills']}
    new=sorted(f for f in t.list_all_90r_billtext_paths() if f.split('/')[-1] not in old)
    assert 0<len(new)<200
    files,errors=t.download_ftp_files(new,workers=3)
    print('additional text',len(new),len(files),len(errors))
    docs={}
    for path,raw in files.items():
        bill,kind,number,stage=t.parse_bill_code_from_filename(path)
        u='https://capitol.texas.gov/tlodocs/90R/billtext/html/'+Path(path).name
        docs[bill.replace(' ','')]=dict(sourceUrl=u,sourceSha256=hashlib.sha256(raw).hexdigest(),sourceBytes=len(raw),ftpPath=path,stageCode=stage,text=t.html_to_clean_text(raw),fetchedAtUtc=dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds'))
    export('txnew',docs)
def summary():
    data={}
    for y in range(2021,2027):
        meta,b=get(base+'/api/billsummary/bill/'+str(y)+'/0')
        rows=json.loads(b)['summaries']
        print('summary',y,len(rows),str(rows[:1])[:600])
        data[str(y)]=dict(**meta,rows=rows)
    export('counsel',data)
def calendar(recheck=False):
    archive={}
    index,body=get(base+'/api/schedule/allDates')
    dates=sorted(set(r['hearing_start'].replace('-','') for r in json.loads(body)['events'] if '2021-01-01'<=r['hearing_start']<='2026-12-31'))
    def day(date):
        page,raw=get(base+'/api/schedule/daily?date='+date)
        links=[]
        for event in json.loads(raw).get('events') or []:
            if event.get('show_public') in [0,'0','N']:continue
            for item in event.get('agenda') or []:
                if item.get('show_public') in [0,'0','N']:continue
                bill=str(item.get('bill_type') or '').replace('.','')+str(item.get('bill_number') or '').lstrip('0')
                for f in item.get('files') or []:
                    path=f.get('file_path') or ''
                    if not path or not re.match(r'^/committees/202[135]-202[246]/',path) or f.get('show_public') not in [1,'1','Y']:continue
                    label=path.split('/')[-1]+' '+str(f.get('filename') or '')
                    primary=re.search(r'fisc[. _-]*(?:al)?[ _-]*(?:note|impact)|(?:^|[^a-z])fn(?:$|[^a-z])|completed[ _-]*fn',label,re.I)
                    if recheck:
                        if date!='20260518' and primary:continue
                        if not (primary or re.search(r'fisc|(?:^|[^a-z])fn|[0-9]fn|f[._ -]+n[._ -]|fnot|budget[ _-]*note|consolidated',label,re.I)):continue
                    elif not primary:continue
                    href=requests.utils.requote_uri('https://assets.mnsenate.gov'+path)
                    links.append([href,bill,label[:180]])
        if links:archive[date]=dict(**page,links=links)
    errors=batch(dates,day,5)
    urls=sorted({link[0] for d in archive.values() for link in d['links']})
    print('calendar',len(dates),len(archive),len(urls))
    docs={}
    def pdf(url):
        doc,raw=get(url)
        if not raw.startswith(b'%PDF'):raise ValueError('not PDF')
        words=subprocess.run(['pdftotext','-f','1','-l','1','-','-'],input=raw,capture_output=True,timeout=12)
        doc['header']=clean(words.stdout.decode('utf8','replace'))[:490]
        docs[url]=doc
    failures=batch(urls,pdf)
    export('senmore' if recheck else 'senfiscal',dict(index=index,dates=len(dates),errors=errors,archive=archive,docs=docs,failures=failures))
def report():
    for f in [txnew,titles,tlo]:
        try:f()
        except Exception as e:print('error',f.__name__,type(e).__name__,str(e)[:85])
import sys
if sys.argv[1]=='senate':calendar()
if sys.argv[1]=='bills':
    try:summary()
    finally:revisor()
if sys.argv[1]=='texas':report()
def counsel_docs():
    from urllib.parse import quote
    pack=json.load(open('data/evidence/closeout/bills.json'))
    scope={(r['sessionSlug'],r['billIdentifier']) for r in json.loads(gzip.decompress(base64.b64decode(pack['gzipBase64'])))}
    scope.update((s,b) for s,bs in missing.items() for b in bs)
    index={}
    files={}
    for y in range(2021,2027):
        meta,b=get(base+'/api/billsummary/bill/'+str(y)+'/0')
        index[str(y)]=meta
        for r in json.loads(b)['summaries']:
            typ=r['bill_type'].replace('.','')
            n=int(r['bill_number'])
            bill=typ+str(n)
            year=y-(1-y%2)
            session=f'{year}-{year+1}'
            if (session,bill) not in scope or r['make_public']!='Y' or r['ss_number']!=0 or r['ss_year']!=y or r['ls_year']!=92+(year-2021)//2:continue
            u=f'https://assets.mnsenate.gov/summ/bill/{y}/0/{bill}/'+quote(r['upload_name'],safe='')
            files[u]=r
    docs={}
    def scan(u):
        meta,raw=get(u)
        if not raw.startswith(b'%PDF'):raise ValueError('not PDF')
        words=subprocess.run(['pdftotext','-f','1','-l','1','-','-'],input=raw,capture_output=True,timeout=12)
        docs[u]=dict(**meta,header=clean(words.stdout.decode('utf8','replace'))[:650],row=files[u])
    errors=batch(sorted(files),scan,5)
    export('coundocs',dict(index=index,docs=docs,errors=errors))
def rerun():
    extras={}
    for bill in ['HF475','SR33']:
        doc,raw=get(f'https://www.revisor.mn.gov/bills/94/2025/0/{bill[:2]}/{bill[2:]}/versions/0/')
        s=BeautifulSoup(raw,'html.parser')
        extras[bill]=dict(**doc,body=clean(s.get_text(' ')),title=clean(s.title.get_text(' ')))
    export('exceptions',extras)
def pdfcheck():
    import ftplib
    results={}
    for session,bill,prefix in [('873','SB56','SB00056'),('873','SJR13','SJ00013'),('891','SB18','SB00018')]:
        d={}
        results[session+' '+bill]=d
        path='senate_joint_resolutions' if prefix.startswith('SJ') else 'senate_bills'
        try:
            with ftplib.FTP('ftp.legis.state.tx.us',timeout=20) as ftp:
                ftp.login()
                u=f'bills/{session}/billtext/pdf/{path}'
                files=[]
                for sub in ftp.nlst(u):
                    files.extend([sub] if sub.lower().endswith('.pdf') else ftp.nlst(sub))
                d['listing']=dict(url='ftp://ftp.legis.state.tx.us/'+u,count=len(files),sha=hashlib.sha256('\n'.join(sorted(files)).encode()).hexdigest(),at=dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds'))
                d['matching']=[f for f in files if Path(f).name.startswith(prefix)]
        except Exception as ex:d['listingError']=str(ex)[:70]
        for u in [f'https://capitol.texas.gov/BillLookup/Text.aspx?LegSess={session}&Bill={bill}',f'https://capitol.texas.gov/tlodocs/{session}/billtext/pdf/{prefix}I.pdf']:
            try:
                r=requests.get(u,timeout=15)
                meta=dict(url=r.url,sha=hashlib.sha256(r.content).hexdigest(),at=dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds'),status=r.status_code)
                if r.content.startswith(b'%PDF'):
                    meta['text']=subprocess.run(['pdftotext','-','-'],input=r.content,capture_output=True,timeout=12).stdout.decode('utf8','replace')
                else:
                    s=BeautifulSoup(r.content,'html.parser')
                    meta['body']=clean(s.get_text(' '))[-1700:]
                    meta['links']=[a['href'] for a in s.select('a[href]') if 'billtext' in a['href'].lower()]
                d[u]=meta
            except Exception as e:d[u]=type(e).__name__
        print('info',session,bill,str(d)[:330])
    export('pdfcheck',results)
if sys.argv[1]=='counsel':
    rerun()
    counsel_docs()
if sys.argv[1]=='pdfcheck':pdfcheck()
def formats():
    import ftplib
    stats={}
    for sess in ['86R','871','872','873','87R','881','882','883','884','88R','891','892','89R','90R']:
        try:
            with ftplib.FTP('ftp.legis.state.tx.us',timeout=30) as ftp:
                ftp.login()
                def names(fmt):
                    suffix='.pdf' if fmt=='pdf' else '.htm'
                    root='bills/'+sess+'/billtext/'+fmt
                    files=[]
                    for ch in ftp.nlst(root):
                        if ch.lower().endswith(suffix):files.append(ch)
                        else:
                            for d in ftp.nlst(ch):
                                if d.lower().endswith(suffix):files.append(d)
                                else:files.extend(f for f in ftp.nlst(d) if f.lower().endswith(suffix))
                    return {Path(f).stem for f in files}
                pdf=names('pdf')
                htm=names('html')
                print('info',sess,len(pdf),len(htm),len(pdf-htm),len(htm-pdf))
                stats[sess]={'pdfCount':len(pdf),'htmlCount':len(htm),'pdfOnly':sorted(pdf-htm),'htmlOnly':sorted(htm-pdf),
                            'htmlSha256':hashlib.sha256('\n'.join(n+'.htm' for n in sorted(htm)).encode()).hexdigest(),
                            'pdfSha256':hashlib.sha256('\n'.join(n+'.pdf' for n in sorted(pdf)).encode()).hexdigest(),
                            'fetchedAtUtc':dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds')}
        except Exception as ex:print('error',sess,str(ex)[:80])
    export('formats',stats)
def extra_minutes():
    data={}
    for u in ['92009/89349','92029/89236','93004/90409','94024/101404','92007/88875']:
        doc,b=get('https://www.house.mn.gov/Committees/minutes/'+u)
        s=BeautifulSoup(b,'html.parser')
        doc['links']=[[urljoin(doc['url'],a['href']),clean(a.get_text(' '))] for a in s.select('a[href]') if re.search('testim|testif',a.get_text(' '),re.I)]
        text=clean(s.get_text(' '))
        m=re.search('following submitted written testimonies on HF3136',text,re.I) or re.search('Keith Aune',text)
        if m:doc['text']=text[m.start()-350:m.end()+430]
        data[u]=doc
    export('extra_minutes',data)
    return data
if sys.argv[1]=='formats':formats()
if sys.argv[1]=='minutes':extra_minutes()
def submissions():
    origins.add('www.house.leg.state.mn.us')
    output={}
    extra=json.loads(Path('collected/extra_minutes.json').read_text())
    def paper(pair):
        url,label=pair
        doc,b=get(url)
        if not b.startswith(b'%PDF'):raise ValueError('non-PDF')
        # Record only explicit identifiers on page one, never personal contact details.
        words=subprocess.run(['pdftotext','-f','1','-l','1','-','-'],input=b,capture_output=True,timeout=12)
        text=clean(words.stdout.decode('utf8','replace'))
        ids=re.findall(r'\b(House File|Senate File|[HS]\.?\s*F\.?)\s*(?:No\.?\s*)?(\d+)\b',text,re.I)
        output[url]=dict(**doc,ids=ids,label=label,len=len(text))
    errors=batch([l for d in extra.values() for l in d['links'] if re.search('519|2442|3136|2680',l[1])],paper)
    export('submissions',dict(data=output,errors=errors))
if sys.argv[1]=='senmore':calendar(True)
if sys.argv[1]=='submissions':
    Path('collected').mkdir(exist_ok=True)
    Path('collected/extra_minutes.json').write_text(json.dumps(extra_minutes()))
    submissions()
def lbo_files():
    origins.update({'www.lbo.mn.gov','lbo.mn.gov'})
    pages={}
    docs={}
    for session in target:
        url=f'https://www.lbo.mn.gov/fn/revisedfiscalnotes{session}.html'
        try:
            doc,b=get(url)
            s=BeautifulSoup(b,'html.parser')
            links=[]
            for a in s.select('a[href]'):
                u=urljoin(doc['url'],a['href'])
                title=clean(a.get_text(' '))
                if re.match(r'^[HS]F\s*\d+',title,re.I) and urlsplit(u).hostname in {'www.lbo.mn.gov','lbo.mn.gov'}:links.append([u,title])
            print('info',session,len(links),links[:1],[(a['href'],clean(a.get_text(' '))[:36]) for a in s.select('a[href]') if 'revisedfiscal' in a['href'].lower()][:5])
            pages[session]=dict(**doc,links=links)
        except Exception as e:print('error',session,str(e)[:60])
    def check(u):
        doc,b=get(u)
        if not b.startswith(b'%PDF'):raise ValueError('non-PDF')
        words=subprocess.run(['pdftotext','-f','1','-l','1','-','-'],input=b,capture_output=True,timeout=12)
        docs[u]=dict(**doc,header=clean(words.stdout.decode('utf8','replace'))[:490])
    errors=batch(sorted({u for s in pages.values() for u,label in s['links']}),check)
    export('lbo_files',dict(archive=pages,docs=docs,errors=errors))
if sys.argv[1]=='lbo':lbo_files()
def txpdfs(group):
    import ftplib
    comparison=json.loads(Path('collected/formats.json').read_text())
    docs={}
    files=[(s,f) for s,r in sorted(comparison.items()) if (s==group or (group=='special' and s[-1]!='R')) for f in r['pdfOnly']]
    def paper(pair):
        s,f=pair
        assert re.fullmatch(r'H[BJC][0-9]{5}A',f)
        prefix=f[:2]
        first=int(f[2:7])//100*100
        ch={'HB':'house_bills','HC':'house_concurrent_resolutions','HJ':'house_joint_resolutions'}[prefix]
        path=f'bills/{s}/billtext/pdf/{ch}/{prefix}{max(first,1):05}_{prefix}{first+99:05}/{f}.pdf'
        url=f'https://capitol.texas.gov/tlodocs/{s}/billtext/pdf/{f}.pdf'
        try:
            r=requests.get(url,timeout=17)
            if not r.content.startswith(b'%PDF'):raise ValueError('not PDF')
            raw=r.content
            via=url
        except Exception:
            with ftplib.FTP('ftp.legis.state.tx.us',timeout=28) as ftp:
                ftp.login()
                chunks=[]
                ftp.retrbinary('RETR '+path,chunks.append)
                raw=b''.join(chunks)
                via='ftp://ftp.legis.state.tx.us/'+path
        if not raw.startswith(b'%PDF'):raise ValueError('non-PDF')
        result=subprocess.run(['pdftotext','-','-'],input=raw,capture_output=True,timeout=40)
        if result.returncode:raise ValueError('PDF read')
        text='\n'.join(clean(l) for l in result.stdout.decode('utf8','replace').splitlines() if clean(l))
        docs[s+' '+f]=dict(url=url,via=via,at=dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds'),sha=hashlib.sha256(raw).hexdigest(),size=len(raw),text=text)
        time.sleep(.4)
    errors=batch(files,paper,3)
    print('info',group,len(files),len(docs),len(errors),sum(1 for d in docs.values() if not d['text']),sum(len(d['text']) for d in docs.values()))
    export('amend'+group,dict(docs=docs,errors=errors))
if sys.argv[1] in ['87R','88R','89R','special']:
    Path('collected').mkdir(exist_ok=True)
    Path('collected/formats.json').write_text('{"86R":{"fetchedAtUtc":"2027-01-01T22:20:16+00:00","htmlCount":21875,"htmlOnly":[],"htmlSha256":"941cb3aa745daf4a6c9a530ddfe5f52489f7fe326659c9ba88e6631b1ed9b02c","pdfCount":21875,"pdfOnly":[],"pdfSha256":"ac87eaea24695cd2d688136a8ec31311d8835f0d705c0119fd1b5c6aa06d2d41"},"871":{"fetchedAtUtc":"2027-01-01T22:20:22+00:00","htmlCount":573,"htmlOnly":[],"htmlSha256":"7f470016925f56ef1941bba956f75e2cea25afeddbfc24121aa2806675e8d5ba","pdfCount":573,"pdfOnly":[],"pdfSha256":"73cceb9cc01128eea4cd539aafa5676616602c1277fdef97e039f6a3431e6092"},"872":{"fetchedAtUtc":"2027-01-01T22:20:28+00:00","htmlCount":973,"htmlOnly":[],"htmlSha256":"c6b33684e25f4cdf259a69dab40e4ba942e0d8a0e5a6f8b10bf64e223aadf54b","pdfCount":975,"pdfOnly":["HB00007A","HB00020A"],"pdfSha256":"de8e0eea882413282eeb0f0bbaa4b952dd96dca74a56b9f0508734c5e957d9da"},"873":{"fetchedAtUtc":"2027-01-01T22:20:34+00:00","htmlCount":1135,"htmlOnly":[],"htmlSha256":"116a53a4d059284ad5802ed02631ad8ec628858d7872992c9a85af8e1e9e7ec2","pdfCount":1136,"pdfOnly":["HB00025A"],"pdfSha256":"757cda57c7e52afd4110b296a1ce48ddaeca88ffd7b8bf56536ae05d0e7b8791"},"87R":{"fetchedAtUtc":"2027-01-01T22:21:10+00:00","htmlCount":19353,"htmlOnly":["HB00413I"],"htmlSha256":"36aba27f9882c10d7cdc337a2e363b54336803b5777c1168f513e4fb73a40748","pdfCount":19599,"pdfOnly":["HB00002A","HB00003A","HB00004A","HB00005A","HB00016A","HB00018A","HB00019A","HB00020A","HB00029A","HB00033A","HB00039A","HB00072A","HB00079A","HB00115A","HB00119A","HB00133A","HB00135A","HB00246A","HB00295A","HB00315A","HB00385A","HB00390A","HB00492A","HB00525A","HB00531A","HB00547A","HB00549A","HB00569A","HB00572A","HB00574A","HB00619A","HB00626A","HB00654A","HB00671A","HB00686A","HB00692A","HB00699A","HB00700A","HB00721A","HB00738A","HB00750A","HB00757A","HB00769A","HB00872A","HB00885A","HB00900A","HB00918A","HB00954A","HB00981A","HB00988A","HB00999A","HB01027A","HB01071A","HB01118A","HB01147A","HB01154A","HB01164A","HB01172A","HB01195A","HB01239A","HB01240A","HB01247A","HB01252A","HB01281A","HB01301A","HB01315A","HB01322A","HB01338A","HB01371A","HB01382A","HB01410A","HB01423A","HB01456A","HB01468A","HB01480A","HB01493A","HB01501A","HB01505A","HB01514A","HB01518A","HB01520A","HB01525A","HB01535A","HB01540A","HB01544A","HB01558A","HB01560A","HB01565A","HB01571A","HB01576A","HB01578A","HB01585A","HB01603A","HB01659A","HB01664A","HB01677A","HB01681A","HB01698A","HB01729A","HB01758A","HB01802A","HB01818A","HB01849A","HB01863A","HB01869A","HB01900A","HB01919A","HB01925A","HB01927A","HB01929A","HB01931A","HB01935A","HB01987A","HB02025A","HB02030A","HB02064A","HB02073A","HB02080A","HB02086A","HB02090A","HB02116A","HB02152A","HB02168A","HB02171A","HB02205A","HB02211A","HB02213A","HB02219A","HB02237A","HB02256A","HB02283A","HB02287A","HB02315A","HB02326A","HB02352A","HB02357A","HB02365A","HB02382A","HB02404A","HB02462A","HB02483A","HB02497A","HB02519A","HB02533A","HB02593A","HB02607A","HB02610A","HB02658A","HB02667A","HB02681A","HB02706A","HB02721A","HB02723A","HB02757A","HB02857A","HB02896A","HB02911A","HB02924A","HB03026A","HB03107A","HB03121A","HB03131A","HB03140A","HB03157A","HB03203A","HB03261A","HB03271A","HB03282A","HB03286A","HB03324A","HB03379A","HB03388A","HB03415A","HB03442A","HB03452A","HB03459A","HB03476A","HB03512A","HB03531A","HB03571A","HB03578A","HB03597A","HB03617A","HB03643A","HB03648A","HB03665A","HB03712A","HB03720A","HB03752A","HB03767A","HB03774A","HB03807A","HB03821A","HB03853A","HB03880A","HB03897A","HB03898A","HB03924A","HB03927A","HB03932A","HB03938A","HB03948A","HB03961A","HB03973A","HB03979A","HB04018A","HB04030A","HB04056A","HB04103A","HB04110A","HB04124A","HB04272A","HB04293A","HB04294A","HB04305A","HB04344A","HB04346A","HB04368A","HB04374A","HB04472A","HB04492A","HB04509A","HB04544A","HB04545A","HB04555A","HB04580A","HB04584A","HB04590A","HB04604A","HB04609A","HB04611A","HB04612A","HB04614A","HB04627A","HB04628A","HB04638A","HB04645A","HB04646A","HB04651A","HB04652A","HB04658A","HB04663A","HB04667A","HC00051A","HC00062A","HJ00004A","HJ00099A"],"pdfSha256":"0c34a5ef9e0ef466fcf2ba7890d751c3e615b0fff9850c4c209b3d03980d779e"},"881":{"fetchedAtUtc":"2027-01-01T22:21:45+00:00","htmlCount":180,"htmlOnly":[],"htmlSha256":"7875da8d6a70bf8835525bad7ba6754974c8fe2c6b7e042e06368239acffadf0","pdfCount":181,"pdfOnly":["HB00002A"],"pdfSha256":"69f30606fabbc4fc35eddf996bcf43462bfea47ddcb449935e6259a3da9ca20e"},"882":{"fetchedAtUtc":"2027-01-01T22:22:20+00:00","htmlCount":248,"htmlOnly":[],"htmlSha256":"22acef25548223161a89e6208e950cb0775c77477a7aa76fc7672ab58f22ff56","pdfCount":248,"pdfOnly":[],"pdfSha256":"dc2f0f14974c28075f4f6f0d14400f6608dcb10210e9968b482612bc80a9363c"},"883":{"fetchedAtUtc":"2027-01-01T22:22:54+00:00","htmlCount":909,"htmlOnly":[],"htmlSha256":"7e0d0de91d598a734db31a181e40c54864c6f9ac5802af0ecb549e67a0f14286","pdfCount":909,"pdfOnly":[],"pdfSha256":"98b6e015cbf44231879af8a2d8aeea8a5c362ee6e858a1b725b3eb25e43b970f"},"884":{"fetchedAtUtc":"2027-01-01T22:23:29+00:00","htmlCount":636,"htmlOnly":[],"htmlSha256":"19c29f60e09e2eb3bac1d0f87cc90d00bb1851e3b87ec1496a691df3ec52582e","pdfCount":636,"pdfOnly":[],"pdfSha256":"8133c87f84e0c09e610c1ece8884e43f3234684b98015ad3052bd54bfab38f0e"},"88R":{"fetchedAtUtc":"2027-01-01T22:24:08+00:00","htmlCount":23416,"htmlOnly":[],"htmlSha256":"a34b85d6d3f231f8d60c5575d068514e9b8edffd01b1a9502807f9e210d363cc","pdfCount":23639,"pdfOnly":["HB00001A","HB00003A","HB00004A","HB00005A","HB00006A","HB00007A","HB00008A","HB00009A","HB00012A","HB00017A","HB00018A","HB00019A","HB00030A","HB00033A","HB00044A","HB00054A","HB00055A","HB00059A","HB00090A","HB00100A","HB00108A","HB00114A","HB00207A","HB00282A","HB00357A","HB00409A","HB00420A","HB00422A","HB00456A","HB00471A","HB00473A","HB00527A","HB00587A","HB00591A","HB00621A","HB00679A","HB00681A","HB00697A","HB00711A","HB00718A","HB00730A","HB00784A","HB00800A","HB00852A","HB00890A","HB00915A","HB00916A","HB01009A","HB01034A","HB01058A","HB01087A","HB01105A","HB01181A","HB01182A","HB01195A","HB01211A","HB01217A","HB01228A","HB01243A","HB01263A","HB01277A","HB01287A","HB01315A","HB01361A","HB01393A","HB01416A","HB01442A","HB01500A","HB01515A","HB01527A","HB01540A","HB01558A","HB01575A","HB01588A","HB01590A","HB01595A","HB01605A","HB01613A","HB01620A","HB01649A","HB01666A","HB01699A","HB01706A","HB01707A","HB01710A","HB01712A","HB01759A","HB01771A","HB01833A","HB01883A","HB01900A","HB01998A","HB02026A","HB02071A","HB02121A","HB02127A","HB02129A","HB02138A","HB02190A","HB02194A","HB02209A","HB02217A","HB02230A","HB02263A","HB02308A","HB02323A","HB02354A","HB02416A","HB02454A","HB02484A","HB02488A","HB02545A","HB02555A","HB02559A","HB02620A","HB02660A","HB02706A","HB02719A","HB02727A","HB02729A","HB02777A","HB02779A","HB02800A","HB02815A","HB02847A","HB02879A","HB02899A","HB02920A","HB02929A","HB03009A","HB03033A","HB03058A","HB03059A","HB03099A","HB03104A","HB03161A","HB03265A","HB03273A","HB03286A","HB03287A","HB03297A","HB03310A","HB03323A","HB03359A","HB03372A","HB03414A","HB03424A","HB03440A","HB03447A","HB03452A","HB03453A","HB03456A","HB03461A","HB03462A","HB03466A","HB03474A","HB03506A","HB03536A","HB03550A","HB03553A","HB03579A","HB03647A","HB03672A","HB03697A","HB03699A","HB03727A","HB03765A","HB03810A","HB03837A","HB03899A","HB03908A","HB03928A","HB04018A","HB04034A","HB04041A","HB04087A","HB04123A","HB04169A","HB04183A","HB04227A","HB04256A","HB04363A","HB04390A","HB04421A","HB04443A","HB04500A","HB04504A","HB04510A","HB04550A","HB04595A","HB04611A","HB04628A","HB04635A","HB04696A","HB04704A","HB04758A","HB04759A","HB04797A","HB04843A","HB04885A","HB04888A","HB04990A","HB05010A","HB05012A","HB05066A","HB05105A","HB05135A","HB05174A","HB05180A","HB05183A","HB05214A","HB05303A","HB05311A","HB05336A","HB05344A","HB05372A","HB05373A","HB05376A","HB05398A","HB05405A","HJ00002A","HJ00003A","HJ00125A"],"pdfSha256":"d13f6b660eed09b05b4a0914bc518a6269ae3de160fca1dcf2a24f1d22c4932c"},"891":{"fetchedAtUtc":"2027-01-01T22:24:14+00:00","htmlCount":728,"htmlOnly":[],"htmlSha256":"5b54081a5e8bd569d80a76e12f9e0329ef057ade400f721b628fed2acc5cb490","pdfCount":728,"pdfOnly":[],"pdfSha256":"3106e07ad174f67e5ea0c3940f638a59aacea3994196734d6204d049a9c3ae23"},"892":{"fetchedAtUtc":"2027-01-01T22:24:20+00:00","htmlCount":1080,"htmlOnly":[],"htmlSha256":"e86e89e6d05ca2170313c82981cdc6941f46085e4751bb5b5a1a35fa0cb64613","pdfCount":1085,"pdfOnly":["HB00001A","HB00008A","HB00015A","HB00020A","HB00027A"],"pdfSha256":"523282c9040ac5685dba73c0d9ce11442a17510de022ccdb6b29ee27644c3129"},"89R":{"fetchedAtUtc":"2027-01-01T22:25:02+00:00","htmlCount":21871,"htmlOnly":[],"htmlSha256":"821ea5ad005f81da4e55de51f0e0779afc5943f80dd1b1684e316875c7fee358","pdfCount":22069,"pdfOnly":["HB00002A","HB00004A","HB00006A","HB00009A","HB00012A","HB00014A","HB00018A","HB00020A","HB00024A","HB00026A","HB00027A","HB00029A","HB00033A","HB00034A","HB00035A","HB00039A","HB00040A","HB00042A","HB00043A","HB00045A","HB00046A","HB00100A","HB00103A","HB00107A","HB00109A","HB00114A","HB00117A","HB00119A","HB00120A","HB00121A","HB00126A","HB00127A","HB00130A","HB00138A","HB00140A","HB00142A","HB00143A","HB00144A","HB00145A","HB00148A","HB00149A","HB00150A","HB00163A","HB00171A","HB00216A","HB00223A","HB00252A","HB00300A","HB00346A","HB00449A","HB00451A","HB00493A","HB00500A","HB00521A","HB00549A","HB00581A","HB00647A","HB00700A","HB00705A","HB00718A","HB00762A","HB00783A","HB00851A","HB01056A","HB01130A","HB01178A","HB01211A","HB01234A","HB01237A","HB01240A","HB01318A","HB01397A","HB01500A","HB01522A","HB01545A","HB01584A","HB01690A","HB01973A","HB02011A","HB02017A","HB02038A","HB02067A","HB02080A","HB02221A","HB02240A","HB02243A","HB02313A","HB02427A","HB02495A","HB02512A","HB02516A","HB02525A","HB02637A","HB02688A","HB02712A","HB02731A","HB02733A","HB02775A","HB02802A","HB02818A","HB02844A","HB02851A","HB02853A","HB02854A","HB02885A","HB02894A","HB02963A","HB02970A","HB02974A","HB03000A","HB03016A","HB03071A","HB03073A","HB03126A","HB03133A","HB03153A","HB03228A","HB03233A","HB03250A","HB03307A","HB03333A","HB03348A","HB03372A","HB03463A","HB03464A","HB03486A","HB03487A","HB03512A","HB03556A","HB03595A","HB03619A","HB03642A","HB03689A","HB03697A","HB03711A","HB03783A","HB03809A","HB03824A","HB03848A","HB03866A","HB03909A","HB03963A","HB03966A","HB04081A","HB04112A","HB04144A","HB04187A","HB04211A","HB04226A","HB04233A","HB04236A","HB04238A","HB04263A","HB04264A","HB04273A","HB04310A","HB04341A","HB04344A","HB04384A","HB04386A","HB04464A","HB04486A","HB04488A","HB04520A","HB04530A","HB04623A","HB04638A","HB04690A","HB04749A","HB04751A","HB04783A","HB04850A","HB04903A","HB05033A","HB05081A","HB05138A","HB05154A","HB05246A","HB05247A","HB05323A","HB05331A","HB05509A","HB05560A","HB05616A","HB05624A","HB05646A","HB05658A","HB05659A","HB05666A","HB05671A","HB05677A","HB05680A","HB05682A","HB05696A","HC00009A","HC00084A","HJ00001A","HJ00007A"],"pdfSha256":"9334dc1551dec022a52cd38e72daf9d6a63799d13885910455be39d69505d3c6"},"90R":{"fetchedAtUtc":"2027-01-01T22:25:39+00:00","htmlCount":2293,"htmlOnly":[],"htmlSha256":"3c6d26b6889164c8acf476e2ed4ac2db26d0ced49befec264f3e3f2cd4f17426","pdfCount":2293,"pdfOnly":[],"pdfSha256":"493bc81076b45c22fe7b838bf9c1c4c0baf76a66261fdb645f5969b65aa27ea1"}}')
    txpdfs(sys.argv[1])
def lbo_early():
    origins.update({'www.lbo.mn.gov','lbo.mn.gov'})
    meta,raw=get('https://www.lbo.mn.gov/fn/revisedfiscalnotes2021-2022.html')
    pack=json.load(open('data/evidence/closeout/bills.json'))
    ids={r['billIdentifier'] for r in json.loads(gzip.decompress(base64.b64decode(pack['gzipBase64']))) if r['sessionSlug']=='2021-2022'}|set(missing['2021-2022'])
    s=BeautifulSoup(raw,'html.parser')
    candidates={}
    for a in s.select('a[href]'):
        u=urljoin(meta['url'],a['href'])
        title=clean(a.get_text(' '))
        m=re.match(r'^([HS]F\d+)',title)
        if not m or m[1] not in ids or '/fn/revisednotes/' not in u.lower():continue
        candidates[u]=title
    docs={}
    def check(u):
        doc,b=get(u)
        if not b.startswith(b'%PDF'):raise ValueError('non-PDF')
        words=subprocess.run(['pdftotext','-f','1','-l','1','-','-'],input=b,capture_output=True,timeout=12)
        text=clean(words.stdout.decode('utf8','replace'))[:640]
        if 'nonpublic' in text.lower():raise ValueError('excluded')
        docs[u]=dict(**doc,header=text)
    errors=batch(candidates,check,3)
    export('lbo_early',dict(index=meta,docs=docs,errors=errors))
if sys.argv[1]=='early':lbo_early()
def txmirror():
    comparison=json.loads(Path('collected/formats.json').read_text())
    files=[(s,f) for s,r in sorted(comparison.items()) for f in r['pdfOnly']]
    docs={}
    def record(t):
        s,f=t
        u=f'https://capitol.texas.gov/tlodocs/{s}/senateamend/pdf/{f}.pdf'
        r=requests.get(u,timeout=14)
        if not r.content.startswith(b'%PDF'):raise ValueError('HTTP '+str(r.status_code))
        out=subprocess.run(['pdfinfo','-'],input=r.content,capture_output=True,timeout=20).stdout.decode('utf8','replace')
        title=next((clean(l[6:]) for l in out.splitlines() if l.startswith('Title:')),None)
        pages=next((clean(l[6:]) for l in out.splitlines() if l.startswith('Pages:')),None)
        docs[s+' '+f]=dict(url=r.url,sha=hashlib.sha256(r.content).hexdigest(),title=title,pages=pages,at=dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds'))
        time.sleep(.55)
    errors=batch(files,record,4)
    print('info',len(docs),len(errors),str(docs.get('88R HB00001A'))[:350])
    export('mirrors',dict(docs=docs,errors=errors))

if sys.argv[1]=='mirrors':
    Path('collected').mkdir(exist_ok=True)
    Path('collected/formats.json').write_text('{"86R":{"fetchedAtUtc":"2027-01-01T22:20:16+00:00","htmlCount":21875,"htmlOnly":[],"htmlSha256":"941cb3aa745daf4a6c9a530ddfe5f52489f7fe326659c9ba88e6631b1ed9b02c","pdfCount":21875,"pdfOnly":[],"pdfSha256":"ac87eaea24695cd2d688136a8ec31311d8835f0d705c0119fd1b5c6aa06d2d41"},"871":{"fetchedAtUtc":"2027-01-01T22:20:22+00:00","htmlCount":573,"htmlOnly":[],"htmlSha256":"7f470016925f56ef1941bba956f75e2cea25afeddbfc24121aa2806675e8d5ba","pdfCount":573,"pdfOnly":[],"pdfSha256":"73cceb9cc01128eea4cd539aafa5676616602c1277fdef97e039f6a3431e6092"},"872":{"fetchedAtUtc":"2027-01-01T22:20:28+00:00","htmlCount":973,"htmlOnly":[],"htmlSha256":"c6b33684e25f4cdf259a69dab40e4ba942e0d8a0e5a6f8b10bf64e223aadf54b","pdfCount":975,"pdfOnly":["HB00007A","HB00020A"],"pdfSha256":"de8e0eea882413282eeb0f0bbaa4b952dd96dca74a56b9f0508734c5e957d9da"},"873":{"fetchedAtUtc":"2027-01-01T22:20:34+00:00","htmlCount":1135,"htmlOnly":[],"htmlSha256":"116a53a4d059284ad5802ed02631ad8ec628858d7872992c9a85af8e1e9e7ec2","pdfCount":1136,"pdfOnly":["HB00025A"],"pdfSha256":"757cda57c7e52afd4110b296a1ce48ddaeca88ffd7b8bf56536ae05d0e7b8791"},"87R":{"fetchedAtUtc":"2027-01-01T22:21:10+00:00","htmlCount":19353,"htmlOnly":["HB00413I"],"htmlSha256":"36aba27f9882c10d7cdc337a2e363b54336803b5777c1168f513e4fb73a40748","pdfCount":19599,"pdfOnly":["HB00002A","HB00003A","HB00004A","HB00005A","HB00016A","HB00018A","HB00019A","HB00020A","HB00029A","HB00033A","HB00039A","HB00072A","HB00079A","HB00115A","HB00119A","HB00133A","HB00135A","HB00246A","HB00295A","HB00315A","HB00385A","HB00390A","HB00492A","HB00525A","HB00531A","HB00547A","HB00549A","HB00569A","HB00572A","HB00574A","HB00619A","HB00626A","HB00654A","HB00671A","HB00686A","HB00692A","HB00699A","HB00700A","HB00721A","HB00738A","HB00750A","HB00757A","HB00769A","HB00872A","HB00885A","HB00900A","HB00918A","HB00954A","HB00981A","HB00988A","HB00999A","HB01027A","HB01071A","HB01118A","HB01147A","HB01154A","HB01164A","HB01172A","HB01195A","HB01239A","HB01240A","HB01247A","HB01252A","HB01281A","HB01301A","HB01315A","HB01322A","HB01338A","HB01371A","HB01382A","HB01410A","HB01423A","HB01456A","HB01468A","HB01480A","HB01493A","HB01501A","HB01505A","HB01514A","HB01518A","HB01520A","HB01525A","HB01535A","HB01540A","HB01544A","HB01558A","HB01560A","HB01565A","HB01571A","HB01576A","HB01578A","HB01585A","HB01603A","HB01659A","HB01664A","HB01677A","HB01681A","HB01698A","HB01729A","HB01758A","HB01802A","HB01818A","HB01849A","HB01863A","HB01869A","HB01900A","HB01919A","HB01925A","HB01927A","HB01929A","HB01931A","HB01935A","HB01987A","HB02025A","HB02030A","HB02064A","HB02073A","HB02080A","HB02086A","HB02090A","HB02116A","HB02152A","HB02168A","HB02171A","HB02205A","HB02211A","HB02213A","HB02219A","HB02237A","HB02256A","HB02283A","HB02287A","HB02315A","HB02326A","HB02352A","HB02357A","HB02365A","HB02382A","HB02404A","HB02462A","HB02483A","HB02497A","HB02519A","HB02533A","HB02593A","HB02607A","HB02610A","HB02658A","HB02667A","HB02681A","HB02706A","HB02721A","HB02723A","HB02757A","HB02857A","HB02896A","HB02911A","HB02924A","HB03026A","HB03107A","HB03121A","HB03131A","HB03140A","HB03157A","HB03203A","HB03261A","HB03271A","HB03282A","HB03286A","HB03324A","HB03379A","HB03388A","HB03415A","HB03442A","HB03452A","HB03459A","HB03476A","HB03512A","HB03531A","HB03571A","HB03578A","HB03597A","HB03617A","HB03643A","HB03648A","HB03665A","HB03712A","HB03720A","HB03752A","HB03767A","HB03774A","HB03807A","HB03821A","HB03853A","HB03880A","HB03897A","HB03898A","HB03924A","HB03927A","HB03932A","HB03938A","HB03948A","HB03961A","HB03973A","HB03979A","HB04018A","HB04030A","HB04056A","HB04103A","HB04110A","HB04124A","HB04272A","HB04293A","HB04294A","HB04305A","HB04344A","HB04346A","HB04368A","HB04374A","HB04472A","HB04492A","HB04509A","HB04544A","HB04545A","HB04555A","HB04580A","HB04584A","HB04590A","HB04604A","HB04609A","HB04611A","HB04612A","HB04614A","HB04627A","HB04628A","HB04638A","HB04645A","HB04646A","HB04651A","HB04652A","HB04658A","HB04663A","HB04667A","HC00051A","HC00062A","HJ00004A","HJ00099A"],"pdfSha256":"0c34a5ef9e0ef466fcf2ba7890d751c3e615b0fff9850c4c209b3d03980d779e"},"881":{"fetchedAtUtc":"2027-01-01T22:21:45+00:00","htmlCount":180,"htmlOnly":[],"htmlSha256":"7875da8d6a70bf8835525bad7ba6754974c8fe2c6b7e042e06368239acffadf0","pdfCount":181,"pdfOnly":["HB00002A"],"pdfSha256":"69f30606fabbc4fc35eddf996bcf43462bfea47ddcb449935e6259a3da9ca20e"},"882":{"fetchedAtUtc":"2027-01-01T22:22:20+00:00","htmlCount":248,"htmlOnly":[],"htmlSha256":"22acef25548223161a89e6208e950cb0775c77477a7aa76fc7672ab58f22ff56","pdfCount":248,"pdfOnly":[],"pdfSha256":"dc2f0f14974c28075f4f6f0d14400f6608dcb10210e9968b482612bc80a9363c"},"883":{"fetchedAtUtc":"2027-01-01T22:22:54+00:00","htmlCount":909,"htmlOnly":[],"htmlSha256":"7e0d0de91d598a734db31a181e40c54864c6f9ac5802af0ecb549e67a0f14286","pdfCount":909,"pdfOnly":[],"pdfSha256":"98b6e015cbf44231879af8a2d8aeea8a5c362ee6e858a1b725b3eb25e43b970f"},"884":{"fetchedAtUtc":"2027-01-01T22:23:29+00:00","htmlCount":636,"htmlOnly":[],"htmlSha256":"19c29f60e09e2eb3bac1d0f87cc90d00bb1851e3b87ec1496a691df3ec52582e","pdfCount":636,"pdfOnly":[],"pdfSha256":"8133c87f84e0c09e610c1ece8884e43f3234684b98015ad3052bd54bfab38f0e"},"88R":{"fetchedAtUtc":"2027-01-01T22:24:08+00:00","htmlCount":23416,"htmlOnly":[],"htmlSha256":"a34b85d6d3f231f8d60c5575d068514e9b8edffd01b1a9502807f9e210d363cc","pdfCount":23639,"pdfOnly":["HB00001A","HB00003A","HB00004A","HB00005A","HB00006A","HB00007A","HB00008A","HB00009A","HB00012A","HB00017A","HB00018A","HB00019A","HB00030A","HB00033A","HB00044A","HB00054A","HB00055A","HB00059A","HB00090A","HB00100A","HB00108A","HB00114A","HB00207A","HB00282A","HB00357A","HB00409A","HB00420A","HB00422A","HB00456A","HB00471A","HB00473A","HB00527A","HB00587A","HB00591A","HB00621A","HB00679A","HB00681A","HB00697A","HB00711A","HB00718A","HB00730A","HB00784A","HB00800A","HB00852A","HB00890A","HB00915A","HB00916A","HB01009A","HB01034A","HB01058A","HB01087A","HB01105A","HB01181A","HB01182A","HB01195A","HB01211A","HB01217A","HB01228A","HB01243A","HB01263A","HB01277A","HB01287A","HB01315A","HB01361A","HB01393A","HB01416A","HB01442A","HB01500A","HB01515A","HB01527A","HB01540A","HB01558A","HB01575A","HB01588A","HB01590A","HB01595A","HB01605A","HB01613A","HB01620A","HB01649A","HB01666A","HB01699A","HB01706A","HB01707A","HB01710A","HB01712A","HB01759A","HB01771A","HB01833A","HB01883A","HB01900A","HB01998A","HB02026A","HB02071A","HB02121A","HB02127A","HB02129A","HB02138A","HB02190A","HB02194A","HB02209A","HB02217A","HB02230A","HB02263A","HB02308A","HB02323A","HB02354A","HB02416A","HB02454A","HB02484A","HB02488A","HB02545A","HB02555A","HB02559A","HB02620A","HB02660A","HB02706A","HB02719A","HB02727A","HB02729A","HB02777A","HB02779A","HB02800A","HB02815A","HB02847A","HB02879A","HB02899A","HB02920A","HB02929A","HB03009A","HB03033A","HB03058A","HB03059A","HB03099A","HB03104A","HB03161A","HB03265A","HB03273A","HB03286A","HB03287A","HB03297A","HB03310A","HB03323A","HB03359A","HB03372A","HB03414A","HB03424A","HB03440A","HB03447A","HB03452A","HB03453A","HB03456A","HB03461A","HB03462A","HB03466A","HB03474A","HB03506A","HB03536A","HB03550A","HB03553A","HB03579A","HB03647A","HB03672A","HB03697A","HB03699A","HB03727A","HB03765A","HB03810A","HB03837A","HB03899A","HB03908A","HB03928A","HB04018A","HB04034A","HB04041A","HB04087A","HB04123A","HB04169A","HB04183A","HB04227A","HB04256A","HB04363A","HB04390A","HB04421A","HB04443A","HB04500A","HB04504A","HB04510A","HB04550A","HB04595A","HB04611A","HB04628A","HB04635A","HB04696A","HB04704A","HB04758A","HB04759A","HB04797A","HB04843A","HB04885A","HB04888A","HB04990A","HB05010A","HB05012A","HB05066A","HB05105A","HB05135A","HB05174A","HB05180A","HB05183A","HB05214A","HB05303A","HB05311A","HB05336A","HB05344A","HB05372A","HB05373A","HB05376A","HB05398A","HB05405A","HJ00002A","HJ00003A","HJ00125A"],"pdfSha256":"d13f6b660eed09b05b4a0914bc518a6269ae3de160fca1dcf2a24f1d22c4932c"},"891":{"fetchedAtUtc":"2027-01-01T22:24:14+00:00","htmlCount":728,"htmlOnly":[],"htmlSha256":"5b54081a5e8bd569d80a76e12f9e0329ef057ade400f721b628fed2acc5cb490","pdfCount":728,"pdfOnly":[],"pdfSha256":"3106e07ad174f67e5ea0c3940f638a59aacea3994196734d6204d049a9c3ae23"},"892":{"fetchedAtUtc":"2027-01-01T22:24:20+00:00","htmlCount":1080,"htmlOnly":[],"htmlSha256":"e86e89e6d05ca2170313c82981cdc6941f46085e4751bb5b5a1a35fa0cb64613","pdfCount":1085,"pdfOnly":["HB00001A","HB00008A","HB00015A","HB00020A","HB00027A"],"pdfSha256":"523282c9040ac5685dba73c0d9ce11442a17510de022ccdb6b29ee27644c3129"},"89R":{"fetchedAtUtc":"2027-01-01T22:25:02+00:00","htmlCount":21871,"htmlOnly":[],"htmlSha256":"821ea5ad005f81da4e55de51f0e0779afc5943f80dd1b1684e316875c7fee358","pdfCount":22069,"pdfOnly":["HB00002A","HB00004A","HB00006A","HB00009A","HB00012A","HB00014A","HB00018A","HB00020A","HB00024A","HB00026A","HB00027A","HB00029A","HB00033A","HB00034A","HB00035A","HB00039A","HB00040A","HB00042A","HB00043A","HB00045A","HB00046A","HB00100A","HB00103A","HB00107A","HB00109A","HB00114A","HB00117A","HB00119A","HB00120A","HB00121A","HB00126A","HB00127A","HB00130A","HB00138A","HB00140A","HB00142A","HB00143A","HB00144A","HB00145A","HB00148A","HB00149A","HB00150A","HB00163A","HB00171A","HB00216A","HB00223A","HB00252A","HB00300A","HB00346A","HB00449A","HB00451A","HB00493A","HB00500A","HB00521A","HB00549A","HB00581A","HB00647A","HB00700A","HB00705A","HB00718A","HB00762A","HB00783A","HB00851A","HB01056A","HB01130A","HB01178A","HB01211A","HB01234A","HB01237A","HB01240A","HB01318A","HB01397A","HB01500A","HB01522A","HB01545A","HB01584A","HB01690A","HB01973A","HB02011A","HB02017A","HB02038A","HB02067A","HB02080A","HB02221A","HB02240A","HB02243A","HB02313A","HB02427A","HB02495A","HB02512A","HB02516A","HB02525A","HB02637A","HB02688A","HB02712A","HB02731A","HB02733A","HB02775A","HB02802A","HB02818A","HB02844A","HB02851A","HB02853A","HB02854A","HB02885A","HB02894A","HB02963A","HB02970A","HB02974A","HB03000A","HB03016A","HB03071A","HB03073A","HB03126A","HB03133A","HB03153A","HB03228A","HB03233A","HB03250A","HB03307A","HB03333A","HB03348A","HB03372A","HB03463A","HB03464A","HB03486A","HB03487A","HB03512A","HB03556A","HB03595A","HB03619A","HB03642A","HB03689A","HB03697A","HB03711A","HB03783A","HB03809A","HB03824A","HB03848A","HB03866A","HB03909A","HB03963A","HB03966A","HB04081A","HB04112A","HB04144A","HB04187A","HB04211A","HB04226A","HB04233A","HB04236A","HB04238A","HB04263A","HB04264A","HB04273A","HB04310A","HB04341A","HB04344A","HB04384A","HB04386A","HB04464A","HB04486A","HB04488A","HB04520A","HB04530A","HB04623A","HB04638A","HB04690A","HB04749A","HB04751A","HB04783A","HB04850A","HB04903A","HB05033A","HB05081A","HB05138A","HB05154A","HB05246A","HB05247A","HB05323A","HB05331A","HB05509A","HB05560A","HB05616A","HB05624A","HB05646A","HB05658A","HB05659A","HB05666A","HB05671A","HB05677A","HB05680A","HB05682A","HB05696A","HC00009A","HC00084A","HJ00001A","HJ00007A"],"pdfSha256":"9334dc1551dec022a52cd38e72daf9d6a63799d13885910455be39d69505d3c6"},"90R":{"fetchedAtUtc":"2027-01-01T22:25:39+00:00","htmlCount":2293,"htmlOnly":[],"htmlSha256":"3c6d26b6889164c8acf476e2ed4ac2db26d0ced49befec264f3e3f2cd4f17426","pdfCount":2293,"pdfOnly":[],"pdfSha256":"493bc81076b45c22fe7b838bf9c1c4c0baf76a66261fdb645f5969b65aa27ea1"}}')
    txmirror()
def covers():
    import ftplib
    data={}
    for sess,number in [('88R',1),('89R',500),('87R',2)]:
        lo=number//100*100
        filename=f'HB{number:05}A'
        path=f'bills/{sess}/billtext/pdf/house_bills/HB{max(lo,1):05}_HB{lo+99:05}/{filename}.pdf'
        with ftplib.FTP('ftp.legis.state.tx.us',timeout=42) as ftp:
            ftp.login()
            chunks=[]
            ftp.retrbinary('RETR '+path,chunks.append)
            raw=b''.join(chunks)
        info=subprocess.run(['pdfinfo','-'],input=raw,capture_output=True,timeout=20).stdout.decode('utf8','replace')
        title=next((clean(l[6:]) for l in info.splitlines() if l.startswith('Title:')),None)
        pages=[]
        for n in [1,2,3]:
            image=subprocess.run(['pdftoppm','-f',str(n),'-l',str(n),'-r','145','-singlefile','-gray','-'],input=raw,capture_output=True,timeout=23).stdout
            words=subprocess.run(['tesseract','stdin','stdout'],input=image,capture_output=True,timeout=30).stdout.decode('utf8','replace')
            pages.append(clean(words)[:700])
        data[sess+' '+filename]=dict(at=dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds'),sha=hashlib.sha256(raw).hexdigest(),url='ftp://ftp.legis.state.tx.us/'+path,title=title,pages=pages)
    export('covers',data)
if sys.argv[1]=='covers':covers()
