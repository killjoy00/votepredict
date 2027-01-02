"""Validate Minnesota documents against the voted scope frozen in PR 2035.

Reads public extracts from collect-closeout.py and collect-bill-supplement.py.
A missing source or a new session calls for review, never a guessed link.
"""

import base64
import collections
import gzip
import hashlib
import json
import re
import sys
from pathlib import Path

src = Path(sys.argv[1] if len(sys.argv) > 1 else "collected")
dest = Path("data/evidence/closeout")
baseline = ("house_summary", "house_testimony", "fiscal_note")
extended = ("house_written_testimony", "senate_summary", "introduced_text")


def read(name):
    return json.loads((src / (name + ".json")).read_text())


def proof(r):
    assert r["url"].startswith("https://") and re.fullmatch("[a-f0-9]{64}", r["sha"])
    return dict(sourceUrl=r["url"], sourceSha256=r["sha"], fetchedAtUtc=r["at"])


def first_bill(text):
    m = re.search(r"\b([HS])\.?\s*F\.?\s*(?:No\.?\s*)?0*([1-9]\d{0,4})\b", text, re.I)
    return m[1].upper() + "F" + m[2] if m else None


pack = json.loads((dest / "bills.json").read_text())
body = gzip.decompress(base64.b64decode(pack["gzipBase64"]))
assert hashlib.sha256(body).hexdigest() == pack["sha256"]
previous = json.loads(body)
old = json.loads((dest / "coverage.json").read_text())["coverage"]
session_by_ls = {str(92 + i): f"{2021+2*i}-{2022+2*i}" for i in range(3)}
scope = {}
for session, stats in old.items():
    for kind in baseline:
        ids = {r["billIdentifier"] for r in previous if r["sessionSlug"] == session and r["family"] == kind}
        full = ids | set(stats[kind]["unverified"])
        assert len(full) == stats["voted"] and scope.setdefault(session, full) == full
added = {}
holds = collections.Counter()


def add(session, bill, doc, family, label, excerpt, locator="page 1", index=None, **extra):
    assert bill in scope[session] and excerpt and label
    subject = f"mn-bill:{session}:{bill}"
    key = f"mn-context:{family}:{subject}:{doc['sha']}:{locator}"
    assert key not in added
    if index:
        extra["index"] = proof(index)
    added[key] = dict(
        subject=subject,
        key=key,
        family=family,
        sessionSlug=session,
        billIdentifier=bill,
        label=label,
        excerpt=excerpt,
        locator=locator,
        **proof(doc),
        **extra,
    )


# Only the original uncovered pairs. Each introduction is its own family.
introductions = read("rvtext")
exceptions = read("exceptions")
assert not introductions["errors"]
assert set(introductions["data"]) == {
    s + " " + b
    for s, entry in old.items()
    for b in set.intersection(*(set(entry[k]["unverified"]) for k in baseline))
}
for pair, doc in introductions["data"].items():
    session, bill = pair.split()
    year = int(session[:4])
    ls = 92 + (year - 2021) // 2
    if session == "2025-2026" and bill in exceptions:
        doc = exceptions[bill]
        phrase = "A memorial resolution" if bill == "HF475" else "A Senate resolution 1.2"
        text = doc["body"][doc["body"].index(phrase) :]
    else:
        text = doc["header"]
    if bill == "SR33":
        assert session == "2025-2026" and doc["title"] == "Minnesota Senate Resolution S.R. No. 33"
        assert (
            doc["url"]
            == "https://www.mnsenate.gov/resolutions/display_resolution.html?ls=94&bill_type=SR&bill_number=0033&ss_number=0&ss_year=2025"
        )
        text = re.sub(r" 1\.\d+ ", " ", text)
    else:
        assert doc["url"] in {
            f"https://www.revisor.mn.gov/bills/{ls}/{y}/0/{bill[:2]}/{bill[2:]}/versions/0/"
            for y in (year, year + 1)
        }
        ordinal = {92: "92nd", 93: "93rd", 94: "94th"}[ls]
        assert doc["title"] == f"{bill[:2]} {bill[2:]} Introduction - {ordinal} Legislature ({year} - {year+1})"
    assert text.startswith(
        ("A bill for an act ", "A resolution ", "A memorial resolution ", "A Senate resolution ")
    )
    title = re.split(r" BE IT (?:ENACTED|RESOLVED)| WHEREAS,", text)[0]
    if len(title) >= 420:
        title = title[:407].rsplit(" ", 1)[0].rstrip(".,;") + "…"
    assert len(title) > 25 and not re.search(r" navigation| new text |Accessibility menu", title)
    add(
        session,
        bill,
        doc,
        "introduced_text",
        "Senate resolution" if bill == "SR33" else "Revisor · introduction",
        title,
        "opening lines",
    )

