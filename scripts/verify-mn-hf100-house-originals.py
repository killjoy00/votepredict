#!/usr/bin/env python3
"""Replay the two journal rolls against published details and read-only identity export."""
from hashlib import sha256
from html import unescape
import json
from pathlib import Path
import re
import subprocess
import sys
import unicodedata


def normal(name):
    name = "".join(c for c in unicodedata.normalize("NFKD", name) if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]", "", re.sub(r"^(?:spk\.|speaker)\s+", "", name.lower()))


def verify(directory):
    rolls = {r["day"]: r["roll"] for r in json.loads((directory / "db-rolls.json").read_text())}
    webpage = (directory / "house-vote.html").read_bytes()
    assert sha256(webpage).hexdigest() == "dc7497495fcb352a93ab01ded791da593b3cdd6a4b5c5b60de8f3413b8e583cc"
    html = webpage.decode()
    events = [
        ("2023-04-25", "04/25/2023", "apr25.pdf", "J0425056.pdf", 167, 6991, 71, 59,
         "Passage, as amended", "MOTIONS AND RESOLUTIONS", "passage",
         "The bill, as amended, was placed upon its final passage.",
         "The bill was passed, as amended, and its title agreed to."),
        ("2023-05-18", "05/18/2023", "may18.pdf", "J0518073.pdf", 550, 9562, 73, 57,
         "Repassage, as amended by Conference", "CONFERENCE COMMITTEE REPORT", "repassage",
         "The bill was read for the third time, as amended by Conference, and placed upon its repassage.",
         "The bill was repassed, as amended by Conference, and its title agreed to."),
    ]
    output = []
    for day, shown, filename, native, page, printed, yes, no, title, section, kind, placement, result in events:
        path = directory / filename
        body = path.read_bytes()
        pdf = subprocess.check_output(["pdftotext", "-f", str(page-1), "-l", str(page), "-layout", str(path), "-"], text=True)
        prior, actual, *rest = pdf.split("\f")
        assert not any(x.strip() for x in rest) and str(printed) in actual.splitlines()[0]
        assert str(printed-1) in prior.splitlines()[0]
        assert re.search(r"H\. F\. No\. 100, A bill for an act relating to cannabis", prior)
        question = f"The question was taken on the {kind} of the bill and the roll was called."
        pattern = re.escape(question) + r"\s+There were " + f"{yes} yeas and {no} nays as" + r"\s+follows:"
        split = re.split(pattern, actual)
        assert len(split) == 2 and split[0].strip().endswith(placement)
        clauses = split[1].split(result)
        assert len(clauses) == 2
        affirm, oppose = clauses[0].strip().removeprefix("Those who voted in the affirmative were:").split("Those who voted in the negative were:")
        assert clauses[0].strip().startswith("Those who voted in the affirmative were:")
        published = {}
        panels = re.findall(r"<H3>H\.F\. NO\. 100</H3>(.*?)(?=<H3>H\.F\. NO\. 100</H3>|<!-- end column -->)", html, flags=re.S)
        [panel] = [p for p in panels if re.search(r"<b>Date:</b>\s*"+shown, p) and f"<b>{title}</b>" in p and f">{printed}</a>" in p]
        for choice, heading, printed_labels, tally in [("yea", "affirmative", affirm, yes), ("nay", "negative", oppose, no)]:
            pdf_names = [normal(field) for row in printed_labels.splitlines() if row.strip() for field in re.split(r" {2,}", row.strip())]
            [table] = re.findall(rf"Those who voted in the {heading} were:</b>\s*<p></p>\s*<table[^>]*>(.*?)</table>", panel, flags=re.S)
            web_names = [normal(unescape(s.strip())) for s in re.findall(r"<td>\s*([^<]+)<td>", table)]
            assert len(pdf_names) == len(set(pdf_names)) == len(web_names) == tally
            assert sorted(pdf_names) == sorted(web_names), (day, choice, sorted(set(pdf_names)^set(web_names)))
            published[choice] = sorted(pdf_names)
        scoped = rolls[day]
        assert len(scoped) == len({stable for _, stable, _ in scoped}) == yes+no
        assert all(re.fullmatch(r"lrl:[1-9][0-9]*", stable) and choice in published for _, stable, choice in scoped)
        assert all(sorted(normal(label) for label, _, choice in scoped if choice == side) == names for side, names in published.items())
        pairs = sorted([stable, choice] for _, stable, choice in scoped)
        output.append(dict(day=day, url=f"https://www.house.mn.gov/cco/journals/2023-24/{native}",
            sha256=sha256(body).hexdigest(), bytes=len(body), pdfPages=[page-1,page], printedPages=[printed-1,printed],
            yeaCount=yes,nayCount=no,kind=kind,choiceCount=yes+no,oldQuestion=f"{section} {title}",question=question,
            stableBallotSha256=sha256(json.dumps(pairs,separators=(",",":")).encode()).hexdigest()))
    assert len(output) == 2
    return output


if __name__ == "__main__":
    verified = verify(Path(sys.argv[1]))
    tracked = Path(__file__).resolve().parents[1] / 'data/evidence/mn-hf100-house-journal-originals-20261216.json'
    if verified != json.loads(tracked.read_text())['events']:
        raise ValueError('Original receipts or complete stable-ID ballot digests differ')
    print(json.dumps(verified, indent=2))
