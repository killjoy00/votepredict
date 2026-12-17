#!/usr/bin/env python3
"""Compare the original SF2219 Senate journal pages to both pinned named rolls."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parent.parent
PROOF = ROOT / "data/evidence/mn-sf2219-journal-input-20261217.json"
REVIEW = ROOT / "docs/evaluation/source-proof/2027-gambling-roll-original-question-reconciliation-20261214.json"


def verify(pdf):
    pinned = {r["ref"]: r for r in json.loads(REVIEW.read_text())["reports"]}
    body = pdf.read_bytes()
    sha = hashlib.sha256(body).hexdigest()
    text = subprocess.check_output(["pdftotext", "-layout", "-f", "3", "-l", "4", str(pdf), "-"], text=True)
    text = re.sub(r"^.*JOURNAL OF THE SENATE.*\[119TH DAY.*$", "", text, flags=re.M)
    text = text.replace("\u200b", "").replace("\f", "\n")
    checked = {}
    for ref in ("V11", "V12"):
        r = pinned[ref]
        assert (sha, len(body)) == (r["source"]["sha256"], r["source"]["bytes"])
        assert r["context"] in text and r["question"] in text
        context = text.split(r["context"], 1)[1].split(r["question"], 1)[1].split(r["outcome"], 1)[0]
        assert f'yeas {r["yea"]} and nays {r["nay"]}, as follows:' in context
        actual = []
        for marker, direction in (("affirmative", "yea"), ("negative", "nay")):
            names = context.split(f"Those who voted in the {marker} were:", 1)[1].lstrip().split("Pursuant to Rule 40", 1)[0]
            actual += [(name, direction) for line in names.splitlines() for name in re.split(r"\s{2,}", line.strip()) if name]
        assert len(actual) == r["yea"] + r["nay"]
        assert len({n for n, c in actual}) == len(actual)
        assert sorted(actual) == sorted((item["printedName"], item["choice"]) for item in r["printedChoices"])
        checked[ref] = len(actual)
    return checked


if __name__ == "__main__":
    print(json.dumps(verify(Path(sys.argv[1])), sort_keys=True))
