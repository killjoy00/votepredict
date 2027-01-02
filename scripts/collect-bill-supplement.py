"""Acquire public government sources for review-mn-supplement.py and review-texas-language.py.

Run from the repository root. Keep the baseline minutes and summary extracts
in collected/ for review. Files are review inputs only. A new fetch changes clocks and
digests. Inspect all errors and holds before updating an evidence snapshot.
"""

import requests, re, json, time, hashlib, gzip, base64, datetime as dt
from urllib.parse import urljoin
from bs4 import BeautifulSoup
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import subprocess, threading
from urllib.parse import urlsplit
from collections import Counter


def clean(s):
    return " ".join(s.split())


def export(label, data):
    raw = json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()
    print("review", label, len(raw), hashlib.sha256(raw).hexdigest())
    (Path("collected") / (label + ".json")).write_bytes(raw)


base = "https://www.mnsenate.gov"
target = json.load(open("data/evidence/closeout/coverage.json"))["coverage"]
missing = {
    ls: sorted(
        set.intersection(*(set(d[k]["unverified"]) for k in ("fiscal_note", "house_summary", "house_testimony")))
    )
    for ls, d in target.items()
}
origins = {
    "www.revisor.mn.gov",
    "www.mnsenate.gov",
    "assets.mnsenate.gov",
    "www.senate.mn",
    "assets.senate.mn",
    "www.house.mn.gov",
}
lock = threading.Lock()
timers = {}


def get(url):
    for _ in range(4):
        p = urlsplit(url)
        if p.scheme != "https" or p.netloc not in origins:
            raise ValueError("origin")
        with lock:
            t = max(timers.get(p.hostname, 0) + 0.24, time.monotonic())
            timers[p.hostname] = t
        time.sleep(max(0, t - time.monotonic()))
        r = requests.get(
            url,
            headers={
                "User-Agent": "VotePredict/2.0 public legislative evidence (+https://github.com/killjoy00/votepredict)"
            },
            timeout=23,
            allow_redirects=False,
        )
        if r.is_redirect:
            url = urljoin(url, r.headers["Location"])
            continue
        if r.status_code != 200:
            raise ValueError("HTTP " + str(r.status_code))
        if len(r.content) > 40_000_000:
            raise ValueError("large")
        return (
            dict(
                url=url,
                sha=hashlib.sha256(r.content).hexdigest(),
                at=dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
            ),
            r.content,
        )
    raise ValueError("redirect")


def batch(rows, callback, workers=4):
    errors = {}

    def handle(i):
        try:
            callback(i)
        except Exception as exc:
            errors[str(i)] = str(exc)[:32] if type(exc) == ValueError else type(exc).__name__

    with ThreadPoolExecutor(workers) as pool:
        list(pool.map(handle, rows))
    print("pass", callback.__name__, len(rows), len(errors), Counter(errors.values()).most_common(6))
    return errors


def revisor():
    data = {}

    def original(args):
        session, bill = args
        year = int(session[:4])
        ls = 92 + (year - 2021) // 2
        url = f"https://www.revisor.mn.gov/bills/{ls}/{year}/0/{bill[:2]}/{bill[2:]}/versions/0/"
        doc, b = get(url)
        soup = BeautifulSoup(b, "html.parser")
        title = clean(soup.title.get_text(" "))
        text = clean(soup.get_text(" "))
        match = re.search(
            r"(?:A bill for an act|A Senate resolution|A resolution|A House resolution)\b", text, re.I
        )
        if not match:
            print("No printed title", session, bill, title[:60])
        doc["title"] = title
        doc["header"] = text[match.start() :][:420] if match else text[-350:]
        data[session + " " + bill] = doc

    errors = batch([(ls, b) for ls, items in missing.items() for b in items], original)
    export("rvtext", dict(data=data, errors=errors))


def titles():
    import importlib

    t = importlib.import_module("collect-texas-stage1-prefiles-and-members")
    old = {b["billIdentifier"] for b in json.load(open("data/texas/90r-prefiles-20261225.json"))["bills"]}
    doc = t.collect_90r_prefiles()
    doc["bills"] = [b for b in doc["bills"] if b["billIdentifier"] not in old]
    print("additional prefiles", len(doc["bills"]), doc["summary"]["totalBills"])
    export("txfiled", doc)