# The first pass looked for initials. Some House Research comparison
# summaries spell out House File or Senate File. Require both the detail
# page and the first printed file, even if the title also names a companion.
research = {}
for name in ("summaries", "detail", "additional"):
    research.update(read(name)["data"])
existing = {r["sourceSha256"] for r in previous}
for url, page in research.items():
    if not page.get("links"):
        continue
    m = re.search(r"\?bill=([HS]F)0*([1-9]\d*)&filter=Detail&ls=(9[234])$", url)
    assert m
    bill = m[1] + m[2]
    for pdf, version in page["links"]:
        doc = research.get(pdf)
        if not doc or doc["sha"] in existing or not re.search(r"comparison summary", version, re.I):
            continue
        head = doc["header"]
        printed = re.match(r"^.{0,72}Comparison Summary of (House|Senate) File (\d+)\b", head)
        if not printed or printed[1][0] + "F" + printed[2] != bill or "/bs/" + m[3] + "/" not in doc["url"]:
            continue
        title = re.split(r" Prepared by:| Side-by-Side| (?:HOUSE|SENATE) Revisor| Rev(?:isor)? ", head)[0]
        add(
            session_by_ls[m[3]], bill, doc, "house_summary", "House Research · " + version, title[:195], index=page
        )
        existing.add(doc["sha"])

# Senate Counsel has its own session and reference system. Some catalogued
# summaries have a different file printed on the PDF, including companions.
counsel = read("coundocs")
holds["Senate summary unavailable"] = len(counsel["errors"])
seen = set()
for url, doc in sorted(counsel["docs"].items()):
    r = doc["row"]
    session = session_by_ls[str(r["ls_year"])]
    year = str(r["ss_year"])
    index = counsel["index"][year]
    bill = r["bill_type"].replace(".", "") + r["bill_number"]
    assert r["make_public"] == "Y" and r["ss_number"] == 0 and year in session.split("-")
    assert index["url"] == f"https://www.mnsenate.gov/api/billsummary/bill/{year}/0"
    if (
        not doc["url"].startswith(f"https://assets.mnsenate.gov/summ/bill/{year}/0/{bill}/")
        or first_bill(doc["header"]) != bill
        or not r["subject"].strip()
    ):
        holds["Senate summary header or session"] += 1
        continue
    if doc["sha"] in seen:
        holds["duplicate Senate summary"] += 1
        continue
    seen.add(doc["sha"])
    add(session, bill, doc, "senate_summary", "Senate Counsel · bill summary", r["subject"].strip(), index=index)

