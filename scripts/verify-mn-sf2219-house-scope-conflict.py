#!/usr/bin/env python3
"""Replay House SF2219's exact roll and conflicting official descriptions."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import unicodedata

BATCH = Path(__file__).resolve().parent.parent / "data/evidence/mn-sf2219-house-scope-conflict-20261217.json"


def verify(d, r):
    files = ["SF2219-house.pdf","SF2219-journal.pdf","SF2219-house-unofficial-engrossment.pdf",
             "SF2219-third-engrossment.pdf","SF2219-house-history.html"]
    for name, src in zip(files, [r, *r["scopeConflict"]["sources"]], strict=True):
        body = (d/name).read_bytes()
        assert (len(body), hashlib.sha256(body).hexdigest()) == (src["bytes"],src["sha256"])

    def pages(name, first, last):
        return subprocess.check_output(["pdftotext","-layout","-f",str(first),"-l",str(last),str(d/name),"-"],text=True).replace("\u200b","")

    house = pages(files[0],583,584)
    assert "17963" in house and "17964" in house
    assert "S. F. No. 2219, A bill for an act relating to commerce" in house
    assert "There were 71 yeas and 58 nays" in house
    ballot = house.split("There were 71 yeas and 58 nays",1)[1].split("The bill was passed and its title agreed to.",1)[0]
    rows = []
    for title, choice in (("affirmative","yea"),("negative","nay")):
        part = ballot.split(f"Those who voted in the {title} were:",1)[1].split("Those who voted in the negative were:")[0]
        for line in part.splitlines():
            for name in re.split(r"\s{2,}", line.strip()):
                if name:
                    n = re.sub(r"[^a-z]", "", unicodedata.normalize("NFD",name.lower()))
                    rows.append([n,choice])
    assert len(rows) == len({n for n,c in rows}) == 129
    assert sum(c=="yea" for n,c in rows) == 71
    assert ["spkhortman","yea"] in rows
    senate = pages(files[1],2,3)
    assert "S.F. No. 2219: A bill for an act relating to commerce" in senate
    assert "S.F. No. 2219: A bill for an act relating to horse racing" in senate
    house_draft = pages(files[2],1,1)
    senate_edition = pages(files[3],1,1)
    assert "SF2219 FIRST UNOFFICIAL" in house_draft and "relating to horse racing;" in house_draft
    assert "3rd Engrossment" in senate_edition and "relating to horse racing;" in senate_edition
    digest = hashlib.sha256(json.dumps(sorted(rows),separators=(",",":")).encode()).hexdigest()
    if "printedBallotSha256" in r:
        assert digest == r["printedBallotSha256"]
    return digest


if __name__ == "__main__":
    [r] = json.loads(BATCH.read_text())["events"]
    print(verify(Path(sys.argv[1]), r))