def tlo():
    import importlib

    t = importlib.import_module("collect-texas-stage1-historical-bill-texts")
    path = Path("data/texas")
    expected = {}
    for f in sorted((path / "bill-texts").glob("*.json.gz")):
        for row in json.load(gzip.open(f))["records"]:
            expected.setdefault(row["session"], set()).add(row["sourceUrl"].rsplit("/", 1)[-1])
    stats = {}
    for sess, files in sorted(expected.items()):
        try:
            observed = {f.rsplit("/", 1)[-1] for f in t.list_ftp_session(sess)}
            print("public index", sess, len(observed), len(files), len(observed - files), len(files - observed))
            stats[sess] = dict(
                published=len(observed),
                captured=len(files),
                missing=sorted(observed - files),
                extra=sorted(files - observed),
                source="ftp://ftp.legis.state.tx.us/bills/" + sess + "/billtext/html/",
                fetchedAtUtc=dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                listingSha256=hashlib.sha256("\n".join(sorted(observed)).encode()).hexdigest(),
            )
        except Exception as e:
            print("index unavailable", sess, type(e).__name__)
    export("txlisting", stats)


def txnew():
    import importlib

    t = importlib.import_module("collect-texas-stage1-bill-texts")
    old = {
        d["url"].split("/")[-1]
        for d in json.load(gzip.open("data/texas/90r-bill-texts-20261225.json.gz"))["bills"]
    }
    new = sorted(f for f in t.list_all_90r_billtext_paths() if f.split("/")[-1] not in old)
    assert 0 < len(new) < 200
    files, errors = t.download_ftp_files(new, workers=3)
    print("additional text", len(new), len(files), len(errors))
    docs = {}
    for path, raw in files.items():
        bill, kind, number, stage = t.parse_bill_code_from_filename(path)
        u = "https://capitol.texas.gov/tlodocs/90R/billtext/html/" + Path(path).name
        docs[bill.replace(" ", "")] = dict(
            sourceUrl=u,
            sourceSha256=hashlib.sha256(raw).hexdigest(),
            sourceBytes=len(raw),
            ftpPath=path,
            stageCode=stage,
            text=t.html_to_clean_text(raw),
            fetchedAtUtc=dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        )
    export("txnew", docs)


def calendar(recheck=False):
    archive = {}
    index, body = get(base + "/api/schedule/allDates")
    dates = sorted(
        set(
            r["hearing_start"].replace("-", "")
            for r in json.loads(body)["events"]
            if "2021-01-01" <= r["hearing_start"] <= "2026-12-31"
        )
    )

    def day(date):
        page, raw = get(base + "/api/schedule/daily?date=" + date)
        links = []
        for event in json.loads(raw).get("events") or []:
            if event.get("show_public") in [0, "0", "N"]:
                continue
            for item in event.get("agenda") or []:
                if item.get("show_public") in [0, "0", "N"]:
                    continue
                bill = str(item.get("bill_type") or "").replace(".", "") + str(
                    item.get("bill_number") or ""
                ).lstrip("0")
                for f in item.get("files") or []:
                    path = f.get("file_path") or ""
                    if (
                        not path
                        or not re.match(r"^/committees/202[135]-202[246]/", path)
                        or f.get("show_public") not in [1, "1", "Y"]
                    ):
                        continue
                    label = path.split("/")[-1] + " " + str(f.get("filename") or "")
                    primary = re.search(
                        r"fisc[. _-]*(?:al)?[ _-]*(?:note|impact)|(?:^|[^a-z])fn(?:$|[^a-z])|completed[ _-]*fn",
                        label,
                        re.I,
                    )
                    if recheck:
                        if date != "20260518" and primary:
                            continue
                        if not (
                            primary
                            or re.search(
                                r"fisc|(?:^|[^a-z])fn|[0-9]fn|f[._ -]+n[._ -]|fnot|budget[ _-]*note|consolidated",
                                label,
                                re.I,
                            )
                        ):
                            continue
                    elif not primary:
                        continue
                    href = requests.utils.requote_uri("https://assets.mnsenate.gov" + path)
                    links.append([href, bill, label[:180]])
        if links:
            archive[date] = dict(**page, links=links)

    errors = batch(dates, day, 5)
    urls = sorted({link[0] for d in archive.values() for link in d["links"]})
    print("calendar", len(dates), len(archive), len(urls))
    docs = {}

    def pdf(url):
        doc, raw = get(url)
        if not raw.startswith(b"%PDF"):
            raise ValueError("not PDF")
        words = subprocess.run(
            ["pdftotext", "-f", "1", "-l", "1", "-", "-"], input=raw, capture_output=True, timeout=12
        )
        doc["header"] = clean(words.stdout.decode("utf8", "replace"))[:490]
        if "nonpublic" in doc["header"].lower():
            raise ValueError("excluded")
        docs[url] = doc

    failures = batch(urls, pdf)
    export(
        "senmore" if recheck else "senfiscal",
        dict(index=index, dates=len(dates), errors=errors, archive=archive, docs=docs, failures=failures),
    )


