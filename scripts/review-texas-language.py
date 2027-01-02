"""Reconcile TLO files, the historical bill ledger and the 90R filing reports.

Run after collect-bill-supplement.py from the repository root. No DB access.
The original manifests, canonical import and stage2_receipts remain frozen.
"""

import gzip
import hashlib
import importlib
import json
import re
import sys
from pathlib import Path

source = Path(sys.argv[1] if len(sys.argv) > 1 else "collected")
root = Path("data/texas")
dest = Path("data/evidence/closeout")


def read(path):
    with (gzip.open if path.suffix == ".gz" else open)(path, "rt") as f:
        return json.load(f)


def save(name, data):
    (dest / name).write_text(json.dumps(data, ensure_ascii=False, sort_keys=True, indent=2) + "\n")


def canonical(bill):
    return re.sub(r"^([HS][CJ])(?=\d)", r"\1R", bill.replace(" ", ""))


def digest(names):
    return hashlib.sha256("\n".join(sorted(names)).encode()).hexdigest()


def check(row):
    assert row["text"].strip() and row["wordCount"] == len(row["text"].split())
    assert row["charCount"] == len(row["text"])
    assert not re.search(r"Page Not Found|Access Denied|Server Error", row["text"][:150], re.I)
    assert re.fullmatch("[a-f0-9]{64}", row.get("sourceSha256") or row["rawSha256"])


old = {r["billIdentifier"] for r in read(root / "90r-prefiles-20261225.json")["bills"]}
prefiles = read(root / "90r-bill-texts-20261225.json.gz")["bills"]
assert {canonical(r["billId"]) for r in prefiles} == old and len(prefiles) == len(old)
for r in prefiles:
    check(r)
filed = read(source / "txfiled.json")
reports = {r["key"]: r for r in filed["sources"]}
texts = read(source / "txnew.json")
assert {b["billIdentifier"] for b in filed["bills"]} == set(texts)
assert len(old) + len(texts) == filed["summary"]["totalBills"] and not (old & set(texts))
supplement = []
for bill in sorted(filed["bills"], key=lambda b: b["billIdentifier"]):
    code = bill["billIdentifier"]
    original = texts[code]
    report = reports[bill["chamber"] + "_filed"]
    assert original["stageCode"] == "I"
    assert original["text"].startswith("90(R) " + bill["displayIdentifier"] + " - Introduced version - Bill Text")
    assert bill["displayIdentifier"].replace(" ", "") == code
    assert original["sourceUrl"].endswith("/" + Path(original["ftpPath"]).name)
    assert bill["filedDate"] < report["fetchedAtUtc"][:10]
    assert original["sourceBytes"] > 0 and len(original["text"]) > 120
    supplement.append(dict(filing=bill, **original))
save("texas-prefiles.json", dict(sources=filed["sources"], bills=supplement))
listings = read(source / "txlisting.json")
manifest = read(root / "historical-bill-texts-manifest-86r-89r-20261230.json")
versions = set()
names = {}
for shard in manifest["shards"]:
    path = Path(shard["path"])
    assert hashlib.sha256(path.read_bytes()).hexdigest() == shard["sha256"]
    records = read(path)["records"]
    assert len(records) == shard["recordCount"]
    for r in records:
        check(r)
        key = r["session"], canonical(r["billIdentifier"]), r["versionCode"]
        assert key not in versions
        versions.add(key)
        names.setdefault(r["session"], set()).add(Path(r["sourceUrl"]).name)
assert set(names) == set(listings)
for session, files in names.items():
    assert listings[session]["listingSha256"] == digest(files)
    assert not listings[session]["missing"] and not listings[session]["extra"]
assert sum(map(len, names.values())) == len(versions)
captured = {(s, b) for s, b, v in versions}
history = {
    (r["session"], r["billCode"]) for r in read(root / "bill-histories-index-86r-89r-20261225.json.gz")["bills"]
}
voted = importlib.import_module("collect-texas-stage1-historical-bill-texts").load_voted_bills(Path("."))
committee = {
    (r["session"], canonical(r["billIdentifier"]))
    for r in read(root / "senate-committee-votes-87r-89r-20261230.json.gz")["records"]
}
assert not committee - captured
holds = read(source / "pdfcheck.json")
assert set(holds) == {" ".join(k) for k in history - captured}
for key, d in holds.items():
    assert not d["matching"] and d["listing"]["count"] > 0
    for url, meta in d.items():
        if not url.startswith("https:"):
            continue
        if url.endswith(".pdf"):
            assert meta["status"] == 404
        else:
            assert meta["status"] == 200 and not meta["links"]
        body = meta.pop("body", "")
        message = re.search(r"Text is not yet available for [A-Z]+ \d+\.", body)
        meta["notice"] = message[0] if message else None
print(
    "historical versions, bills, histories with text, voted without text",
    len(versions),
    len(captured),
    len(history & captured),
    sorted(voted - captured),
)
print("prefiles", len(old), "+", len(supplement))