# The date of a meeting is not a publication date. Use both fetch clocks.
seen = {r["sourceSha256"] for r in previous if r["family"] == "fiscal_note"}
for filename in ("senfiscal", "senmore"):
    schedule = read(filename)
    for day, page in sorted(schedule["archive"].items()):
        assert page["url"] == "https://www.mnsenate.gov/api/schedule/daily?date=" + day
        for url, agenda, title in page["links"]:
            doc = schedule["docs"].get(url)
            if not doc:
                holds["Senate attachment unavailable"] += 1
                continue
            match = re.match(
                r"((?:(?:Preliminary|Revised) )?(?:Consolidated )?Fiscal Note) (202[135]-202[246]) Legislative Session ([HS]F\d+)\b",
                doc["header"],
            )
            if not match:
                holds["attachment without validated fiscal header"] += 1
                continue
            label, session, bill = match.groups()
            if not doc["url"].startswith(f"https://assets.mnsenate.gov/committees/{session}/") or day[
                :4
            ] not in session.split("-"):
                holds["fiscal session mismatch"] += 1
                continue
            if bill not in scope[session]:
                holds["outside voted scope"] += 1
                continue
            if (agenda and agenda != bill) or first_bill(title) not in (None, bill):
                holds["conflicting fiscal reference"] += 1
                continue
            if doc["sha"] in seen:
                holds["duplicate fiscal original"] += 1
                continue
            seen.add(doc["sha"])
            text = doc["header"][match.start(3) :].split("Chief Author:")[0].strip()[:200]
            add(session, bill, doc, "fiscal_note", label, text, index=page)

# The LBO publishes earlier originals separately from the superseding
# versions. Index names by themselves are not sufficient for admission.
lbo = read("lbo_files")
early = read("lbo_early")
for session, index in lbo["archive"].items():
    assert index["url"] == "https://www.lbo.mn.gov/fn/revisedfiscalnotes" + session + ".html"
    for url, title in index["links"]:
        bill = first_bill(title)
        if bill not in scope[session]:
            continue
        page = index
        doc = lbo["docs"].get(url)
        if not doc and session == "2021-2022" and url in early["docs"]:
            doc = early["docs"][url]
            page = early["index"]
            assert page["url"] == index["url"] and page["sha"] == index["sha"]
        if not doc:
            holds["LBO original unavailable in voted scope"] += 1
            continue
        header = doc["header"]
        printed = re.search(
            r"((?:Revised )?(?:Consolidated )?Fiscal Note) (202[135]-202[246]) Legislative Session ([HS]F\d+)\b",
            header,
        )
        if (
            "nonpublic" in header.lower()
            or not printed
            or printed[2] != session
            or printed[3] != bill
            or first_bill(header) != bill
            or not doc["url"].lower().startswith("https://www.lbo.mn.gov/fn/revisednotes/")
        ):
            holds["LBO original not verified"] += 1
            continue
        if doc["sha"] in seen:
            holds["duplicate fiscal original"] += 1
            continue
        seen.add(doc["sha"])
        text = header[printed.start(3) :].split("Chief Author:")[0].strip()[:200]
        add(session, bill, doc, "fiscal_note", "LBO · superseded " + printed[1].lower(), text, index=page)

# The minutes parser ended a section when the next line repeated the bill
# number. Accept complete named sentences that explicitly repeat that bill.
minutes = {**read("minutes")["data"], **read("remaining")["data"]}
prior = {(r["sourceSha256"], r["billIdentifier"]) for r in previous if r["family"] == "house_testimony"}
for url, doc in minutes.items():
    if not doc.get("groups"):
        continue
    session = session_by_ls[re.search(r"/minutes/(\d\d)", url, re.I)[1]]
    for i, group in doc["groups"]:
        if not re.fullmatch(r"Testifiers?:", group[0], re.I):
            continue
        prev = next((r for r in doc["refs"] if r[0] == i - 1), None)
        if not prev or len(prev[1]) != 1:
            continue
        bill = prev[1][0]
        if bill not in scope[session] or (doc["sha"], bill) in prior:
            continue
        lines = []
        for j, ids, line in doc["refs"]:
            if j <= i:
                continue
            if (
                j != i + 1 + len(lines)
                or ids != [bill]
                or len(line) >= 165
                or "@" in line
                or not re.fullmatch(
                    r"[A-Z][^:]{2,130} testified (?:in favor of|on|against|in support of|in opposition to) [HS]F\s*\d+(?:, as amended)?\.",
                    line,
                )
            ):
                break
            lines.append(line)
        if lines:
            add(
                session,
                bill,
                doc,
                "house_testimony",
                "House minutes · testimony excerpt",
                " | ".join(lines),
                f"line {i+1}",
                heading=group[0],
                billReference=prev[2],
            )