def counsel_docs():
    from urllib.parse import quote

    pack = json.load(open("data/evidence/closeout/bills.json"))
    scope = {
        (r["sessionSlug"], r["billIdentifier"])
        for r in json.loads(gzip.decompress(base64.b64decode(pack["gzipBase64"])))
    }
    scope.update((s, b) for s, bs in missing.items() for b in bs)
    index = {}
    files = {}
    for y in range(2021, 2027):
        meta, b = get(base + "/api/billsummary/bill/" + str(y) + "/0")
        index[str(y)] = meta
        for r in json.loads(b)["summaries"]:
            typ = r["bill_type"].replace(".", "")
            n = int(r["bill_number"])
            bill = typ + str(n)
            year = y - (1 - y % 2)
            session = f"{year}-{year+1}"
            if (
                (session, bill) not in scope
                or r["make_public"] != "Y"
                or r["ss_number"] != 0
                or r["ss_year"] != y
                or r["ls_year"] != 92 + (year - 2021) // 2
            ):
                continue
            u = f"https://assets.mnsenate.gov/summ/bill/{y}/0/{bill}/" + quote(r["upload_name"], safe="")
            files[u] = r
    docs = {}

    def scan(u):
        meta, raw = get(u)
        if not raw.startswith(b"%PDF"):
            raise ValueError("not PDF")
        words = subprocess.run(
            ["pdftotext", "-f", "1", "-l", "1", "-", "-"], input=raw, capture_output=True, timeout=12
        )
        docs[u] = dict(**meta, header=clean(words.stdout.decode("utf8", "replace"))[:650], row=files[u])

    errors = batch(sorted(files), scan, 5)
    export("coundocs", dict(index=index, docs=docs, errors=errors))


def rerun():
    extras = {}
    for bill in ["HF475", "SR33"]:
        doc, raw = get(f"https://www.revisor.mn.gov/bills/94/2025/0/{bill[:2]}/{bill[2:]}/versions/0/")
        s = BeautifulSoup(raw, "html.parser")
        extras[bill] = dict(**doc, body=clean(s.get_text(" ")), title=clean(s.title.get_text(" ")))
    export("exceptions", extras)


def pdfcheck():
    import ftplib

    results = {}
    for session, bill, prefix in [
        ("873", "SB56", "SB00056"),
        ("873", "SJR13", "SJ00013"),
        ("891", "SB18", "SB00018"),
    ]:
        d = {}
        results[session + " " + bill] = d
        path = "senate_joint_resolutions" if prefix.startswith("SJ") else "senate_bills"
        try:
            with ftplib.FTP("ftp.legis.state.tx.us", timeout=20) as ftp:
                ftp.login()
                u = f"bills/{session}/billtext/pdf/{path}"
                files = []
                for sub in ftp.nlst(u):
                    files.extend([sub] if sub.lower().endswith(".pdf") else ftp.nlst(sub))
                d["listing"] = dict(
                    url="ftp://ftp.legis.state.tx.us/" + u,
                    count=len(files),
                    sha=hashlib.sha256("\n".join(sorted(files)).encode()).hexdigest(),
                    at=dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                )
                d["matching"] = [f for f in files if Path(f).name.startswith(prefix)]
        except Exception as ex:
            d["listingError"] = str(ex)[:70]
        for u in [
            f"https://capitol.texas.gov/BillLookup/Text.aspx?LegSess={session}&Bill={bill}",
            f"https://capitol.texas.gov/tlodocs/{session}/billtext/pdf/{prefix}I.pdf",
        ]:
            try:
                r = requests.get(u, timeout=15)
                meta = dict(
                    url=r.url,
                    sha=hashlib.sha256(r.content).hexdigest(),
                    at=dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                    status=r.status_code,
                )
                if r.content.startswith(b"%PDF"):
                    meta["text"] = subprocess.run(
                        ["pdftotext", "-", "-"], input=r.content, capture_output=True, timeout=12
                    ).stdout.decode("utf8", "replace")
                else:
                    s = BeautifulSoup(r.content, "html.parser")
                    meta["body"] = clean(s.get_text(" "))[-1700:]
                    meta["links"] = [a["href"] for a in s.select("a[href]") if "billtext" in a["href"].lower()]
                d[u] = meta
            except Exception as e:
                d[u] = type(e).__name__
        print("info", session, bill, str(d)[:330])
    export("pdfcheck", results)