# Cross-check both formats before treating a PDF as an additional document.
# Rebuild both listing digests using the actual local filenames, not only totals.
formats = read(source / "formats.json")
names["90R"] = {Path(r["url"]).name for r in prefiles} | {Path(r["sourceUrl"]).name for r in supplement}
assert set(formats) == set(names)
for session, files in names.items():
    report = formats[session]
    assert report["htmlCount"] == len(files) and report["htmlSha256"] == digest(files)
    stems = {Path(f).stem for f in files}
    assert set(report["htmlOnly"]) <= stems and not set(report["pdfOnly"]) & stems
    pdfs = stems.difference(report["htmlOnly"]).union(report["pdfOnly"])
    assert report["pdfCount"] == len(pdfs) and report["pdfSha256"] == digest([s + ".pdf" for s in pdfs])
    report["source"] = f"ftp://ftp.legis.state.tx.us/bills/{session}/billtext/"
    if session in listings:
        assert report["htmlSha256"] == listings[session]["listingSha256"]

amendments = {}
for label in ("87R", "88R", "89R", "special"):
    group = read(source / ("amend" + label + ".json"))
    assert not group["errors"], group["errors"]
    amendments.update(group["docs"])
assert set(amendments) == {s + " " + f for s, r in formats.items() for f in r["pdfOnly"]}
mirrors = read(source / "mirrors.json")
covers = read(source / "covers.json")
by_session = {}
for name, d in sorted(amendments.items()):
    session, filename = name.split()
    assert re.fullmatch(r"H[BJC]\d{5}A", filename)
    assert d["url"] == f"https://capitol.texas.gov/tlodocs/{session}/billtext/pdf/{filename}.pdf"
    code = canonical(filename[:2] + str(int(filename[2:7])))
    assert (session, code) in captured
    printed = re.search(r"H\.[ \n]*([BCJ])\.(?:[ \n]*R\.)?[ A\n]*No\.[ A\n]*(\d+)", d["text"][:2200])
    # Verify scanned covers with the PDF title, matching FTP bytes and cover OCR.
    # The OCR is only a cross-check. Never substitute OCR for original wording.
    alternate = f"https://capitol.texas.gov/tlodocs/{session}/senateamend/pdf/{filename}.pdf"
    mirror = mirrors["docs"].get(name)
    if mirror:
        assert mirror["sha"] == d["sha"] and mirror["url"].lower() == alternate.lower(), name
    if printed:
        assert printed[1] == filename[1] and int(printed[2]) == int(filename[2:7]), name
    else:
        cover = covers[name]
        assert name in {"88R HB00001A", "89R HB00500A"}
        assert cover["sha"] == d["sha"] and cover["url"] == d["via"]
        assert cover["title"] == session[:2] + "(R) HB " + code[2:] + " - Senate Amendment version"
        assert "SENATE AMENDMENTS" in cover["pages"][0] and "H.B. " + code[2:] + " " in cover["pages"][0]
    assert len(d["text"]) > 200 and d["size"] > 0 and re.fullmatch("[a-f0-9]{64}", d["sha"])
    subject = "tx-bill:" + session + ":" + code
    row = dict(
        subject=subject,
        billIdentifier=code,
        key="tx-document:" + subject + ":A",
        sessionSlug=session,
        family="amendment_pdf",
        label="Senate amendments · PDF text extraction",
        locator=filename + ".pdf",
        sourceUrl=alternate,
        sourceSha256=d["sha"],
        retrievedFrom=d["via"],
        fetchedAtUtc=d["at"],
        excerpt=d["text"],
    )
    if not printed:
        row["coverTitle"] = cover["title"]
        row["coverVerifiedAtUtc"] = cover["at"]
    if mirror:
        row["index"] = dict(sourceUrl=alternate, sourceSha256=mirror["sha"], fetchedAtUtc=mirror["at"])
    by_session.setdefault(session, []).append(row)

archives = root / "bill-amendments"
archives.mkdir(exist_ok=True)
shards = []


def write_batch(session, rows):
    blob = json.dumps(rows, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()
    raw = gzip.compress(blob, mtime=0)
    if len(raw) > 565000 and len(rows) > 1:
        write_batch(session, rows[: len(rows) // 2])
        write_batch(session, rows[len(rows) // 2 :])
        return
    filename = f"{session}-{len(shards):02}-20270101.json.gz"
    (archives / filename).write_bytes(raw)
    shards.append(
        dict(
            file=filename,
            sha256=hashlib.sha256(raw).hexdigest(),
            session=session,
            earliest=min(r["fetchedAtUtc"] for r in rows),
            bills=[r["billIdentifier"] for r in rows],
        )
    )


for session, rows in by_session.items():
    write_batch(session, rows)
print("downloaded A files", len(amendments), len(shards))
save(
    "texas-language.json",
    dict(
        listings=formats,
        historyCount=len(history),
        historicalTexts=len(versions),
        historicalPairs=len(captured),
        historiesWithText=len(history & captured),
        unmatchedFilings=holds,
        textsWithoutHistory=sorted(captured - history),
        votedWithoutText=sorted(voted - captured),
        votedCount=len(voted),
        senateCommitteeMatched=len(committee),
        prefiles=len(old) + len(texts),
        pdfAmendments=shards,
    ),
)