# Explicitly reviewed exceptions. Keep the amendment label and stop before other business.
for suffix, bill, line, start, end in [
    ("92007/88875", "HF91", 31, "Keith Aune", "Assistant Commissioner MPCA"),
    ("93004/90409", "HF2680", 30, "• Grace Arnold", "• Andrew O’Connor"),
]:
    doc = minutes["https://www.house.mn.gov/Committees/minutes/" + suffix]
    group = next(g for i, g in doc["groups"] if i == line)
    ref = next(r for r in reversed(doc["refs"]) if r[0] <= line)
    assert ref[1] == [bill] and group[1].startswith(start)
    assert group[0].endswith("PREVAILED. Testifiers:") if bill == "HF91" else "HF2680A23 amendment" in group[0]
    text = " | ".join(group[1:])
    excerpt = text[: text.index(end) + len(end)] if bill == "HF91" else text[: text.index(end)].rstrip(" |")
    add(
        session_by_ls[suffix[:2]],
        bill,
        doc,
        "house_testimony",
        "House minutes · testimony excerpt" if bill == "HF91" else "House minutes · HF2680A23 amendment testimony",
        excerpt,
        f"line {line+1}",
        heading=group[0],
        billReference=ref[2],
    )

# Written submissions are separate from testimony lists and never prove attendance.
submissions = read("submissions")
for suffix, page in read("extra_minutes").items():
    session = session_by_ls[suffix[:2]]
    for url, title in page["links"]:
        if url not in submissions["data"]:
            continue
        doc = submissions["data"][url]
        bill = first_bill(title)
        ids = {kind[0].upper() + "F" + str(int(n)) for kind, n in doc["ids"]}
        if (
            not bill
            or bill not in scope[session]
            or ids != {bill}
            or not re.search("testimony", title, re.I)
            or not doc["url"].startswith("https://www.house.mn.gov/comm/docs/")
        ):
            holds["written testimony without unique matching bill"] += 1
            continue
        add(session, bill, doc, "house_written_testimony", "House · written submission", title, index=page)

docs = previous + list(added.values())
assert len(set(r["key"] for r in docs)) == len(docs)
blob = json.dumps(
    sorted(added.values(), key=lambda r: r["key"]), ensure_ascii=False, sort_keys=True, separators=(",", ":")
).encode()
payload = dict(
    sha256=hashlib.sha256(blob).hexdigest(), gzipBase64=base64.b64encode(gzip.compress(blob, mtime=0)).decode()
)
(dest / "bill-supplement.json").write_text(json.dumps(payload, indent=2) + "\n")
coverage = {}
for session, ids in scope.items():
    stats = dict(voted=len(ids))
    for family in baseline + extended + ("originalFamilies", "researchAndTestimony", "all"):
        families = (
            baseline
            if family == "originalFamilies"
            else (
                baseline + extended
                if family == "all"
                else baseline + extended[:2] if family == "researchAndTestimony" else [family]
            )
        )
        records = [r for r in docs if r["sessionSlug"] == session and r["family"] in families]
        linked = {r["billIdentifier"] for r in records}
        assert linked <= ids
        stats[family] = dict(records=len(records), covered=len(linked), unverified=sorted(ids - linked))
    coverage[session] = stats
    print(session, {k: (v["covered"], v["records"]) for k, v in stats.items() if k != "voted"})
print("totals", len(docs), collections.Counter(r["family"] for r in added.values()), holds)
(dest / "coverage-expanded.json").write_text(
    json.dumps(dict(coverage=coverage, supplementHolds=holds), indent=2) + "\n"
)