def formats():
    import ftplib

    stats = {}
    for sess in ["86R", "871", "872", "873", "87R", "881", "882", "883", "884", "88R", "891", "892", "89R", "90R"]:
        try:
            with ftplib.FTP("ftp.legis.state.tx.us", timeout=30) as ftp:
                ftp.login()

                def names(fmt):
                    suffix = ".pdf" if fmt == "pdf" else ".htm"
                    root = "bills/" + sess + "/billtext/" + fmt
                    files = []
                    for ch in ftp.nlst(root):
                        if ch.lower().endswith(suffix):
                            files.append(ch)
                        else:
                            for d in ftp.nlst(ch):
                                if d.lower().endswith(suffix):
                                    files.append(d)
                                else:
                                    files.extend(f for f in ftp.nlst(d) if f.lower().endswith(suffix))
                    return {Path(f).stem for f in files}

                pdf = names("pdf")
                htm = names("html")
                print("info", sess, len(pdf), len(htm), len(pdf - htm), len(htm - pdf))
                stats[sess] = {
                    "pdfCount": len(pdf),
                    "htmlCount": len(htm),
                    "pdfOnly": sorted(pdf - htm),
                    "htmlOnly": sorted(htm - pdf),
                    "htmlSha256": hashlib.sha256("\n".join(n + ".htm" for n in sorted(htm)).encode()).hexdigest(),
                    "pdfSha256": hashlib.sha256("\n".join(n + ".pdf" for n in sorted(pdf)).encode()).hexdigest(),
                    "fetchedAtUtc": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                }
        except Exception as ex:
            print("error", sess, str(ex)[:80])
    export("formats", stats)


def extra_minutes():
    data = {}
    for u in ["92009/89349", "92029/89236", "93004/90409", "94024/101404", "92007/88875"]:
        doc, b = get("https://www.house.mn.gov/Committees/minutes/" + u)
        s = BeautifulSoup(b, "html.parser")
        doc["links"] = [
            [urljoin(doc["url"], a["href"]), clean(a.get_text(" "))]
            for a in s.select("a[href]")
            if re.search("testim|testif", a.get_text(" "), re.I)
        ]
        text = clean(s.get_text(" "))
        m = re.search("following submitted written testimonies on HF3136", text, re.I) or re.search(
            "Keith Aune", text
        )
        if m:
            doc["text"] = text[m.start() - 350 : m.end() + 430]
        data[u] = doc
    export("extra_minutes", data)


def submissions():
    origins.add("www.house.leg.state.mn.us")
    output = {}
    extra = json.loads(Path("collected/extra_minutes.json").read_text())

    def paper(pair):
        url, label = pair
        doc, b = get(url)
        if not b.startswith(b"%PDF"):
            raise ValueError("non-PDF")
        # Record only explicit identifiers on page one, never personal contact details.
        words = subprocess.run(
            ["pdftotext", "-f", "1", "-l", "1", "-", "-"], input=b, capture_output=True, timeout=12
        )
        text = clean(words.stdout.decode("utf8", "replace"))
        ids = re.findall(r"\b(House File|Senate File|[HS]\.?\s*F\.?)\s*(?:No\.?\s*)?(\d+)\b", text, re.I)
        output[url] = dict(**doc, ids=ids, label=label, len=len(text))

    errors = batch([l for d in extra.values() for l in d["links"] if re.search("519|2442|3136|2680", l[1])], paper)
    export("submissions", dict(data=output, errors=errors))


