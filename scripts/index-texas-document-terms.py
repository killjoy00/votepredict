"""Rebuild the Texas document search index from exact, already verified originals.

Usage: python scripts/index-texas-document-terms.py CACHE > data/texas/document-terms.json
The cache uses SHA256(discovery URL) filenames. No network or database access.
"""
import hashlib
import json
import re
import subprocess
import sys
import unicodedata
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path

# Store literal matches, never synonym expansions, sentiment, or inferred positions.
TERMS = """
abortion|affordable housing|agriculture|alcohol|assault weapons|bail reform|bingo|
border security|broadband|budget|campaign finance|cannabis|casino|casinos|
child care|child welfare|childcare|civil rights|climate change|criminal justice|
drought|early voting|economic development|education|education savings accounts|
election integrity|elections|electric grid|eminent domain|energy|environmental protection|
ERCOT|fentanyl|firearms|flood control|flooding|foster care|gambling|gun control|gun rights|
health care|health insurance|healthcare|hemp|homestead exemption|housing|human trafficking|
immigration|income tax|infrastructure|insurance|law enforcement|local control|lottery|
marijuana|maternal health|Medicaid|Medicare|mental health|minimum wage|oil and gas|
opioids|parental rights|property tax|property taxes|public education|public safety|
public schools|redistricting|renewable energy|reproductive rights|retirement|rural hospitals|
school choice|school finance|school funding|school safety|school vouchers|second amendment|
solar energy|special education|sports betting|sports wagering|tax relief|teacher pay|
transportation|veterans|voting rights|vouchers|water infrastructure|water supply|wind energy
""".strip().replace("\n", "").lower().split("|")
PATTERN = re.compile(r"\b(?:" + "|".join(map(re.escape, sorted(TERMS, key=len, reverse=True))) + r")\b")


class Body(HTMLParser):
    """Index body text while ignoring metadata, navigation and common page furniture."""
    skip = {"head", "nav", "script", "style", "aside", "footer", "noscript", "template", "svg", "form"}

    def __init__(self):
        super().__init__()
        self.hidden = []
        self.chunks = []

    def handle_starttag(self, tag, attrs):
        if tag in self.skip:
            self.hidden.append(tag)

    def handle_endtag(self, tag):
        if tag in self.hidden:
            self.hidden = self.hidden[:self.hidden.index(tag)]

    def handle_data(self, data):
        if not self.hidden:
            self.chunks.append(data)


def extract(path, data):
    if data.startswith(b"%PDF"):
        raw = subprocess.run(["pdftotext", "-enc", "UTF-8", str(path), "-"],
                             check=True, timeout=45, stdout=subprocess.PIPE).stdout
        return raw.decode("utf-8")
    if b"<html" not in data[:50000].lower():
        raise ValueError("Unknown document format")
    parser = Body()
    parser.feed(data.decode("utf-8", errors="replace"))
    parser.close()
    return " ".join(parser.chunks)


def build(cache):
    receipt = Path(__file__).resolve().parents[1] / "data/texas/original-receipts-20261227.json"
    index = {}
    stats = Counter()
    for row in json.loads(receipt.read_text())["originals"]:
        if row["kind"] == "prior_office" or row["status"] != "verified":
            continue
        path = cache / hashlib.sha256(row["url"].encode()).hexdigest()
        data = path.read_bytes()
        digest = hashlib.sha256(data).hexdigest()
        if len(data) != row["sourceBytes"] or digest != row["sourceSha256"]:
            raise ValueError("Source bytes differ from receipt for " + row["url"])
        stats["verified references"] += 1
        if digest in index:
            continue
        text = unicodedata.normalize("NFKC", extract(path, data)).lower()
        matches = sorted(set(PATTERN.findall(" ".join(text.split()))))
        index[digest] = matches
        stats["distinct documents"] += 1
        stats["with policy terms"] += bool(matches)
        stats["under 120 text characters"] += len(text.strip()) < 120
    print(dict(stats), file=sys.stderr)
    print("{\n" + ",\n".join(json.dumps(k) + ":" + json.dumps(index[k], separators=(",", ":"))
                               for k in sorted(index)) + "\n}")


if __name__ == "__main__":
    build(Path(sys.argv[1]))
