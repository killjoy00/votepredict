#!/usr/bin/env python3
"""Replay exact House passage and as-passed edition against its original sources."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parent.parent
BATCH = ROOT / "data/evidence/mn-hf778-house-journal-original-20261217.json"


def verify(directory, receipt):
    sources = (("HF778-house.pdf", receipt),
               ("HF778-sixth-engrossment.pdf", receipt["version"]),
               ("HF778-revisor-history.html", receipt["versionHistory"]))
    for name, r in sources:
        body = (directory / name).read_bytes()
        assert (len(body), hashlib.sha256(body).hexdigest()) == (r["bytes"], r["sha256"])
    page = subprocess.check_output(["pdftotext", "-layout", "-f", "16", "-l", "16", str(directory / sources[0][0]), "-"], text=True)
    assert page.startswith("13100") and "H. F. No. 778, A bill for an act relating to gambling" in page
    assert "There were 70 yeas and 57 nays" in page
    page = page.split(receipt["question"], 1)[1].split("The bill was passed, as amended,", 1)[0]
    actual = []
    for marker, choice in [("affirmative", "yea"), ("negative", "nay")]:
        section = page.split(f"Those who voted in the {marker} were:", 1)[1]
        section = section.split("Those who voted in the negative were:")[0] if marker == "affirmative" else section
        for line in section.strip().splitlines():
            for name in re.split(r"\s{2,}", line.strip()):
                if name:
                    actual.append([re.sub("[^a-z]", "", name.lower()), choice])
    assert len({a[0] for a in actual}) == len(actual) == 127
    assert sum(c == "yea" for _, c in actual) == 70
    assert ["spkhortman", "yea"] in actual and ["munson", "nay"] in actual
    digest = hashlib.sha256(json.dumps(sorted(actual), separators=(",", ":")).encode()).hexdigest()
    edition = subprocess.check_output(["pdftotext", "-layout", "-f", "1", "-l", "1", str(directory / sources[1][0]), "-"], text=True)
    assert "HF778 SIXTH ENGROSSMENT" in edition and "05/12/2022" in edition
    assert "Passed by the House as Amended and transmitted to the Senate to include Floor Amendments" in edition
    status = (directory / sources[2][0]).read_text()
    assert "/HF/778/versions/6/" in status and "05/13/2022" in status and "Bill was passed as amended" in status
    return digest


if __name__ == "__main__":
    [r] = json.loads(BATCH.read_text())["events"]
    digest = verify(Path(sys.argv[1]), r)
    if r.get("printedBallotSha256") and r["printedBallotSha256"] != digest:
        raise ValueError("Original printed ballot digest mismatch")
    print(digest)