def lbo_files():
    origins.update({"www.lbo.mn.gov", "lbo.mn.gov"})
    pages = {}
    docs = {}
    for session in target:
        url = f"https://www.lbo.mn.gov/fn/revisedfiscalnotes{session}.html"
        try:
            doc, b = get(url)
            s = BeautifulSoup(b, "html.parser")
            links = []
            for a in s.select("a[href]"):
                u = urljoin(doc["url"], a["href"])
                title = clean(a.get_text(" "))
                if re.match(r"^[HS]F\s*\d+", title, re.I) and urlsplit(u).hostname in {
                    "www.lbo.mn.gov",
                    "lbo.mn.gov",
                }:
                    links.append([u, title])
            print(
                "info",
                session,
                len(links),
                links[:1],
                [
                    (a["href"], clean(a.get_text(" "))[:36])
                    for a in s.select("a[href]")
                    if "revisedfiscal" in a["href"].lower()
                ][:5],
            )
            pages[session] = dict(**doc, links=links)
        except Exception as e:
            print("error", session, str(e)[:60])

    def check(u):
        doc, b = get(u)
        if not b.startswith(b"%PDF"):
            raise ValueError("non-PDF")
        words = subprocess.run(
            ["pdftotext", "-f", "1", "-l", "1", "-", "-"], input=b, capture_output=True, timeout=12
        )
        header = clean(words.stdout.decode("utf8", "replace"))[:490]
        if "nonpublic" in header.lower():
            raise ValueError("excluded")
        docs[u] = dict(**doc, header=header)

    errors = batch(sorted({u for s in pages.values() for u, label in s["links"]}), check)
    export("lbo_files", dict(archive=pages, docs=docs, errors=errors))


def txpdfs(group):
    import ftplib

    comparison = json.loads(Path("collected/formats.json").read_text())
    docs = {}
    files = [
        (s, f)
        for s, r in sorted(comparison.items())
        if (s == group or (group == "special" and s[-1] != "R"))
        for f in r["pdfOnly"]
    ]

    def paper(pair):
        s, f = pair
        assert re.fullmatch(r"H[BJC][0-9]{5}A", f)
        prefix = f[:2]
        first = int(f[2:7]) // 100 * 100
        ch = {"HB": "house_bills", "HC": "house_concurrent_resolutions", "HJ": "house_joint_resolutions"}[prefix]
        path = f"bills/{s}/billtext/pdf/{ch}/{prefix}{max(first,1):05}_{prefix}{first+99:05}/{f}.pdf"
        url = f"https://capitol.texas.gov/tlodocs/{s}/billtext/pdf/{f}.pdf"
        with ftplib.FTP("ftp.legis.state.tx.us", timeout=28) as ftp:
            ftp.login()
            chunks = []
            ftp.retrbinary("RETR " + path, chunks.append)
            raw = b"".join(chunks)
            via = "ftp://ftp.legis.state.tx.us/" + path
        if not raw.startswith(b"%PDF"):
            raise ValueError("non-PDF")
        result = subprocess.run(["pdftotext", "-", "-"], input=raw, capture_output=True, timeout=40)
        if result.returncode:
            raise ValueError("PDF read")
        text = "\n".join(clean(l) for l in result.stdout.decode("utf8", "replace").splitlines() if clean(l))
        docs[s + " " + f] = dict(
            url=url,
            via=via,
            at=dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
            sha=hashlib.sha256(raw).hexdigest(),
            size=len(raw),
            text=text,
        )
        time.sleep(0.4)

    errors = batch(files, paper, 3)
    print(
        "info",
        group,
        len(files),
        len(docs),
        len(errors),
        sum(1 for d in docs.values() if not d["text"]),
        sum(len(d["text"]) for d in docs.values()),
    )
    export("amend" + group, dict(docs=docs, errors=errors))


def lbo_early():
    origins.update({"www.lbo.mn.gov", "lbo.mn.gov"})
    meta, raw = get("https://www.lbo.mn.gov/fn/revisedfiscalnotes2021-2022.html")
    pack = json.load(open("data/evidence/closeout/bills.json"))
    ids = {
        r["billIdentifier"]
        for r in json.loads(gzip.decompress(base64.b64decode(pack["gzipBase64"])))
        if r["sessionSlug"] == "2021-2022"
    } | set(missing["2021-2022"])
    s = BeautifulSoup(raw, "html.parser")
    candidates = {}
    for a in s.select("a[href]"):
        u = urljoin(meta["url"], a["href"])
        title = clean(a.get_text(" "))
        m = re.match(r"^([HS]F\d+)", title)
        if not m or m[1] not in ids or "/fn/revisednotes/" not in u.lower():
            continue
        candidates[u] = title
    docs = {}

    def check(u):
        doc, b = get(u)
        if not b.startswith(b"%PDF"):
            raise ValueError("non-PDF")
        words = subprocess.run(
            ["pdftotext", "-f", "1", "-l", "1", "-", "-"], input=b, capture_output=True, timeout=12
        )
        text = clean(words.stdout.decode("utf8", "replace"))[:640]
        if "nonpublic" in text.lower():
            raise ValueError("excluded")
        docs[u] = dict(**doc, header=text)

    errors = batch(candidates, check, 3)
    export("lbo_early", dict(index=meta, docs=docs, errors=errors))


def txmirror():
    comparison = json.loads(Path("collected/formats.json").read_text())
    files = [(s, f) for s, r in sorted(comparison.items()) for f in r["pdfOnly"]]
    docs = {}

    def record(t):
        s, f = t
        u = f"https://capitol.texas.gov/tlodocs/{s}/senateamend/pdf/{f}.pdf"
        r = requests.get(u, timeout=14)
        if not r.content.startswith(b"%PDF"):
            raise ValueError("HTTP " + str(r.status_code))
        out = subprocess.run(["pdfinfo", "-"], input=r.content, capture_output=True, timeout=20).stdout.decode(
            "utf8", "replace"
        )
        title = next((clean(l[6:]) for l in out.splitlines() if l.startswith("Title:")), None)
        pages = next((clean(l[6:]) for l in out.splitlines() if l.startswith("Pages:")), None)
        docs[s + " " + f] = dict(
            url=r.url,
            sha=hashlib.sha256(r.content).hexdigest(),
            title=title,
            pages=pages,
            at=dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        )
        time.sleep(0.55)

    errors = batch(files, record, 4)
    print("info", len(docs), len(errors), str(docs.get("88R HB00001A"))[:350])
    export("mirrors", dict(docs=docs, errors=errors))


def covers():
    import ftplib

    data = {}
    for sess, number in [("88R", 1), ("89R", 500), ("87R", 2)]:
        lo = number // 100 * 100
        filename = f"HB{number:05}A"
        path = f"bills/{sess}/billtext/pdf/house_bills/HB{max(lo,1):05}_HB{lo+99:05}/{filename}.pdf"
        with ftplib.FTP("ftp.legis.state.tx.us", timeout=42) as ftp:
            ftp.login()
            chunks = []
            ftp.retrbinary("RETR " + path, chunks.append)
            raw = b"".join(chunks)
        info = subprocess.run(["pdfinfo", "-"], input=raw, capture_output=True, timeout=20).stdout.decode(
            "utf8", "replace"
        )
        title = next((clean(l[6:]) for l in info.splitlines() if l.startswith("Title:")), None)
        pages = []
        for n in [1, 2, 3]:
            image = subprocess.run(
                ["pdftoppm", "-f", str(n), "-l", str(n), "-r", "145", "-singlefile", "-gray", "-"],
                input=raw,
                capture_output=True,
                timeout=23,
            ).stdout
            words = subprocess.run(
                ["tesseract", "stdin", "stdout"], input=image, capture_output=True, timeout=30
            ).stdout.decode("utf8", "replace")
            pages.append(clean(words)[:700])
        data[sess + " " + filename] = dict(
            at=dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
            sha=hashlib.sha256(raw).hexdigest(),
            url="ftp://ftp.legis.state.tx.us/" + path,
            title=title,
            pages=pages,
        )
    export("covers", data)


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("state", choices=["mn", "tx"])
    state = parser.parse_args().state
    Path("collected").mkdir(exist_ok=True)
    if state == "mn":
        revisor()
        rerun()
        counsel_docs()
        calendar()
        calendar(True)
        lbo_files()
        lbo_early()
        extra_minutes()
        submissions()
    else:
        txnew()
        titles()
        tlo()
        pdfcheck()
        formats()
        for group in ("87R", "88R", "89R", "special"):
            txpdfs(group)
        txmirror()
        covers()
